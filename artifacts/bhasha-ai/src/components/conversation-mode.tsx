import { useRef, useState } from "react";
import { ArrowLeftRight, LoaderCircle, Mic, Square, Volume2 } from "lucide-react";
import type { TranslationLanguage } from "@workspace/api-client-react";
import { useTranslateText } from "@workspace/api-client-react";
import {
  type BrowserSpeechRecognition,
  getFinalSpeechText,
  getSpeechLocale,
  getSpeechRecognition,
  getSpeechSynthesisVoiceReady,
  speechErrorMessage,
  updateFinalSpeechSegments,
} from "@/lib/browser-speech";

type ConversationModeProps = {
  languages: TranslationLanguage[];
};

type Speaker = "a" | "b";
type SpeakerState = {
  text: string;
  translation: string;
  error: string;
  isStarting: boolean;
  isListening: boolean;
  isTranslating: boolean;
};

const initialSpeakerState: SpeakerState = {
  text: "",
  translation: "",
  error: "",
  isStarting: false,
  isListening: false,
  isTranslating: false,
};

export function ConversationMode({ languages }: ConversationModeProps) {
  const [aLanguage, setALanguage] = useState("bn");
  const [bLanguage, setBLanguage] = useState("en");
  const [aState, setAState] = useState<SpeakerState>(initialSpeakerState);
  const [bState, setBState] = useState<SpeakerState>(initialSpeakerState);
  const recognitionRef = useRef<{ speaker: Speaker; recognition: BrowserSpeechRecognition } | null>(null);
  const speechRequestVersionRef = useRef(0);
  const translateText = useTranslateText();
  const isConversationBusy =
    translateText.isPending ||
    aState.isStarting ||
    aState.isListening ||
    bState.isStarting ||
    bState.isListening ||
    recognitionRef.current !== null;

  const getState = (speaker: Speaker) => (speaker === "a" ? aState : bState);
  const setState = (speaker: Speaker, update: (state: SpeakerState) => SpeakerState) => {
    if (speaker === "a") setAState(update);
    else setBState(update);
  };

  const translateSpeaker = (speaker: Speaker, transcript: string) => {
    const sourceLanguage = speaker === "a" ? aLanguage : bLanguage;
    const targetLanguage = speaker === "a" ? bLanguage : aLanguage;
    setState(speaker, (state) => ({ ...state, text: transcript, isTranslating: true, error: "" }));
    translateText.mutate(
      {
        data: {
          sourceLanguage,
          targetLanguage,
          text: transcript,
          preserveFormatting: true,
        },
      },
      {
        onSuccess: (result) => {
          setState(speaker, (state) => ({ ...state, translation: result.translatedText, isTranslating: false }));
        },
        onError: () => {
          setState(speaker, (state) => ({
            ...state,
            error: "This sentence could not be translated. Please try again.",
            isTranslating: false,
          }));
        },
      },
    );
  };

  const startListening = (speaker: Speaker) => {
    if (recognitionRef.current || translateText.isPending) return;
    if (aLanguage === bLanguage) {
      setState(speaker, (state) => ({
        ...state,
        error: "Choose two different languages before starting a conversation.",
      }));
      return;
    }
    const recognition = getSpeechRecognition();
    if (!recognition) {
      setState(speaker, (state) => ({ ...state, error: "Voice input is not available in this browser." }));
      return;
    }
    const sourceLanguage = speaker === "a" ? aLanguage : bLanguage;
    const finalSegments = new Map<number, string>();
    let hadRecognitionError = false;
    let handledEnd = false;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = getSpeechLocale(sourceLanguage);
    recognition.onstart = () => {
      recognitionRef.current = { speaker, recognition };
      setState(speaker, (state) => ({ ...state, isStarting: false, isListening: true, error: "" }));
    };
    recognition.onresult = (event) => {
      updateFinalSpeechSegments(finalSegments, event);
    };
    recognition.onerror = (event) => {
      hadRecognitionError = true;
      recognitionRef.current = null;
      setState(speaker, (state) => ({
        ...state,
        isStarting: false,
        isListening: false,
        error: speechErrorMessage(event.error),
      }));
    };
    recognition.onend = () => {
      if (handledEnd) return;
      handledEnd = true;
      recognitionRef.current = null;
      setState(speaker, (state) => ({ ...state, isStarting: false, isListening: false }));
      if (hadRecognitionError) return;
      const transcript = getFinalSpeechText(finalSegments).trim();
      if (transcript) translateSpeaker(speaker, transcript);
      else setState(speaker, (state) => ({ ...state, error: "No clear speech was captured. Try again." }));
    };
    try {
      recognitionRef.current = { speaker, recognition };
      window.speechSynthesis?.cancel();
      setState(speaker, (state) => ({
        ...state,
        isStarting: true,
        isListening: false,
        text: "",
        translation: "",
        error: "",
      }));
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setState(speaker, (state) => ({
        ...state,
        isStarting: false,
        isListening: false,
        error: "Voice input could not start. Check microphone permission and try again.",
      }));
    }
  };

  const stopListening = () => {
    recognitionRef.current?.recognition.stop();
  };

  const swapLanguages = () => {
    setALanguage(bLanguage);
    setBLanguage(aLanguage);
    speechRequestVersionRef.current += 1;
    window.speechSynthesis?.cancel();
    setAState(initialSpeakerState);
    setBState(initialSpeakerState);
  };

  const playTranslation = (speaker: Speaker) => {
    const state = getState(speaker);
    const language = speaker === "a" ? bLanguage : aLanguage;
    if (!state.translation) return;
    if (!("speechSynthesis" in window)) {
      setState(speaker, (current) => ({ ...current, error: "Voice playback is not available on this device." }));
      return;
    }

    const requestVersion = ++speechRequestVersionRef.current;
    void getSpeechSynthesisVoiceReady(language)
      .then((voice) => {
        if (requestVersion !== speechRequestVersionRef.current) return;
        if (!voice) {
          setState(speaker, (current) => ({
            ...current,
            error: `Speech playback for ${language} is not available on this device. You can still read the translation.`,
          }));
          return;
        }
        const utterance = new SpeechSynthesisUtterance(state.translation);
        utterance.lang = getSpeechLocale(language);
        if (voice) utterance.voice = voice;
        utterance.onerror = () => {
          if (requestVersion === speechRequestVersionRef.current) {
            setState(speaker, (current) => ({ ...current, error: "The translated voice could not be played." }));
          }
        };
        window.speechSynthesis.cancel();
      setTimeout(() => {
        window.speechSynthesis.resume();
        window.speechSynthesis.speak(utterance);
      }, 80);
      })
      .catch(() => {
        if (requestVersion === speechRequestVersionRef.current) {
          setState(speaker, (current) => ({ ...current, error: "The translated voice could not be played." }));
        }
      });
  };

  const renderSpeaker = (speaker: Speaker) => {
    const isA = speaker === "a";
    const state = getState(speaker);
    const sourceLanguage = isA ? aLanguage : bLanguage;
    const targetLanguage = isA ? bLanguage : aLanguage;
    const setLanguage = isA ? setALanguage : setBLanguage;
    const otherState = isA ? bState : aState;
    const isBusy =
      translateText.isPending ||
      otherState.isStarting ||
      otherState.isListening ||
      (recognitionRef.current !== null && recognitionRef.current.speaker !== speaker);
    return (
      <div className="rounded-2xl border border-border/80 bg-background/60 p-4" data-testid={`conversation-speaker-${speaker}`}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Person {isA ? "A" : "B"}</p>
            <p className="mt-1 text-xs text-muted-foreground">Speaks in {languages.find((language) => language.code === sourceLanguage)?.nativeName ?? sourceLanguage}</p>
          </div>
          <select
            value={sourceLanguage}
            onChange={(event) => setLanguage(event.target.value)}
            disabled={isConversationBusy}
            className="bhasha-focus h-9 rounded-lg border border-border bg-card px-2 text-xs font-semibold"
            aria-label={`Person ${isA ? "A" : "B"} language`}
          >
            {languages.map((language) => <option key={language.code} value={language.code}>{language.name} · {language.nativeName}</option>)}
          </select>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Translates to {languages.find((language) => language.code === targetLanguage)?.nativeName ?? targetLanguage}</p>
        <div className="mt-3 min-h-16 rounded-xl border border-border bg-card p-3 text-sm whitespace-pre-wrap">{state.text || "No sentence captured yet."}</div>
        <div className="mt-3 min-h-16 rounded-xl border border-primary/25 bg-primary/[.035] p-3 text-sm whitespace-pre-wrap">{state.isTranslating ? <LoaderCircle className="size-4 animate-spin text-primary" /> : state.translation || "The translated sentence will appear here."}</div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => state.isListening ? stopListening() : startListening(speaker)} disabled={isBusy && !state.isListening} className="bhasha-focus inline-flex min-h-10 items-center gap-2 rounded-lg border border-primary/20 bg-primary/[.06] px-3 py-2 text-xs font-bold text-primary disabled:cursor-wait disabled:opacity-50">
            {state.isStarting ? <LoaderCircle className="size-3.5 animate-spin" /> : state.isListening ? <Square className="size-3.5 fill-current" /> : <Mic className="size-3.5" />}
            {state.isStarting ? "Starting microphone" : state.isListening ? "Stop" : "Speak"}
          </button>
          <button type="button" disabled={!state.translation} onClick={() => playTranslation(speaker)} className="bhasha-focus inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-bold disabled:opacity-50">
            <Volume2 className="size-3.5" /> Play translation
          </button>
        </div>
        {state.error && <p className="mt-2 text-xs font-semibold text-destructive">{state.error}</p>}
      </div>
    );
  };

  return (
    <section className="bhasha-rise mt-8 rounded-[26px] border border-card-border bg-card p-5 shadow-[0_18px_50px_hsl(185_32%_17%_/_0.06)] sm:p-7" aria-label="Two-person conversation mode">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.15em] text-muted-foreground">Conversation mode</p>
          <h2 className="bhasha-display mt-1 text-2xl font-bold">Two people, two languages</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Each microphone captures one final sentence, translates it once, and keeps the two speakers separate.</p>
        </div>
        <button type="button" onClick={swapLanguages} disabled={isConversationBusy} className="bhasha-focus inline-flex min-h-10 items-center gap-2 rounded-lg border border-primary/20 bg-primary/[.06] px-3 py-2 text-xs font-bold text-primary disabled:opacity-50" data-testid="button-conversation-swap">
          <ArrowLeftRight className="size-3.5" /> Swap languages
        </button>
      </div>
      <div className="mt-5 grid gap-4 lg:grid-cols-2">{renderSpeaker("a")}{renderSpeaker("b")}</div>
    </section>
  );
}
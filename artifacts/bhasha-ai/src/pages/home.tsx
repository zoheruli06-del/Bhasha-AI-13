import {
  type ChangeEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useForm } from 'react-hook-form';
import {
  AlertCircle,
  ArrowLeftRight,
  Camera,
  Check,
  ChevronRight,
  Clipboard,
  Clock3,
  Eraser,
  Image as ImageIcon,
  Languages,
  LoaderCircle,
  Mic,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  getListTranslationLanguagesQueryKey,
  useListTranslationLanguages,
  useTranslateText,
} from '@workspace/api-client-react';
import type {
  TranslationLanguage,
  TranslationResult,
} from '@workspace/api-client-react';
import { Form } from '@/components/ui/form';
import {
  type BrowserSpeechRecognition,
  getSpeechLocale,
  getSpeechRecognition,
  getSpeechSynthesisVoiceReady,
  getFinalSpeechText,
  speechErrorMessage,
  updateFinalSpeechSegments,
} from '@/lib/browser-speech';
import {
  extractTextFromImage,
  maxImageBytes,
  ocrReviewConfidence,
} from '@/lib/image-ocr';
import { ConversationMode } from '@/components/conversation-mode';
import { DocumentTranslator } from '@/components/document-translator';

type TranslationForm = {
  text: string;
};

type RecentTranslation = TranslationResult & {
  id: string;
  inputText: string;
};

type VoiceState = 'idle' | 'listening' | 'processing' | 'error';
type OcrState = 'idle' | 'processing' | 'error';
type TranslationCallbacks = {
  onSuccess?: () => void;
  onError?: () => void;
};

const starterLanguages: TranslationLanguage[] = [
  { code: 'en', name: 'English', nativeName: 'English', direction: 'ltr' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', direction: 'ltr' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', direction: 'ltr' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', direction: 'rtl' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو', direction: 'rtl' },
  { code: 'es', name: 'Spanish', nativeName: 'Español', direction: 'ltr' },
  { code: 'fr', name: 'French', nativeName: 'Français', direction: 'ltr' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano', direction: 'ltr' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português', direction: 'ltr' },
  { code: 'de', name: 'German', nativeName: 'Deutsch', direction: 'ltr' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', direction: 'ltr' },
  { code: 'ko', name: 'Korean', nativeName: '한국어', direction: 'ltr' },
  { code: 'zh', name: 'Chinese', nativeName: '中文', direction: 'ltr' },
];

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'object' && error !== null && 'error' in error) {
    const message = (error as { error?: unknown }).error;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
}

function languageLabel(language: TranslationLanguage | undefined, code: string) {
  if (!language) return code || 'Choose language';
  return `${language.name} · ${language.nativeName}`;
}

function Home() {
  const languagesQuery = useListTranslationLanguages({
    query: {
      queryKey: getListTranslationLanguagesQueryKey(),
      staleTime: 1000 * 60 * 60,
    },
  });
  const translateText = useTranslateText();
  const form = useForm<TranslationForm>({ defaultValues: { text: '' } });
  const text = form.watch('text') || '';
  const languageList = useMemo(
    () => languagesQuery.data ?? [],
    [languagesQuery.data],
  );
  const languages = languageList.length ? languageList : starterLanguages;
  const [sourceLanguage, setSourceLanguage] = useState('');
  const [targetLanguage, setTargetLanguage] = useState('');
  const [preserveFormatting, setPreserveFormatting] = useState(true);
  const [result, setResult] = useState<TranslationResult | null>(null);
  const [recent, setRecent] = useState<RecentTranslation[]>([]);
  const [copied, setCopied] = useState(false);
  const [inputError, setInputError] = useState('');
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [voiceError, setVoiceError] = useState('');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [ocrState, setOcrState] = useState<OcrState>('idle');
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrText, setOcrText] = useState('');
  const [ocrFileName, setOcrFileName] = useState('');
  const [ocrError, setOcrError] = useState('');
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);
  const [ocrQualityWarning, setOcrQualityWarning] = useState('');
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const translationRequestVersionRef = useRef(0);
  const speechRequestVersionRef = useRef(0);

  const invalidateTranslation = () => {
    translationRequestVersionRef.current += 1;
    speechRequestVersionRef.current += 1;
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
    setResult(null);
    setCopied(false);
    setVoiceError('');
    translateText.reset();
  };

  useEffect(() => {
    if (!languages.length) return;
    setSourceLanguage((current) =>
      current && languages.some((language) => language.code === current)
        ? current
        : languages.find((language) => language.code === 'en')?.code ??
          languages[0].code,
    );
    setTargetLanguage((current) =>
      current && languages.some((language) => language.code === current)
        ? current
        : languages.find((language) => language.code === 'bn')?.code ??
          languages.find((language) => language.code !== sourceLanguage)?.code ??
          languages[0].code,
    );
  }, [languages, sourceLanguage]);

  const sourceMeta = languages.find((language) => language.code === sourceLanguage);
  const targetMeta = languages.find((language) => language.code === targetLanguage);
  const isLanguageLoading = languagesQuery.isLoading && languageList.length === 0;

  const translateDraft = (
    rawText: string,
    callbacks: TranslationCallbacks = {},
  ) => {
    const cleanText = rawText.trim();
    if (!cleanText) {
      setInputError('Write something first so Bhasha can carry it across.');
      callbacks.onError?.();
      return;
    }
    if (!sourceLanguage || !targetLanguage || sourceLanguage === targetLanguage) {
      setInputError('Choose two different languages to translate between.');
      callbacks.onError?.();
      return;
    }
    const requestVersion = ++translationRequestVersionRef.current;
    setInputError('');
    setCopied(false);
    setResult(null);
    translateText.mutate(
      {
        data: {
          sourceLanguage,
          targetLanguage,
          text: cleanText,
          preserveFormatting,
        },
      },
      {
        onSuccess: (translation) => {
          if (requestVersion !== translationRequestVersionRef.current) return;
          setResult(translation);
          setRecent((current) => [
            {
              ...translation,
              id: `${Date.now()}-${translation.characterCount}`,
              inputText: cleanText,
            },
            ...current.filter(
              (item) =>
                item.inputText !== cleanText ||
                item.targetLanguage !== translation.targetLanguage,
            ),
          ].slice(0, 4));
          callbacks.onSuccess?.();
        },
        onError: () => {
          if (requestVersion === translationRequestVersionRef.current) {
            callbacks.onError?.();
          }
        },
      },
    );
  };

  const handleTranslate = (values: TranslationForm) => {
    translateDraft(values.text);
  };

  const startVoiceCapture = () => {
    if (recognitionRef.current) return;
    const recognition = getSpeechRecognition();
    if (!recognition) {
      setVoiceState('error');
      setVoiceError(
        'Voice input is not available in this browser. Try Chrome on Android or another supported browser.',
      );
      return;
    }
    if (!sourceLanguage || !targetLanguage || sourceLanguage === targetLanguage) {
      setInputError('Choose two different languages before using voice translation.');
      return;
    }

    const finalSegments = new Map<number, string>();
    let hadRecognitionError = false;
    let handledEnd = false;
    const sourceAtStart = sourceLanguage;
    invalidateTranslation();
    setVoiceError('');
    setInputError('');
    setVoiceState('processing');

    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = getSpeechLocale(sourceAtStart);
    recognition.onstart = () => setVoiceState('listening');
    recognition.onresult = (event) => {
      const transcript = updateFinalSpeechSegments(finalSegments, event).trim();
      if (transcript) {
        form.setValue('text', transcript, { shouldDirty: true });
      }
    };
    recognition.onerror = (event) => {
      hadRecognitionError = true;
      recognitionRef.current = null;
      setVoiceState('error');
      setVoiceError(speechErrorMessage(event.error));
    };
    recognition.onend = () => {
      if (handledEnd) return;
      handledEnd = true;
      recognitionRef.current = null;
      if (hadRecognitionError) return;
      const recognizedText = getFinalSpeechText(finalSegments).trim();
      if (!recognizedText) {
        setVoiceState('error');
        setVoiceError(
          'No speech was captured. Tap the microphone and try speaking again.',
        );
        return;
      }
      form.setValue('text', recognizedText, { shouldDirty: true });
      setVoiceState('processing');
      translateDraft(recognizedText, {
        onSuccess: () => setVoiceState('idle'),
        onError: () => {
          setVoiceState('error');
          setVoiceError('Speech was captured, but translation could not be completed.');
        },
      });
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setVoiceState('error');
      setVoiceError(
        'Voice input could not start. Check microphone permission and try again.',
      );
    }
  };

  const stopVoiceCapture = () => {
    recognitionRef.current?.stop();
  };

  const speakResult = () => {
    if (!result?.translatedText) return;
    if (!('speechSynthesis' in window)) {
      setVoiceError(
        'Text-to-speech is not available in this browser or device.',
      );
      return;
    }
    setVoiceError('');
    setIsSpeaking(true);
    const requestVersion = ++speechRequestVersionRef.current;
    const translation = result;
    void getSpeechSynthesisVoiceReady(translation.targetLanguage)
      .then((targetVoice) => {
        if (requestVersion !== speechRequestVersionRef.current) return;
        // Allow default device TTS engine if specific voice object is null
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(translation.translatedText);
        utterance.lang = getSpeechLocale(translation.targetLanguage);
        if (targetVoice) utterance.voice = targetVoice;
        utterance.onend = () => {
          if (requestVersion === speechRequestVersionRef.current) setIsSpeaking(false);
        };
        utterance.onerror = () => {
          if (requestVersion !== speechRequestVersionRef.current) return;
          setIsSpeaking(false);
          setVoiceError('The translated text could not be spoken on this device.');
        };
        window.speechSynthesis.speak(utterance);
      })
      .catch(() => {
        if (requestVersion !== speechRequestVersionRef.current) return;
        setIsSpeaking(false);
        setVoiceError('The translated text could not be spoken on this device.');
      });
  };

  const stopSpeaking = () => {
    speechRequestVersionRef.current += 1;
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
  };

  const handleImageSelected = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setOcrState('error');
      setOcrError('Choose an image file to scan.');
      return;
    }
    if (file.size > maxImageBytes) {
      setOcrState('error');
      setOcrError('This image is too large. Choose an image smaller than 15 MB.');
      setOcrConfidence(null);
      setOcrQualityWarning('');
      return;
    }
    if (!sourceLanguage || !targetLanguage || sourceLanguage === targetLanguage) {
      setInputError('Choose two different languages before scanning an image.');
      return;
    }

    invalidateTranslation();
    setOcrState('processing');
    setOcrProgress(0);
    setOcrError('');
    setOcrText('');
    setOcrConfidence(null);
    setOcrQualityWarning('');
    setOcrFileName(file.name);
    setInputError('');
    stopSpeaking();

    void extractTextFromImage(file, sourceLanguage, ({ progress }) => {
      setOcrProgress(Math.max(0, Math.min(100, Math.round(progress * 100))));
    })
      .then((ocrResult) => {
        const recognizedText = ocrResult.text;
        if (!recognizedText.trim()) {
          setOcrState('error');
          setOcrError(
            'No text was detected. Try a sharper, brighter image with the text facing the camera.',
          );
          return;
        }
        setOcrConfidence(ocrResult.confidence);
        setOcrQualityWarning(
          ocrResult.confidence < ocrReviewConfidence
            ? `OCR confidence is low (${Math.round(ocrResult.confidence)}%). Check and correct every word before translating.`
            : '',
        );
        setOcrText(recognizedText);
        setOcrState('idle');
        form.setValue('text', recognizedText, { shouldDirty: true });
      })
      .catch((error: unknown) => {
        setOcrState('error');
        setOcrConfidence(null);
        setOcrQualityWarning('');
        setOcrError(
          errorMessage(
            error,
            'The image could not be read. Try a clearer image or another supported source language.',
          ),
        );
      });
  };

  useEffect(
    () => () => {
      recognitionRef.current?.abort();
      speechRequestVersionRef.current += 1;
      window.speechSynthesis?.cancel();
    },
    [],
  );

  const swapLanguages = () => {
    if (!sourceLanguage || !targetLanguage) return;
    invalidateTranslation();
    setSourceLanguage(targetLanguage);
    setTargetLanguage(sourceLanguage);
    setInputError('');
  };

  const clearComposer = () => {
    invalidateTranslation();
    form.reset({ text: '' });
    setInputError('');
    setVoiceState('idle');
    setVoiceError('');
    setOcrState('idle');
    setOcrProgress(0);
    setOcrText('');
    setOcrConfidence(null);
    setOcrQualityWarning('');
    setOcrFileName('');
    setOcrError('');
    stopSpeaking();
  };

  const copyResult = async () => {
    if (!result?.translatedText) return;
    try {
      await navigator.clipboard.writeText(result.translatedText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const loadRecent = (item: RecentTranslation) => {
    invalidateTranslation();
    form.setValue('text', item.inputText, { shouldDirty: true });
    setSourceLanguage(item.sourceLanguage);
    setTargetLanguage(item.targetLanguage);
    setResult(item);
    setInputError('');
    setCopied(false);
    setOcrText('');
    setOcrConfidence(null);
    setOcrQualityWarning('');
    setOcrFileName('');
    setOcrError('');
  };

  return (
    <main className="bhasha-page">
      <div className="bhasha-content mx-auto w-full max-w-[1440px] px-5 pb-10 sm:px-8 lg:px-12">
        <header className="flex items-center justify-between py-5 sm:py-7">
          <div className="flex items-center gap-3" data-testid="brand-bhasha-ai">
            <div className="flex size-10 items-center justify-center rounded-[13px] bg-primary text-primary-foreground shadow-[4px_4px_0_hsl(35_84%_84%)]">
              <Languages className="size-5" strokeWidth={2.2} />
            </div>
            <div>
              <p className="bhasha-display text-[21px] font-bold leading-none">Bhasha AI</p>
              <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                A language bridge
              </p>
            </div>
          </div>
          <div className="hidden items-center gap-2 rounded-full border border-border/80 bg-card/65 px-3.5 py-2 text-xs font-medium text-muted-foreground shadow-sm sm:flex">
            <span className="size-2 rounded-full bg-[#df7c62]" />
            Made for everyday words
          </div>
        </header>

        <section className="bhasha-rise grid gap-8 pb-9 pt-6 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-16 lg:pt-14">
          <div className="max-w-3xl">
            <p className="mb-4 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-primary">
              <Sparkles className="size-3.5" />
              Translate with care
            </p>
            <h1 className="bhasha-display max-w-2xl text-[clamp(2.8rem,7vw,5.8rem)] font-bold leading-[.92] text-foreground">
              Say it in the
              <span className="relative mx-2 inline-block whitespace-nowrap text-primary">
                language
                <svg
                  aria-hidden="true"
                  className="absolute -bottom-3 left-0 h-3 w-full text-[#df7c62]"
                  viewBox="0 0 240 12"
                  fill="none"
                >
                  <path d="M2 8.5C60 2 177 2 238 7" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
                </svg>
              </span>
              <br className="hidden sm:block" />
              that feels right.
            </h1>
            <p className="mt-6 max-w-xl text-[15px] leading-7 text-muted-foreground sm:text-base">
              Move a thought from one tongue to another without losing its warmth,
              rhythm, or meaning. Start with a short note, a message, or simply a
              sentence you want to understand.
            </p>
          </div>
          <aside className="hidden self-end pb-2 lg:block">
            <div className="relative border-l-2 border-primary/20 pl-5">
              <p className="bhasha-display text-xl font-semibold leading-[1.05] text-primary">
                Many words.
                <br />
                One feeling.
              </p>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">
                Bengali, English, Hindi, Arabic,
                <br />
                and more, in one quiet place.
              </p>
            </div>
          </aside>
        </section>

        <section className="bhasha-rise bhasha-delay-1" aria-label="Translation workspace">
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit(handleTranslate)}
              className="overflow-hidden rounded-[26px] border border-card-border bg-card shadow-[0_18px_50px_hsl(185_32%_17%_/_0.08)]"
            >
              <div className="flex flex-col border-b border-border/80 bg-[#f3ead9]/50 px-5 py-4 sm:flex-row sm:items-end sm:justify-between sm:px-7">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.15em] text-muted-foreground">
                    Translation desk
                  </p>
                  <p className="mt-1 text-sm text-foreground/70">
                    What would you like to carry across?
                  </p>
                </div>
                <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-xs font-medium text-muted-foreground sm:mt-0">
                  <input
                    type="checkbox"
                    checked={preserveFormatting}
                    onChange={(event) => setPreserveFormatting(event.target.checked)}
                    className="size-4 accent-[hsl(var(--primary))]"
                    data-testid="checkbox-preserve-formatting"
                  />
                  Keep line breaks and formatting
                </label>
              </div>

              <div className="grid lg:grid-cols-2">
                <div className="border-b border-border/80 p-5 sm:p-7 lg:border-b-0 lg:border-r">
                  <div className="mb-5 flex items-center justify-between gap-3">
                    <label htmlFor="source-language" className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
                      I&apos;m writing in
                    </label>
                    <span className="rounded-full bg-secondary/65 px-2.5 py-1 text-[11px] font-semibold text-foreground/70">
                      Source
                    </span>
                  </div>
                  <div className="relative">
                    <select
                      id="source-language"
                      value={sourceLanguage}
                      onChange={(event) => {
                        invalidateTranslation();
                        setSourceLanguage(event.target.value);
                        setInputError('');
                      }}
                      disabled={isLanguageLoading || voiceState === 'listening' || voiceState === 'processing' || translateText.isPending}
                      className="bhasha-focus bhasha-select h-12 w-full cursor-pointer rounded-xl border border-border bg-background px-4 pr-10 text-sm font-semibold text-foreground transition-colors hover:border-primary/55 disabled:cursor-wait disabled:opacity-60"
                      data-testid="select-source-language"
                    >
                      {isLanguageLoading ? (
                        <option>Loading languages...</option>
                      ) : (
                        languages.map((language) => (
                          <option key={language.code} value={language.code}>
                            {languageLabel(language, language.code)}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <textarea
                    {...form.register('text')}
                    dir={sourceMeta?.direction ?? 'ltr'}
                    placeholder="Type or paste your message here..."
                    maxLength={12000}
                    aria-label="Text to translate"
                    onChange={(event) => {
                      invalidateTranslation();
                      form.setValue('text', event.target.value, { shouldDirty: true });
                      if (ocrFileName) setOcrText(event.target.value);
                      if (inputError) setInputError('');
                    }}
                    className="bhasha-textarea mt-5 w-full resize-none rounded-xl border-0 bg-transparent py-2 text-[17px] leading-8 text-foreground placeholder:text-muted-foreground/60 sm:text-[18px]"
                    data-testid="textarea-translation-input"
                  />
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        voiceState === 'listening'
                          ? stopVoiceCapture()
                          : startVoiceCapture()
                      }
                      disabled={ocrState === 'processing' || translateText.isPending}
                      aria-pressed={voiceState === 'listening'}
                      className={`bhasha-focus inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold transition-colors disabled:cursor-wait disabled:opacity-55 ${
                        voiceState === 'listening'
                          ? 'border-destructive/35 bg-destructive/[.07] text-destructive'
                          : 'border-primary/20 bg-primary/[.06] text-primary hover:bg-primary/10'
                      }`}
                      data-testid="button-voice-translation"
                    >
                      {voiceState === 'listening' ? (
                        <>
                          <Square className="size-3.5 fill-current" />
                          Stop listening
                        </>
                      ) : voiceState === 'processing' ? (
                        <>
                          <LoaderCircle className="size-3.5 animate-spin" />
                          Processing voice
                        </>
                      ) : (
                        <>
                          <Mic className="size-3.5" />
                          Voice translation
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      disabled={
                        voiceState === 'listening' ||
                        voiceState === 'processing' ||
                        ocrState === 'processing' ||
                        translateText.isPending
                      }
                      className="bhasha-focus inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#df7c62]/30 bg-[#df7c62]/[.07] px-3 py-2 text-xs font-bold text-[#a9513e] transition-colors hover:bg-[#df7c62]/[.13] disabled:cursor-wait disabled:opacity-55"
                      data-testid="button-camera-scan"
                    >
                      {ocrState === 'processing' ? (
                        <LoaderCircle className="size-3.5 animate-spin" />
                      ) : (
                        <Camera className="size-3.5" />
                      )}
                      {ocrState === 'processing' ? 'Scanning image' : 'Camera / Scan image'}
                    </button>
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="sr-only"
                      onChange={handleImageSelected}
                      data-testid="input-image-scan"
                    />
                  </div>
                  {!ocrError && ocrState === 'idle' && (
                    <p className="mt-2 text-[11px] leading-4 text-muted-foreground" data-testid="status-camera-help">
                      On a phone, allow camera access when prompted. If access is blocked, allow it in browser settings or choose an existing image.
                    </p>
                  )}
                  <div className="mt-3 space-y-2 text-xs" aria-live="polite">
                    {voiceState === 'listening' && (
                      <p className="flex items-center gap-1.5 font-semibold text-primary" data-testid="status-voice-listening">
                        <span className="size-2 animate-pulse rounded-full bg-primary" />
                        Listening in {sourceMeta?.name ?? 'the selected language'}...
                      </p>
                    )}
                    {voiceState === 'processing' && (
                      <p className="flex items-center gap-1.5 text-muted-foreground" data-testid="status-voice-processing">
                        <LoaderCircle className="size-3.5 animate-spin" />
                        Converting your speech and translating it...
                      </p>
                    )}
                    {voiceError && (
                      <p className="flex items-start gap-1.5 font-semibold text-destructive" data-testid="status-voice-error">
                        <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                        {voiceError}
                      </p>
                    )}
                    {ocrState === 'processing' && (
                      <p className="flex items-center gap-1.5 text-muted-foreground" data-testid="status-ocr-processing">
                        <LoaderCircle className="size-3.5 animate-spin" />
                        Reading {ocrFileName || 'your image'} ({ocrProgress}%)
                      </p>
                    )}
                    {ocrError && (
                      <p className="flex items-start gap-1.5 font-semibold text-destructive" data-testid="status-ocr-error">
                        <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                        {ocrError}
                      </p>
                    )}
                    {ocrQualityWarning && (
                      <p className="flex items-start gap-1.5 font-semibold text-destructive" role="status" data-testid="status-ocr-quality-warning">
                        <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                        {ocrQualityWarning}
                      </p>
                    )}
                  </div>
                  {ocrText && (
                    <div className="mt-4 rounded-xl border border-[#df7c62]/20 bg-[#df7c62]/[.045] p-3" data-testid="ocr-text-preview">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#a9513e]">
                        <ImageIcon className="size-3.5" />
                        Text found in {ocrFileName || 'image'}
                      </div>
                      <p className="mt-2 max-h-24 overflow-auto whitespace-pre-wrap text-xs leading-5 text-foreground/80">
                        {ocrText}
                      </p>
                        {ocrConfidence !== null && !ocrQualityWarning && (
                          <p className="mt-2 text-[11px] text-muted-foreground">
                            OCR confidence: {Math.round(ocrConfidence)}%
                          </p>
                        )}
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] leading-4 text-muted-foreground">
                          Review and correct the text above before translating.
                        </p>
                        <button
                          type="button"
                          onClick={() => translateDraft(text)}
                          disabled={translateText.isPending || !text.trim()}
                          className="bhasha-focus inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-primary/20 bg-primary/[.06] px-2.5 py-1.5 text-[11px] font-bold text-primary disabled:opacity-50"
                          data-testid="button-translate-reviewed-ocr"
                        >
                          Translate reviewed text
                          <Send className="size-3" />
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                    <span>{text.length.toLocaleString()} / 12,000 characters</span>
                    {text.length > 0 && (
                      <button
                        type="button"
                        onClick={clearComposer}
                        className="bhasha-focus inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-semibold transition-colors hover:bg-muted hover:text-foreground"
                        data-testid="button-clear-input"
                      >
                        <Eraser className="size-3.5" />
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                <div className="relative p-5 sm:p-7">
                  <button
                    type="button"
                    onClick={swapLanguages}
                    disabled={isLanguageLoading || !sourceLanguage || !targetLanguage || translateText.isPending || voiceState === 'listening' || voiceState === 'processing' || ocrState === 'processing'}
                    aria-label="Swap source and target languages"
                    className="bhasha-focus absolute -top-5 left-1/2 z-10 flex size-10 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-card text-primary shadow-[0_4px_10px_hsl(185_32%_17%_/_0.1)] transition-transform hover:rotate-180 hover:bg-secondary disabled:pointer-events-none disabled:opacity-50 lg:-left-5 lg:top-1/2 lg:-translate-y-1/2 lg:translate-x-0"
                    data-testid="button-swap-languages"
                  >
                    <ArrowLeftRight className="size-4" />
                  </button>
                  <div className="mb-5 flex items-center justify-between gap-3">
                    <label htmlFor="target-language" className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
                      I want to say it in
                    </label>
                    <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">
                      Translation
                    </span>
                  </div>
                  <select
                    id="target-language"
                    value={targetLanguage}
                    onChange={(event) => {
                      invalidateTranslation();
                      setTargetLanguage(event.target.value);
                      setInputError('');
                    }}
                    disabled={isLanguageLoading || voiceState === 'listening' || voiceState === 'processing' || translateText.isPending}
                    className="bhasha-focus bhasha-select h-12 w-full cursor-pointer rounded-xl border border-border bg-background px-4 pr-10 text-sm font-semibold text-foreground transition-colors hover:border-primary/55 disabled:cursor-wait disabled:opacity-60"
                    data-testid="select-target-language"
                  >
                    {isLanguageLoading ? (
                      <option>Loading languages...</option>
                    ) : (
                      languages.map((language) => (
                        <option key={language.code} value={language.code}>
                          {languageLabel(language, language.code)}
                        </option>
                      ))
                    )}
                  </select>
                  <div
                    className={`mt-5 min-h-[13rem] rounded-xl border border-dashed p-5 transition-colors sm:p-4 ${
                      result ? 'border-primary/35 bg-primary/[.035]' : 'border-border bg-background/55'
                    }`}
                    dir={targetMeta?.direction ?? 'ltr'}
                    data-testid="translation-result-panel"
                  >
                    {translateText.isPending ? (
                      <div className="space-y-4" aria-live="polite" data-testid="status-translation-loading">
                        <div className="bhasha-loading-pulse h-4 w-4/5 rounded bg-muted" />
                        <div className="bhasha-loading-pulse h-4 w-3/5 rounded bg-muted" />
                        <div className="bhasha-loading-pulse h-4 w-2/5 rounded bg-muted" />
                        <p className="pt-3 text-xs font-medium text-muted-foreground" dir="ltr">
                          Finding the clearest way to say it...
                        </p>
                      </div>
                    ) : result ? (
                      <div className="bhasha-slide" aria-live="polite" data-testid="text-translation-result">
                        <p className="whitespace-pre-wrap text-[17px] leading-8 text-foreground sm:text-[18px]">
                          {result.translatedText}
                        </p>
                        <div className="mt-6 flex items-center justify-between gap-3 border-t border-primary/10 pt-3" dir="ltr">
                          <span className="text-[11px] font-medium text-muted-foreground">
                            {result.characterCount.toLocaleString()} characters · {result.model}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={isSpeaking ? stopSpeaking : speakResult}
                              className="bhasha-focus inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold text-primary transition-colors hover:bg-secondary/65"
                              aria-label={isSpeaking ? 'Stop speaking translation' : 'Speak translation aloud'}
                              data-testid="button-speak-translation"
                            >
                              {isSpeaking ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
                              {isSpeaking ? 'Stop' : 'Listen'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void copyResult()}
                              className="bhasha-focus inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold text-primary transition-colors hover:bg-secondary/65"
                              data-testid="button-copy-translation"
                            >
                              {copied ? <Check className="size-3.5" /> : <Clipboard className="size-3.5" />}
                              {copied ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex min-h-[11rem] flex-col items-center justify-center text-center">
                        <div className="mb-3 flex size-11 items-center justify-center rounded-full bg-secondary/50 text-primary">
                          <ChevronRight className="size-5" />
                        </div>
                        <p className="text-sm font-semibold text-foreground/75">Your translation will appear here</p>
                        <p className="mt-1 max-w-xs text-xs leading-5 text-muted-foreground">
                          Choose your languages, write a thought, and let&apos;s find its other voice.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 border-t border-border/80 bg-[#f3ead9]/35 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
                <div className="min-h-6 text-xs" aria-live="polite">
                  {inputError && (
                    <p className="flex items-center gap-1.5 font-semibold text-destructive" data-testid="status-input-error">
                      <AlertCircle className="size-3.5" />
                      {inputError}
                    </p>
                  )}
                  {!inputError && languagesQuery.isError && (
                    <p className="flex items-center gap-1.5 text-muted-foreground" data-testid="status-language-error">
                      <AlertCircle className="size-3.5 text-[#c56c55]" />
                      Common languages are ready while we reconnect.
                      <button
                        type="button"
                        onClick={() => void languagesQuery.refetch()}
                        className="ml-1 font-bold text-primary underline underline-offset-2"
                        data-testid="button-retry-languages"
                      >
                        Retry
                      </button>
                    </p>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={translateText.isPending || isLanguageLoading || voiceState === 'listening' || voiceState === 'processing' || ocrState === 'processing'}
                  className="bhasha-focus inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-bold text-primary-foreground shadow-[4px_4px_0_hsl(35_84%_84%)] transition-all hover:-translate-y-0.5 hover:shadow-[5px_6px_0_hsl(35_84%_84%)] active:translate-y-0 active:shadow-[2px_2px_0_hsl(35_84%_84%)] disabled:cursor-wait disabled:opacity-60 disabled:hover:translate-y-0"
                  data-testid="button-translate"
                >
                  {translateText.isPending ? (
                    <>
                      <LoaderCircle className="size-4 animate-spin" />
                      Translating
                    </>
                  ) : (
                    <>
                      Translate
                      <Send className="size-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          </Form>
        </section>

        <section className="bhasha-rise bhasha-delay-2 mt-10 grid gap-7 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-16">
          <div>
            {translateText.isError && (
              <div className="mb-6 flex items-start gap-3 rounded-2xl border border-destructive/25 bg-destructive/[.06] p-4 text-sm" role="alert" data-testid="status-translation-error">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                <div className="flex-1">
                  <p className="font-bold text-foreground">That one didn&apos;t make it across.</p>
                  <p className="mt-1 leading-6 text-muted-foreground">
                    {errorMessage(translateText.error, 'Please check your connection and try again.')}
                  </p>
                  <button
                    type="button"
                    onClick={() => void form.handleSubmit(handleTranslate)()}
                    className="bhasha-focus mt-3 inline-flex items-center gap-1.5 rounded-lg bg-card px-3 py-2 text-xs font-bold text-primary shadow-sm hover:bg-secondary/50"
                    data-testid="button-retry-translation"
                  >
                    <RefreshCw className="size-3.5" />
                    Try again
                  </button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-primary" />
                Clear meaning, natural tone
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-[#df7c62]" />
                Designed for short, useful writing
              </span>
            </div>
          </div>

          <aside aria-label="Recent translations">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.15em] text-muted-foreground">
                <Clock3 className="size-3.5" />
                Recent
              </h2>
              {recent.length > 0 && (
                <button
                  type="button"
                  onClick={() => setRecent([])}
                  className="bhasha-focus rounded px-1.5 py-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
                  data-testid="button-clear-recent"
                >
                  Clear all
                </button>
              )}
            </div>
            {recent.length === 0 ? (
              <div className="bhasha-dashed rounded-2xl px-4 py-5" data-testid="empty-recent-translations">
                <p className="text-sm font-semibold text-foreground/70">Nothing here yet.</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Your last few translations will stay here for this session.
                </p>
              </div>
            ) : (
              <div className="space-y-2" data-testid="list-recent-translations">
                {recent.map((item) => {
                  const itemSource = languages.find((language) => language.code === item.sourceLanguage);
                  const itemTarget = languages.find((language) => language.code === item.targetLanguage);
                  return (
                    <button
                      type="button"
                      key={item.id}
                      onClick={() => loadRecent(item)}
                      className="bhasha-focus group w-full rounded-xl border border-border/75 bg-card/65 p-3 text-left transition-all hover:-translate-y-0.5 hover:border-primary/35 hover:bg-card"
                      data-testid={`button-recent-translation-${item.id}`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                        <span>{itemSource?.code ?? item.sourceLanguage} <span className="mx-1 text-primary">→</span> {itemTarget?.code ?? item.targetLanguage}</span>
                        <ChevronRight className="size-3 transition-transform group-hover:translate-x-0.5" />
                      </div>
                      <p className="mt-2 truncate text-xs font-semibold text-foreground/75">{item.inputText}</p>
                      <p className="mt-1 truncate text-xs text-muted-foreground">{item.translatedText}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </aside>
        </section>

        <DocumentTranslator languages={languages} />
        <ConversationMode languages={languages} />

        <footer className="mt-14 flex flex-col gap-2 border-t border-border/70 py-5 text-[11px] leading-5 text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>Language is a bridge. Bhasha helps you cross it.</p>
          <p>{languages.length} languages available today</p>
        </footer>
      </div>
    </main>
  );
}

export default Home;
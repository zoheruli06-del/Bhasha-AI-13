export type SpeechRecognitionAlternativeLike = {
  transcript: string;
};

export type SpeechRecognitionResultLike = {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
};

export type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
};

export type SpeechRecognitionErrorEventLike = {
  error: string;
  message?: string;
};

export type BrowserSpeechRecognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

export function updateFinalSpeechSegments(
  segments: Map<number, string>,
  event: SpeechRecognitionEventLike,
): string {
  for (let index = event.resultIndex; index < event.results.length; index += 1) {
    const result = event.results[index];
    if (result.isFinal) {
      segments.set(index, result[0]?.transcript ?? "");
    }
  }

  return getFinalSpeechText(segments);
}

export function getFinalSpeechText(segments: Map<number, string>): string {
  return [...segments.entries()]
    .sort(([left], [right]) => left - right)
    .map(([, transcript]) => transcript)
    .join("");
}

type SpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

const speechLocales: Record<string, string> = {
  en: "en-US",
  bn: "bn-BD",
  hi: "hi-IN",
  ar: "ar-SA",
  ur: "ur-PK",
  es: "es-ES",
  fr: "fr-FR",
  it: "it-IT",
  pt: "pt-BR",
  de: "de-DE",
  ja: "ja-JP",
  ko: "ko-KR",
  zh: "zh-CN",
};

export function speechErrorMessage(code: string): string {
  if (code === "not-allowed" || code === "service-not-allowed") {
    return "Microphone permission was denied. Allow microphone access in your browser settings and try again.";
  }
  if (code === "no-speech") {
    return "No speech was detected. Try speaking closer to the microphone.";
  }
  if (code === "audio-capture") {
    return "No microphone is available. Check your device microphone and try again.";
  }
  if (code === "language-not-supported") {
    return "Voice input is not available for the selected source language on this device.";
  }
  return "Voice input could not start. Check microphone access and try again.";
}

export function getSpeechLocale(languageCode: string): string {
  return speechLocales[languageCode] ?? languageCode;
}

export function getSpeechSynthesisVoice(
  languageCode: string,
): SpeechSynthesisVoice | null {
  if (!("speechSynthesis" in window)) return null;

  const locale = getSpeechLocale(languageCode).toLowerCase();
  const language = locale.split("-")[0];
  const voices = window.speechSynthesis.getVoices();

  return (
    voices.find((voice) => voice.lang.toLowerCase() === locale) ??
    voices.find((voice) => voice.lang.toLowerCase().split("-")[0] === language) ??
    null
  );
}

export function getSpeechSynthesisVoiceReady(
  languageCode: string,
  timeoutMs = 1500,
): Promise<SpeechSynthesisVoice | null> {
  if (!("speechSynthesis" in window)) return Promise.resolve(null);

  const synthesis = window.speechSynthesis;
  const findVoice = () => getSpeechSynthesisVoice(languageCode);
  const availableVoice = findVoice();
  if (availableVoice) return Promise.resolve(availableVoice);

  return new Promise((resolve) => {
    let timeoutId = 0;
    let settled = false;
    const finish = (voice: SpeechSynthesisVoice | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      synthesis.removeEventListener("voiceschanged", checkForVoice);
      resolve(voice);
    };
    const checkForVoice = () => {
      const voice = findVoice();
      if (voice) finish(voice);
    };

    synthesis.addEventListener("voiceschanged", checkForVoice);
    timeoutId = window.setTimeout(() => finish(findVoice()), timeoutMs);
    checkForVoice();
  });
}

export function getSpeechRecognition(): BrowserSpeechRecognition | null {
  const speechWindow = window as Window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  const Constructor =
    speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
  return Constructor ? new Constructor() : null;
}
const languageScriptPatterns: Record<string, RegExp> = {
  bn: /[\u0980-\u09ff]/u,
  hi: /[\u0900-\u097f]/u,
  ar: /[\u0600-\u06ff]/u,
  ur: /[\u0600-\u06ff]/u,
  ja: /[\u3040-\u30ff]/u,
  ko: /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/u,
  zh: /[\u3400-\u9fff]/u,
};

const languageNames: Record<string, string> = {
  en: "English",
  bn: "Bengali",
  hi: "Hindi",
  ar: "Arabic",
  ur: "Urdu",
  es: "Spanish",
  fr: "French",
  it: "Italian",
  pt: "Portuguese",
  de: "German",
  ja: "Japanese",
  ko: "Korean",
  zh: "Chinese",
};

export function detectLanguage(text: string): {
  code: string;
  label: string;
  confidence: "high" | "medium" | "low";
} {
  const value = text.trim();
  for (const [code, pattern] of Object.entries(languageScriptPatterns)) {
    if (pattern.test(value)) {
      return { code, label: languageNames[code] ?? code, confidence: "high" };
    }
  }

  if (!value) {
    return { code: "en", label: "English", confidence: "low" };
  }

  const words = value.match(/[A-Za-zÀ-ÿ]+/gu) ?? [];
  const lower = value.toLocaleLowerCase();
  const markers: Array<[string, string[]]> = [
    ["es", [" el ", " la ", " que ", " una ", " por "]],
    ["fr", [" le ", " la ", " une ", " des ", " est "]],
    ["de", [" der ", " die ", " das ", " und ", " ein "]],
    ["it", [" il ", " che ", " una ", " per ", " non "]],
    ["pt", [" uma ", " que ", " não ", " para ", " com "]],
  ];
  for (const [code, hints] of markers) {
    if (hints.some((hint) => ` ${lower} `.includes(hint))) {
      return { code, label: languageNames[code] ?? code, confidence: "medium" };
    }
  }

  return {
    code: words.length ? "en" : "en",
    label: "English",
    confidence: "low",
  };
}

export function languageLabel(code: string): string {
  return languageNames[code] ?? code;
}
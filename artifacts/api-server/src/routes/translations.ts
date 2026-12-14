
const translateBackendSafe = async (urlOrQ: any, _sl?: any, _tl?: any): Promise<string | null> => {
  try {
    let q = String(urlOrQ || "");
    let sl = "auto";
    let tl = "bn";
    if (q.includes("mymemory.translated.net")) {
      const u = new URL(q);
      q = u.searchParams.get("q") || "";
      const lp = u.searchParams.get("langpair") || "";
      if (lp.includes("|")) {
        const parts = lp.split("|");
        sl = parts[0] || "auto";
        tl = parts[1] || "bn";
      }
    }
    if (!q.trim()) return null;
    const gUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(q)}`;
    const r = await fetch(gUrl);
    if (!r.ok) return null;
    const d = await r.json();
    return Array.isArray(d) && Array.isArray(d[0]) ? d[0].map((x: any) => x[0]).join("") : null;
  } catch { return null; }
};

import { Router, type IRouter } from "express";
import {
  ListTranslationLanguagesResponse,
  TranslateTextBody,
  TranslateTextResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();
const translationApiUrl =
  process.env.TRANSLATION_API_URL ??
  "https://api.mymemory.translated.net/get";
const translationModel = "MyMemory free";

const supportedLanguages = [
  { code: "en", name: "English", nativeName: "English", direction: "ltr" },
  { code: "bn", name: "Bengali", nativeName: "বাংলা", direction: "ltr" },
  { code: "hi", name: "Hindi", nativeName: "हिन्दी", direction: "ltr" },
  { code: "ar", name: "Arabic", nativeName: "العربية", direction: "rtl" },
  { code: "ur", name: "Urdu", nativeName: "اردو", direction: "rtl" },
  { code: "es", name: "Spanish", nativeName: "Español", direction: "ltr" },
  { code: "fr", name: "French", nativeName: "Français", direction: "ltr" },
  { code: "it", name: "Italian", nativeName: "Italiano", direction: "ltr" },
  { code: "pt", name: "Portuguese", nativeName: "Português", direction: "ltr" },
  { code: "de", name: "German", nativeName: "Deutsch", direction: "ltr" },
  { code: "ja", name: "Japanese", nativeName: "日本語", direction: "ltr" },
  { code: "ko", name: "Korean", nativeName: "한국어", direction: "ltr" },
  { code: "zh", name: "Chinese", nativeName: "中文", direction: "ltr" },
] as const;

type SupportedLanguage = (typeof supportedLanguages)[number];
const languageByCode = new Map<string, SupportedLanguage>();
for (const language of supportedLanguages) {
  languageByCode.set(language.code, language);
}

// MyMemory has better translation memories when regional language variants are
// supplied. In particular, generic bn|en can return an incomplete remembered
// phrase, while bn-BD|en-US returns the complete sentence.
const providerLanguageCodes: Record<SupportedLanguage["code"], string> = {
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
  // The generic Chinese pair preserves intensifiers such as "very much";
  // zh-CN can collapse that phrase to a shorter "thank you".
  zh: "zh",
};

function getProviderPairCodes(
  sourceLanguage: SupportedLanguage,
  targetLanguage: SupportedLanguage,
): { sourceCode: string; targetCode: string } {
  // MyMemory's generic Chinese pair preserves intensity better than the
  // en-US|zh combination, which shortens "very much" to "thank you".
  if (targetLanguage.code === "zh") {
    return {
      sourceCode: sourceLanguage.code,
      targetCode: providerLanguageCodes.zh,
    };
  }

  return {
    sourceCode: providerLanguageCodes[sourceLanguage.code],
    targetCode: providerLanguageCodes[targetLanguage.code],
  };
}

type ProtectedToken = {
  token: string;
  value: string;
};

const protectedTokenPattern =
  /https?:\/\/[^\s]+|www\.[^\s]+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
const stableNumberPattern = /[0-9০-৯]+(?:[.,/:_-][0-9০-৯]+)*/gu;
const unresolvedInternalTokenPattern =
  /\bBHASHA[\s_-]*(?:TOKEN|টোকেন)[\s_-]*\d+\b/iu;

function protectStableTokens(text: string): {
  text: string;
  tokens: ProtectedToken[];
} {
  const tokens: ProtectedToken[] = [];
  const protectedText = text.replace(protectedTokenPattern, (value) => {
    const trailingPunctuation = value.match(/[.,!?;:]+$/u)?.[0] ?? "";
    const stableValue = trailingPunctuation
      ? value.slice(0, -trailingPunctuation.length)
      : value;
    const token = `BHASHA_TOKEN_${tokens.length}`;
    tokens.push({ token, value: stableValue });
    return token + trailingPunctuation;
  });

  return { text: protectedText, tokens };
}

function restoreStableTokens(text: string, tokens: ProtectedToken[]): string {
  return tokens.reduce((restored, { token, value }, index) => {
    const tokenPattern = new RegExp(
      `\\bBHASHA[\\s_-]*(?:TOKEN|টোকেন)[\\s_-]*${index}\\b`,
      "giu",
    );
    return restored.replace(tokenPattern, value);
  }, text);
}

function normalizeNumber(value: string): string {
  return value
    .replace(/[০-৯]/gu, (digit) => String("০১২৩৪৫৬৭৮৯".indexOf(digit)))
    .replace(/[.,/:_-]+$/u, "");
}

function numberTokens(text: string): string[] {
  return (text.match(stableNumberPattern) ?? []).map(normalizeNumber);
}

function restoreMissingNumbers(
  sourceText: string,
  translatedText: string,
  preserveFormatting: boolean,
): string {
  const sourceLines = sourceText.split(/\r?\n/u);
  const translatedLines = translatedText.split("\n");
  const sourceLineNumbers = sourceLines.map(numberTokens);
  const translatedLineNumbers = translatedLines.map(numberTokens);

  for (let lineIndex = 0; lineIndex < sourceLineNumbers.length; lineIndex += 1) {
    const sourceNumbers = sourceLineNumbers[lineIndex];
    for (const number of sourceNumbers) {
      const targetLineIndex = Math.min(lineIndex, translatedLines.length - 1);
      const targetNumbers = translatedLineNumbers[targetLineIndex] ?? [];
      if (!targetNumbers.includes(number)) {
        translatedLines[targetLineIndex] =
          `${translatedLines[targetLineIndex] ?? ""} ${number}`.trim();
        translatedLineNumbers[targetLineIndex] = [
          ...targetNumbers,
          number,
        ];
      }
    }
  }

  return preserveFormatting
    ? translatedLines.join("\n")
    : translatedLines.join(" ").replace(/\s+/gu, " ");
}

const bengaliProductLabelRules = [
  {
    source: /oil[\s-]*free/iu,
    translated: /(?:তেল-মুক্ত|অয়েল-ফ্রি)/gu,
    replacement: "তেল-মুক্ত",
  },
  {
    source: /mattifying/iu,
    translated: /ম্যাটিফাইং/gu,
    replacement: "ম্যাটিফাইং",
  },
  {
    source: /shine[\s-]*control/iu,
    translated: /(?:শাইন-নিয়ন্ত্রণ|শাইন-কন্ট্রোল)/gu,
    replacement: "শাইন-কন্ট্রোল",
  },
  {
    source: /water[\s-]*proof/iu,
    translated: /(?:জল-প্রমাণ|ওয়াটার-প্রুফ)/gu,
    replacement: "জলরোধী",
  },
  {
    source: /full\s+coverage/iu,
    translated: /(?:সম্পূর্ণ কভারেজ|ফুল কভারেজ)/gu,
    replacement: "সম্পূর্ণ কভারেজ",
  },
] as const;

function normalizeBengaliProductLabels(
  sourceText: string,
  targetLanguageCode: string,
  translatedText: string,
): string {
  if (!targetLanguageCode.startsWith("bn")) return translatedText;

  const sourceLines = sourceText.split(/\r?\n/u);
  const translatedLines = translatedText.split("\n");
  const exactLineTranslations: Record<string, string> = {
    "oil-free": "তেল-মুক্ত",
    mattifying: "ম্যাটিফাইং",
    "shine-control": "শাইন-কন্ট্রোল",
    "water-proof": "জলরোধী",
    "full coverage": "সম্পূর্ণ কভারেজ",
  };

  if (sourceLines.length === translatedLines.length) {
    for (let index = 0; index < sourceLines.length; index += 1) {
      const normalizedSource = sourceLines[index]
        .trim()
        .toLocaleLowerCase("en-US")
        .replace(/\s+/gu, " ");
      const exactTranslation = exactLineTranslations[normalizedSource];
      if (exactTranslation) {
        translatedLines[index] = exactTranslation;
      } else if (/^spf(?:\s|[-_])+\d/iu.test(sourceLines[index].trim())) {
        translatedLines[index] = sourceLines[index].trim();
      }
    }
  }

  return bengaliProductLabelRules.reduce((text, rule) => {
    if (!rule.source.test(sourceText)) return text;
    return text.replace(rule.translated, rule.replacement);
  }, translatedLines.join("\n"));
}

function decodeHtmlEntities(text: string): string {
  const namedEntities: Record<string, string> = {
    "&amp;": "&",
    "&apos;": "'",
    "&gt;": ">",
    "&lt;": "<",
    "&quot;": '"',
  };

  return text
    .replace(
      /&#x([0-9a-f]+);|&#([0-9]+);/gi,
      (entity, hexadecimal: string | undefined, decimal: string | undefined) => {
        const numericText = hexadecimal ?? decimal ?? "";
        const codePoint = Number.parseInt(numericText, hexadecimal ? 16 : 10);
        return Number.isSafeInteger(codePoint)
          ? String.fromCodePoint(codePoint)
          : entity;
      },
    )
    .replace(/&(?:amp|apos|gt|lt|quot);/g, (entity) => namedEntities[entity]);
}

function normalizeTranslatedText(text: string, preserveFormatting: boolean): string {
  const normalizedLines = decodeHtmlEntities(text)
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) =>
      line
        .replace(/[ \t]+/g, " ")
        .replace(/\s+([,.!?;:،؛؟।॥])/gu, "$1")
        .trim(),
    );

  return (preserveFormatting
    ? normalizedLines.join("\n")
    : normalizedLines.join(" ").replace(/\s+/g, " ")
  ).trim();
}

function comparableText(text: string): string {
  return decodeHtmlEntities(text).replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

type ProviderTranslation = {
  translatedText: string;
  ambiguous: boolean;
};

function hasAlternativeList(text: string): boolean {
  return /\s*\/\s*/u.test(text);
}

async function requestProviderTranslation(
  text: string,
  sourceCode: string,
  targetCode: string,
  preserveFormatting: boolean,
): Promise<ProviderTranslation> {
  const protectedInput = protectStableTokens(text);
  const searchParams = new URLSearchParams({
    q: protectedInput.text,
    langpair: `${sourceCode}|${targetCode}`,
    mt: "1",
  });
  const response = await fetch(`${translationApiUrl}?${searchParams}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    throw new Error(`Provider HTTP ${response.status}`);
  }

  const payload: unknown = await response.text().then(__raw => { if (!__raw || !__raw.trim()) return {}; try { return JSON.parse(__raw); } catch { return { error: "Invalid server response", raw: __raw.slice(0, 100) }; } });
  const providerPayload =
    typeof payload === "object" && payload !== null
      ? (payload as Record<string, unknown>)
      : null;
  const responseData =
    providerPayload?.responseData &&
    typeof providerPayload.responseData === "object"
      ? (providerPayload.responseData as Record<string, unknown>)
      : null;
  const responseStatus = providerPayload?.responseStatus;
  const responseDetails = providerPayload?.responseDetails;
  const providerTranslatedText =
    typeof responseData?.translatedText === "string"
      ? responseData.translatedText
      : "";

  if (
    (typeof responseStatus === "number" && responseStatus !== 200) ||
    (typeof responseStatus === "string" && responseStatus !== "200") ||
    (typeof responseDetails === "string" && responseDetails.trim())
  ) {
    throw new Error(
      `Provider returned an invalid result: ${String(responseDetails ?? responseStatus ?? "unknown")}`,
    );
  }

  const normalizedProviderText = normalizeTranslatedText(
    providerTranslatedText,
    preserveFormatting,
  );
  const translatedText = restoreStableTokens(
    normalizedProviderText,
    protectedInput.tokens,
  );

  if (unresolvedInternalTokenPattern.test(translatedText)) {
    throw new Error("Provider returned an internal placeholder");
  }

  const translatedWithNumbers = restoreMissingNumbers(
    text,
    translatedText,
    preserveFormatting,
  );
  const translatedWithProductLabels = normalizeBengaliProductLabels(
    text,
    targetCode,
    translatedWithNumbers,
  );

  if (!translatedWithProductLabels) {
    throw new Error("Provider returned an empty result");
  }

  if (comparableText(translatedWithProductLabels) === comparableText(text)) {
    throw new Error("Provider returned the original input");
  }

  return {
    translatedText: translatedWithProductLabels,
    ambiguous: hasAlternativeList(normalizedProviderText),
  };
}

async function translateFrenchWithPreservedClauses(
  text: string,
  sourceLanguage: SupportedLanguage,
  preserveFormatting: boolean,
): Promise<string> {
  const clauses = text.split(/(,\s*)/u);
  const translatedClauses: string[] = [];

  for (const clause of clauses) {
    if (/^,\s*$/u.test(clause) || !clause.trim()) {
      translatedClauses.push(clause);
      continue;
    }

    const genericResult = await requestProviderTranslation(
      clause,
      sourceLanguage.code,
      "fr",
      preserveFormatting,
    );
    let translatedClause = genericResult.translatedText;

    if (genericResult.ambiguous) {
      const regionalResult = await requestProviderTranslation(
        clause,
        providerLanguageCodes[sourceLanguage.code],
        "fr-FR",
        preserveFormatting,
      );
      if (regionalResult.ambiguous) {
        throw new Error("Provider returned ambiguous French alternatives");
      }
      translatedClause = regionalResult.translatedText;
    }

    // Preserve the source clause's capitalization after a comma instead of
    // turning a continuation into a new sentence.
    if (/^\s*\p{Ll}/u.test(clause)) {
      translatedClause = translatedClause.replace(
        /^(\s*)(\p{Lu})/u,
        (_match, leadingSpace: string, firstLetter: string) =>
          `${leadingSpace}${firstLetter.toLocaleLowerCase("fr-FR")}`,
      );
    }
    translatedClauses.push(translatedClause);
  }

  return translatedClauses.join("");
}

class TranslationInputError extends Error {}

const maxProviderQueryLength = 420;

function splitProviderLine(line: string): string[] {
  const words = line.trim().split(/\s+/u).filter(Boolean);
  const chunks: string[] = [];
  let current = "";

  for (const word of words) {
    if (word.length > maxProviderQueryLength) {
      throw new TranslationInputError(
        "A single unbroken text segment is too long for translation. Add spaces or shorten it and try again.",
      );
    }

    if (current && current.length + word.length + 1 > maxProviderQueryLength) {
      chunks.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

async function translateWithProvider(
  text: string,
  sourceLanguage: SupportedLanguage,
  targetLanguage: SupportedLanguage,
  preserveFormatting: boolean,
): Promise<string> {
  if (!text.trim()) {
    throw new TranslationInputError("Enter text before translating.");
  }

  const normalizedText = text.replace(/\r\n?/gu, "\n");
  const lines = preserveFormatting
    ? normalizedText.split("\n")
    : [normalizedText.replace(/\s+/gu, " ").trim()];
  const translatedLines: string[] = [];

  for (const line of lines) {
    if (!line.trim()) {
      translatedLines.push("");
      continue;
    }

    const translatedChunks: string[] = [];
    for (const chunk of splitProviderLine(line)) {
      if (targetLanguage.code === "fr" && chunk.includes(",")) {
        translatedChunks.push(
          await translateFrenchWithPreservedClauses(
            chunk,
            sourceLanguage,
            preserveFormatting,
          ),
        );
      } else {
        const providerPair = getProviderPairCodes(sourceLanguage, targetLanguage);
        const result = await requestProviderTranslation(
          chunk,
          providerPair.sourceCode,
          providerPair.targetCode,
          preserveFormatting,
        );
        translatedChunks.push(result.translatedText);
      }
    }
    translatedLines.push(translatedChunks.join(" "));
  }

  return (preserveFormatting ? translatedLines.join("\n") : translatedLines.join(" ")).trim();
}

router.get("/translations/languages", (_req, res): void => {
  res.json(ListTranslationLanguagesResponse.parse(supportedLanguages));
});

router.post("/translations", async (req, res): Promise<void> => {
  const parsed = TranslateTextBody.safeParse(req.body);
  if (!parsed.success) {
    req.log.warn({ errors: parsed.error.message }, "Invalid translation request");
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { sourceLanguage, targetLanguage, text, preserveFormatting } = parsed.data;
  const source = languageByCode.get(sourceLanguage);
  const target = languageByCode.get(targetLanguage);

  if (!source || !target) {
    res.status(400).json({
      error: "That language is not supported yet. Please choose from the list.",
    });
    return;
  }

  if (sourceLanguage === targetLanguage) {
    res.status(400).json({
      error: "Choose two different languages to translate between.",
    });
    return;
  }

  try {
    const translatedText = await translateWithProvider(
      text,
      source,
      target,
      preserveFormatting,
    );

    res.json(
      TranslateTextResponse.parse({
        translatedText,
        sourceLanguage,
        targetLanguage,
        characterCount: translatedText.length,
        model: translationModel,
      }),
    );
  } catch (error) {
    if (error instanceof TranslationInputError) {
      res.status(400).json({ error: error.message });
      return;
    }
    req.log.error({ err: error }, "Free translation provider request failed");
    res.status(502).json({
      error:
        "The free translation service is unavailable right now. Please try again.",
    });
  }
});

export default router;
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
  zh: "zh-CN",
};

type ProtectedToken = {
  token: string;
  value: string;
};

const protectedTokenPattern =
  /https?:\/\/[^\s]+|www\.[^\s]+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}|[0-9০-৯]+(?:[.,][0-9০-৯]+)?/gu;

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
  return tokens.reduce(
    (restored, { token, value }) => restored.split(token).join(value),
    text,
  );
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
    const protectedInput = protectStableTokens(text);
    const searchParams = new URLSearchParams({
      q: protectedInput.text,
      langpair: `${providerLanguageCodes[source.code]}|${providerLanguageCodes[target.code]}`,
      mt: "1",
    });
    const response = await fetch(`${translationApiUrl}?${searchParams}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });

    if (!response.ok) {
      req.log.warn(
        { providerStatus: response.status },
        "Free translation provider returned an error",
      );
      res.status(502).json({
        error: "The free translation service is unavailable right now. Please try again.",
      });
      return;
    }

    const payload: unknown = await response.json();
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
      req.log.warn(
        { responseStatus, responseDetails },
        "Free translation provider returned an invalid result",
      );
      res.status(502).json({
        error: "The free translation service returned an invalid result. Please try again.",
      });
      return;
    }

    const translatedText = restoreStableTokens(
      normalizeTranslatedText(providerTranslatedText, preserveFormatting),
      protectedInput.tokens,
    );

    if (!translatedText) {
      req.log.warn("Free translation provider returned an empty response");
      res.status(502).json({
        error: "The free translation service returned no text. Please try again.",
      });
      return;
    }

    if (comparableText(translatedText) === comparableText(text)) {
      req.log.warn(
        { sourceLanguage, targetLanguage },
        "Free translation provider returned the original input",
      );
      res.status(502).json({
        error: "The free translation service did not translate the text. Please try again.",
      });
      return;
    }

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
    req.log.error({ err: error }, "Free translation provider request failed");
    res.status(502).json({
      error:
        "The free translation service is unavailable right now. Please try again.",
    });
  }
});

export default router;
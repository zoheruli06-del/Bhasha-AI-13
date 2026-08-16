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

  const { sourceLanguage, targetLanguage, text, preserveFormatting } =
    parsed.data;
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
    const searchParams = new URLSearchParams({
      q: text,
      langpair: `${sourceLanguage}|${targetLanguage}`,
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
    const translatedText =
      typeof payload === "object" &&
      payload !== null &&
      "responseData" in payload &&
      typeof payload.responseData === "object" &&
      payload.responseData !== null &&
      "translatedText" in payload.responseData &&
      typeof payload.responseData.translatedText === "string"
        ? payload.responseData.translatedText.trim()
        : "";

    if (!translatedText) {
      req.log.warn("Free translation provider returned an empty response");
      res.status(502).json({
        error: "The free translation service returned no text. Please try again.",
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
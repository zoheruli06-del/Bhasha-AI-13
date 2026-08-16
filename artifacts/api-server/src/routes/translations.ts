import OpenAI from "openai";
import { Router, type IRouter } from "express";
import {
  ListTranslationLanguagesResponse,
  TranslateTextBody,
  TranslateTextResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();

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

  if (!process.env.OPENAI_API_KEY) {
    req.log.error("OPENAI_API_KEY is not configured");
    res.status(502).json({ error: "Translation service is not configured." });
    return;
  }

  try {
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const formattingInstruction = preserveFormatting
      ? "Preserve line breaks, spacing, punctuation, and list structure where possible."
      : "Return natural prose without needing to preserve the original line breaks.";
    const response = await openai.chat.completions.create({
      model: "gpt-5-mini",
      max_completion_tokens: 2000,
      messages: [
        {
          role: "system",
          content: [
            "You are Bhasha AI, a careful multilingual translator.",
            `Translate from ${source.name} (${source.nativeName}) to ${target.name} (${target.nativeName}).`,
            "Translate only the user's text. Do not add explanations, quotation marks, or a preamble.",
            "Preserve meaning, tone, names, numbers, and intentional punctuation.",
            formattingInstruction,
          ].join(" "),
        },
        { role: "user", content: text },
      ],
    });

    const translatedText = response.choices[0]?.message?.content?.trim();
    if (!translatedText) {
      req.log.error("Translation provider returned an empty response");
      res.status(502).json({ error: "The translation service returned no text." });
      return;
    }

    res.json(
      TranslateTextResponse.parse({
        translatedText,
        sourceLanguage,
        targetLanguage,
        characterCount: translatedText.length,
        model: response.model,
      }),
    );
  } catch (error) {
    req.log.error({ err: error }, "Translation provider request failed");
    if (
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      error.status === 429
    ) {
      res.status(502).json({
        error:
          "The connected translation provider has no remaining credits. Add credits and try again.",
      });
      return;
    }
    res.status(502).json({
      error: "The translation service is unavailable right now. Please try again.",
    });
  }
});

export default router;
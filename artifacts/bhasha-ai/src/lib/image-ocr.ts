const ocrLanguages: Record<string, string> = {
  en: "eng",
  bn: "ben",
  hi: "hin",
  ar: "ara",
  ur: "urd",
  es: "spa",
  fr: "fra",
  it: "ita",
  pt: "por",
  de: "deu",
  ja: "jpn",
  ko: "kor",
  zh: "chi_sim",
};

export type OcrProgress = {
  status: string;
  progress: number;
};

export async function extractTextFromImage(
  file: File,
  languageCode: string,
  onProgress: (progress: OcrProgress) => void,
): Promise<string> {
  const language = ocrLanguages[languageCode];
  if (!language) {
    throw new Error("OCR is not available for the selected source language.");
  }

  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker(language, 1, {
    logger: (message) => {
      onProgress({
        status: message.status,
        progress: typeof message.progress === "number" ? message.progress : 0,
      });
    },
  });

  try {
    const result = await worker.recognize(file);
    return result.data.text.trim();
  } finally {
    await worker.terminate();
  }
}
import type Tesseract from "tesseract.js";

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

export function cleanOcrText(text: string): string {
  const cleanedLines = text
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line, index, lines) => line.length > 0 || (index > 0 && lines[index - 1].length > 0));

  return cleanedLines.join("\n").trim();
}

type OcrSource = File | HTMLCanvasElement;

async function prepareOcrImage(file: OcrSource): Promise<OcrSource> {
  if (typeof HTMLCanvasElement !== "undefined" && file instanceof HTMLCanvasElement) {
    return file;
  }
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const longestSide = Math.max(bitmap.width, bitmap.height);
    const scale = Math.min(1.5, 2600 / Math.max(longestSide, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      bitmap.close();
      return file;
    }

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.filter = "grayscale(1) contrast(1.12)";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas;
  } catch {
    return file;
  }
}

export async function extractTextFromImageSource(
  source: OcrSource,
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
    await worker.setParameters({
      // PSM 6 reads a regular text block in line order. Sparse-text mode 11
      // frequently shuffled packaging labels and split words into fragments.
      tessedit_pageseg_mode: "6" as Tesseract.PSM,
      preserve_interword_spaces: "1",
      user_defined_dpi: "300",
    });
    const image = await prepareOcrImage(source);
    const result = await worker.recognize(image);
    return cleanOcrText(result.data.text);
  } finally {
    await worker.terminate();
  }
}

export async function extractTextFromImage(
  file: File,
  languageCode: string,
  onProgress: (progress: OcrProgress) => void,
): Promise<string> {
  return extractTextFromImageSource(file, languageCode, onProgress);
}
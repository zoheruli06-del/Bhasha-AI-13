const safePreprocessImage = async (input: any): Promise<any> => {
  try {
    if (!input) return input;
    if (typeof HTMLCanvasElement !== "undefined" && input instanceof HTMLCanvasElement) return input;
    if (typeof HTMLImageElement !== "undefined" && input instanceof HTMLImageElement) return input;
    let src = "";
    let revoke = false;
    if (typeof input === "string") {
      src = input;
    } else if (typeof Blob !== "undefined" && input instanceof Blob) {
      src = URL.createObjectURL(input);
      revoke = true;
    } else {
      return input;
    }
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.max(1.5, 1400 / Math.max(img.width || 800, img.height || 800));
        canvas.width = (img.width || 800) * scale;
        canvas.height = (img.height || 800) * scale;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.filter = "grayscale(100%) contrast(150%) brightness(105%)";
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }
        if (revoke) URL.revokeObjectURL(src);
        resolve(canvas.toDataURL("image/png"));
      };
      img.onerror = () => { if (revoke) URL.revokeObjectURL(src); resolve(src); };
      img.src = src;
    });
  } catch (e) {
    return input;
  }
};


const preprocessImage = (file: File): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const scale = Math.max(2, 1600 / Math.max(img.width, img.height));
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.filter = "grayscale(100%) contrast(160%) brightness(105%)";
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      }
      resolve(canvas.toDataURL("image/png"));
    };
    img.src = URL.createObjectURL(file);
  });
};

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

export const maxImageBytes = 15 * 1024 * 1024;
export const ocrReviewConfidence = 55;

export type OcrResult = {
  text: string;
  confidence: number;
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

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }

  try {
    if (bitmap.width * bitmap.height > 40_000_000) {
      throw new Error("This image has too many pixels to process safely. Choose a smaller image.");
    }
    const longestSide = Math.max(bitmap.width, bitmap.height);
    const scale = Math.min(1.5, 2600 / Math.max(longestSide, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      return file;
    }

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.filter = "grayscale(1) contrast(1.12)";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    bitmap.close();
  }
}

export async function extractTextFromImageSource(
  source: OcrSource,
  languageCode: string,
  onProgress: (progress: OcrProgress) => void,
): Promise<OcrResult> {
  if ("size" in source && source.size > maxImageBytes) {
    throw new Error("This image is too large. Choose an image smaller than 15 MB.");
  }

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
    const result = await worker.recognize(await safePreprocessImage(await) preprocessImage(image));
    return {
      text: cleanOcrText(result.data.text),
      confidence: Number.isFinite(result.data.confidence)
        ? Math.max(0, Math.min(100, result.data.confidence))
        : 0,
    };
  } finally {
    await worker.terminate();
  }
}

export async function extractTextFromImage(
  file: File,
  languageCode: string,
  onProgress: (progress: OcrProgress) => void,
): Promise<OcrResult> {
  return extractTextFromImageSource(file, languageCode, onProgress);
}
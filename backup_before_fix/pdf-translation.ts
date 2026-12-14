import {
  extractTextFromImageSource,
  ocrReviewConfidence,
} from "@/lib/image-ocr";
import { extractOrderedPdfText } from "@/lib/pdf-text-layout";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

export type DocumentPage = {
  pageNumber: number;
  text: string;
  isScanned: boolean;
  extractionError?: string;
  ocrConfidence?: number;
  requiresReview?: boolean;
  reviewWarning?: string;
};

export type DocumentProgress = {
  currentPage: number;
  totalPages: number;
  status: string;
};

const maxDocumentBytes = 15 * 1024 * 1024;
const maxDocumentPages = 100;
const maxScannedPagePixels = 18_000_000;

export async function extractDocumentPages(
  file: File,
  sourceLanguage: string,
  onProgress: (progress: DocumentProgress) => void,
): Promise<DocumentPage[]> {
  if (file.size > maxDocumentBytes) {
    throw new Error("This file is too large. Choose a file smaller than 15 MB.");
  }

  if (file.type === "text/plain" || /\.(?:txt|md|csv|json)$/iu.test(file.name)) {
    const text = await file.text();
    return [{ pageNumber: 1, text: text.trim(), isScanned: false }];
  }

  if (file.type !== "application/pdf" && !/\.pdf$/iu.test(file.name)) {
    throw new Error("Choose a PDF or a plain-text document.");
  }

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = `https://cloudflare.com{pdfjsLib.version || "3.11.174"}/pdf.worker.min.js`;
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
  });
  const pages: DocumentPage[] = [];

  try {
    const document = await loadingTask.promise;
    if (document.numPages > maxDocumentPages) {
      throw new Error(`This PDF has more than ${maxDocumentPages} pages. Split it into smaller files and try again.`);
    }

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      onProgress({
        currentPage: pageNumber,
        totalPages: document.numPages,
        status: "Reading page",
      });
      try {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        const text = extractOrderedPdfText(content.items);
        const hasSubstantialText = text.replace(/\s/gu, "").length >= 3;

        if (hasSubstantialText) {
          pages.push({ pageNumber, text, isScanned: false });
          page.cleanup();
          continue;
        }

        const viewport = page.getViewport({ scale: 1.7 });
        if (viewport.width * viewport.height > maxScannedPagePixels) {
          pages.push({
            pageNumber,
            text,
            isScanned: true,
            extractionError: "This scanned page is too large to process safely. Split or resize the PDF and try again.",
          });
          page.cleanup();
          continue;
        }
        const canvas = window.document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d");
        if (!context) {
          pages.push({
            pageNumber,
            text,
            isScanned: true,
            extractionError: "This page could not be prepared for text recognition.",
          });
          page.cleanup();
          continue;
        }
        await page.render({ canvas, canvasContext: context, viewport }).promise;
        onProgress({
          currentPage: pageNumber,
          totalPages: document.numPages,
          status: "Scanning page",
        });
        try {
          const ocrResult = await extractTextFromImageSource(
            canvas,
            sourceLanguage,
            ({ progress }) => {
              onProgress({
                currentPage: pageNumber,
                totalPages: document.numPages,
                status: `Scanning page ${Math.round(progress * 100)}%`,
              });
            },
          );
          const scannedText = ocrResult.text;
          const extractedText = scannedText.trim() ? scannedText : text;
          const requiresReview =
            Boolean(scannedText.trim()) &&
            ocrResult.confidence < ocrReviewConfidence;
          pages.push({
            pageNumber,
            text: extractedText,
            isScanned: true,
            ocrConfidence: ocrResult.confidence,
            ...(requiresReview
              ? {
                  requiresReview: true,
                  reviewWarning: `OCR confidence is low (${Math.round(ocrResult.confidence)}%). Review and correct this page before translating.`,
                }
              : {}),
            ...(!extractedText.trim()
              ? { extractionError: "No readable text was detected on this page." }
              : {}),
          });
        } finally {
          canvas.width = 1;
          canvas.height = 1;
          page.cleanup();
        }
      } catch (error) {
        pages.push({
          pageNumber,
          text: "",
          isScanned: true,
          extractionError:
            error instanceof Error
              ? `${error.message} This page has not been skipped.`
              : "This page could not be read. It has not been skipped.",
        });
      }
    }
  } finally {
    await loadingTask.destroy();
  }

  return pages;
}
import { extractTextFromImageSource } from "@/lib/image-ocr";

export type DocumentPage = {
  pageNumber: number;
  text: string;
  isScanned: boolean;
};

export type DocumentProgress = {
  currentPage: number;
  totalPages: number;
  status: string;
};

const maxDocumentBytes = 15 * 1024 * 1024;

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

  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  const document = await pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
  }).promise;
  const pages: DocumentPage[] = [];

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    onProgress({
      currentPage: pageNumber,
      totalPages: document.numPages,
      status: "Reading page",
    });
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .replace(/\s+/gu, " ")
      .trim();

    if (text.length >= 3) {
      pages.push({ pageNumber, text, isScanned: false });
      continue;
    }

    const viewport = page.getViewport({ scale: 1.7 });
    const canvas = window.document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext("2d");
    if (!context) {
      pages.push({ pageNumber, text: "", isScanned: true });
      continue;
    }
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    onProgress({
      currentPage: pageNumber,
      totalPages: document.numPages,
      status: "Scanning page",
    });
    const scannedText = await extractTextFromImageSource(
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
    pages.push({ pageNumber, text: scannedText, isScanned: true });
    canvas.width = 1;
    canvas.height = 1;
  }

  return pages;
}
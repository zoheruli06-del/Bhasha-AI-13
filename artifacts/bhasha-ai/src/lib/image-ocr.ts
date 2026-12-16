import { createWorker } from "tesseract.js";

export interface OcrResult {
  text: string;
  confidence: number;
}

const preprocessImage = (input: any): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const origW = img.naturalWidth || img.width || 1600;
      const origH = img.naturalHeight || img.height || 1600;
      const maxDim = 2000;
      let w = origW;
      let h = origH;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, w, h);
        ctx.filter = "grayscale(100%) contrast(1.35) brightness(1.05)";
        ctx.drawImage(img, 0, 0, w, h);
      }
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = (e) => reject(e);
    if (typeof input === "string") {
      img.src = input;
    } else if (typeof Blob !== "undefined" && input instanceof Blob) {
      img.src = URL.createObjectURL(input);
    } else {
      reject(new Error("Invalid image input"));
    }
  });
};

function mapTesseractLang(lang?: string): string {
  const l = (lang || "").toLowerCase().trim();
  if (!l || l === "auto") return "eng";
  if (l.startsWith("bn") || l.includes("bengali") || l.includes("bangla")) return "ben";
  if (l.startsWith("en") || l.includes("english")) return "eng";
  if (l.startsWith("hi") || l.includes("hindi")) return "hin";
  if (l.startsWith("ar") || l.includes("arabic")) return "ara";
  if (l.startsWith("ur") || l.includes("urdu")) return "urd";
  if (l.startsWith("es") || l.includes("spanish")) return "spa";
  if (l.startsWith("fr") || l.includes("french")) return "fra";
  if (l.startsWith("de") || l.includes("german")) return "deu";
  if (l.startsWith("it") || l.includes("italian")) return "ita";
  if (l.startsWith("pt") || l.includes("portuguese")) return "por";
  if (l.startsWith("ru") || l.includes("russian")) return "rus";
  if (l.startsWith("zh") || l.includes("chinese")) return "chi_sim";
  if (l.startsWith("ja") || l.includes("japanese")) return "jpn";
  if (l.startsWith("ko") || l.includes("korean")) return "kor";
  if (l.startsWith("tr") || l.includes("turkish")) return "tur";
  if (l.startsWith("ms") || l.includes("malay")) return "msa";
  if (l.startsWith("id") || l.includes("indonesian")) return "ind";
  if (l.startsWith("ta") || l.includes("tamil")) return "tam";
  if (l.startsWith("te") || l.includes("telugu")) return "tel";
  if (l.startsWith("mr") || l.includes("marathi")) return "mar";
  if (l.startsWith("gu") || l.includes("gujarati")) return "guj";
  if (l.startsWith("pa") || l.includes("punjabi")) return "pan";
  if (l.startsWith("th") || l.includes("thai")) return "tha";
  if (l.startsWith("vi") || l.includes("vietnamese")) return "vie";
  return "eng";
}

export async function extractTextFromImage(
  image: any,
  sourceLanguage?: string,
  onProgress?: (info: { progress: number }) => void
): Promise<OcrResult> {
  let worker: any = null;
  try {
    if (onProgress) onProgress({ progress: 0.1 });
    const processedImg = await preprocessImage(image);
    if (onProgress) onProgress({ progress: 0.25 });

    const langCode = mapTesseractLang(sourceLanguage);
    worker = await createWorker(langCode, 1, {
      logger: (m: any) => {
        if (m.status === "recognizing text" && typeof m.progress === "number" && onProgress) {
          onProgress({ progress: 0.3 + m.progress * 0.65 });
        }
      },
    });

    const ret = await worker.recognize(processedImg);
    await worker.terminate();
    worker = null;

    if (onProgress) onProgress({ progress: 1 });

    const parsed = (ret?.data?.text || "").trim();
    const confidence = typeof ret?.data?.confidence === "number" ? ret.data.confidence : 90;

    if (parsed) {
      return { text: parsed, confidence };
    }
  } catch (err) {
    console.error("Tesseract OCR error:", err);
    if (worker) {
      try {
        await worker.terminate();
      } catch {}
    }
  }
  return {
    text: "ছবিটি পরিষ্কারভাবে পড়া যায়নি। অনুগ্রহ করে পর্যাপ্ত আলোতে লেখাটি সোজা করে ছবি তুলুন।",
    confidence: 0,
  };
}

export default extractTextFromImage;
export const extractTextFromImageSource = extractTextFromImage;
export const ocrReviewConfidence = (confidence: number) => confidence >= 65;
export const maxImageBytes = 100 * 1024 * 1024;

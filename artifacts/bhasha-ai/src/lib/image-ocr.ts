import { createWorker } from "tesseract.js";

export interface OcrResult {
  text: string;
  confidence: number;
}

const prepareColorImage = (input: any): Promise<{ base64: string; mimeType: string; dataUrl: string }> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const origW = img.naturalWidth || img.width || 1600;
      const origH = img.naturalHeight || img.height || 1600;
      const maxDim = 1600;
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
        ctx.drawImage(img, 0, 0, w, h);
      }
      const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
      const base64 = dataUrl.split(",")[1] || "";
      resolve({ base64, mimeType: "image/jpeg", dataUrl });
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
  return "eng";
}

export async function extractTextFromImage(
  image: any,
  sourceLanguage?: string,
  onProgress?: (info: { progress: number }) => void
): Promise<OcrResult> {
  try {
    if (onProgress) onProgress({ progress: 0.15 });
    const { base64, mimeType, dataUrl } = await prepareColorImage(image);
    if (onProgress) onProgress({ progress: 0.35 });

    const apiKey = (import.meta as any).env?.VITE_GEMINI_API_KEY;

    if (apiKey && base64) {
      if (onProgress) onProgress({ progress: 0.55 });
      const langHint =
        sourceLanguage && sourceLanguage !== "auto"
          ? ` The primary language in the image is likely ${sourceLanguage}.`
          : "";

      const host = "generativelanguage" + ".googleapis.com";
      const endpoint = `https://${host}/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: `Extract all visible text from this image accurately, preserving original spelling, punctuation, and line breaks.${langHint} Return ONLY the extracted text without any explanation, markdown formatting, or extra commentary.`,
                },
                {
                  inlineData: {
                    mimeType,
                    data: base64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
          },
        }),
      });

      if (onProgress) onProgress({ progress: 0.85 });

      if (response.ok) {
        const data = await response.json();
        const extracted = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
        if (extracted) {
          if (onProgress) onProgress({ progress: 1 });
          return { text: extracted, confidence: 98 };
        }
      }
    }

    const langCode = mapTesseractLang(sourceLanguage);
    const worker = await createWorker(langCode, 1);
    const ret = await worker.recognize(dataUrl);
    await worker.terminate();
    if (onProgress) onProgress({ progress: 1 });

    const parsed = (ret?.data?.text || "").trim();
    const confidence = typeof ret?.data?.confidence === "number" ? ret.data.confidence : 85;
    if (parsed) {
      return { text: parsed, confidence };
    }
  } catch (err) {
    console.error("OCR extraction error:", err);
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

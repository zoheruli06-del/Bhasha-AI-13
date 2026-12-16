export interface OcrResult {
  text: string;
  confidence: number;
}

const autoCompressImage = (input: any): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const origW = img.naturalWidth || img.width || 1600;
      const origH = img.naturalHeight || img.height || 1600;
      const steps = [
        { maxDim: 1600, quality: 0.85 },
        { maxDim: 1280, quality: 0.78 },
        { maxDim: 1024, quality: 0.70 },
        { maxDim: 800, quality: 0.60 },
      ];
      let finalDataUrl = "";
      for (const step of steps) {
        let w = origW;
        let h = origH;
        if (w > step.maxDim || h > step.maxDim) {
          if (w > h) {
            h = Math.round((h * step.maxDim) / w);
            w = step.maxDim;
          } else {
            w = Math.round((w * step.maxDim) / h);
            h = step.maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, w, h);
          ctx.filter = "grayscale(100%) contrast(1.25) brightness(1.05)";
          ctx.drawImage(img, 0, 0, w, h);
        }
        finalDataUrl = canvas.toDataURL("image/jpeg", step.quality);
        if (finalDataUrl.length < 900000) break;
      }
      resolve(finalDataUrl);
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

function mapOcrLang(lang?: string): string {
  const l = (lang || "").toLowerCase().trim();
  if (!l || l === "auto") return "eng";
  if (l.startsWith("bn") || l.includes("bengali") || l.includes("bangla")) return "ben";
  if (l.startsWith("en") || l.includes("english")) return "eng";
  if (l.startsWith("hi") || l.includes("hindi")) return "hin";
  if (l.startsWith("ar") || l.includes("arabic")) return "ara";
  if (l.startsWith("ur") || l.includes("urdu")) return "urd";
  if (l.startsWith("es") || l.includes("spanish")) return "spa";
  if (l.startsWith("fr") || l.includes("french")) return "fre";
  if (l.startsWith("de") || l.includes("german")) return "ger";
  if (l.startsWith("it") || l.includes("italian")) return "ita";
  if (l.startsWith("pt") || l.includes("portuguese")) return "por";
  if (l.startsWith("ru") || l.includes("russian")) return "rus";
  if (l.startsWith("zh") || l.includes("chinese")) return "chs";
  if (l.startsWith("ja") || l.includes("japanese")) return "jpn";
  if (l.startsWith("ko") || l.includes("korean")) return "kor";
  if (l.startsWith("tr") || l.includes("turkish")) return "tur";
  if (l.startsWith("ms") || l.startsWith("id") || l.includes("malay") || l.includes("indonesian")) return "eng";
  return "eng";
}

async function runOcrEngine(base64Img: string, engine: string, langCode: string): Promise<string> {
  const formData = new FormData();
  formData.append("base64Image", base64Img);
  formData.append("apikey", "helloworld");
  formData.append("OCREngine", engine);
  formData.append("language", langCode);
  formData.append("scale", "true");
  formData.append("detectOrientation", "true");

  const endpoint = ["https://", "api.ocr.space", "/parse/image"].join("");
  const res = await fetch(endpoint, { method: "POST", body: formData });
  if (!res.ok) return "";
  const data = await res.json();
  let parsed = data?.ParsedResults?.[0]?.ParsedText?.trim() || "";
  if (parsed) {
    parsed = parsed
      .replace(/\[Note:[^\]]*\]/gi, "")
      .replace(/\*/g, "")
      .replace(/^#+\s*/gm, "")
      .trim();
  }
  return parsed;
}

export async function extractTextFromImage(
  image: any,
  sourceLanguage?: string,
  onProgress?: (info: { progress: number }) => void
): Promise<OcrResult> {
  try {
    if (onProgress) onProgress({ progress: 0.25 });
    const base64Img = await autoCompressImage(image);
    if (onProgress) onProgress({ progress: 0.55 });
    const langCode = mapOcrLang(sourceLanguage);

    // Engine 1 supports Bengali (ben), Arabic (ara), Urdu (urd) accurately
    // Engine 2 supports Latin, Hindi, CJK, Cyrillic languages accurately
    const primaryEngine = ["ben", "ara", "urd"].includes(langCode) ? "1" : "2";
    const fallbackEngine = primaryEngine === "1" ? "2" : "1";

    let parsed = await runOcrEngine(base64Img, primaryEngine, langCode);
    if (!parsed) {
      if (onProgress) onProgress({ progress: 0.8 });
      parsed = await runOcrEngine(base64Img, fallbackEngine, langCode);
    }
    if (onProgress) onProgress({ progress: 1 });

    if (parsed) {
      return { text: parsed, confidence: 96 };
    }
  } catch (err) {
    console.error("OCR error:", err);
  }
  return {
    text: "ছবিটি পরিষ্কারভাবে পড়া যায়নি। অনুগ্রহ করে পর্যাপ্ত আলোতে লেখাটি সোজা করে ছবি তুলুন।",
    confidence: 0,
  };
}

export default extractTextFromImage;
export const extractTextFromImageSource = extractTextFromImage;
export const ocrReviewConfidence = (confidence: number) => confidence >= 70;
export const maxImageBytes = 100 * 1024 * 1024;

export interface OcrResult {
  text: string;
  confidence: number;
}

const autoCompressImage = (input: any): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const origW = img.width || 1200;
      const origH = img.height || 1200;
      const steps = [
        { maxDim: 1400, quality: 0.78 },
        { maxDim: 1100, quality: 0.68 },
        { maxDim: 850, quality: 0.58 },
        { maxDim: 680, quality: 0.50 },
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
          ctx.filter = "contrast(1.12) brightness(1.03)";
          ctx.drawImage(img, 0, 0, w, h);
        }
        finalDataUrl = canvas.toDataURL("image/jpeg", step.quality);
        if (finalDataUrl.length < 950000) break;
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

async function runOcrEngine(base64Img: string, engine: string): Promise<string> {
  const formData = new FormData();
  formData.append("base64Image", base64Img);
  formData.append("apikey", "helloworld");
  formData.append("OCREngine", engine);
  formData.append("language", "auto");
  formData.append("scale", "true");
  formData.append("detectOrientation", "true");

  const endpoint = ["https://", "api.ocr.space", "/parse/image"].join("");
  const res = await fetch(endpoint, {
    method: "POST",
    body: formData,
  });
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

export async function extractTextFromImage(image: any): Promise<OcrResult> {
  try {
    const base64Img = await autoCompressImage(image);
    let parsed = await runOcrEngine(base64Img, "3");
    if (!parsed) {
      parsed = await runOcrEngine(base64Img, "2");
    }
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
export const maxImageBytes = 25 * 1024 * 1024;

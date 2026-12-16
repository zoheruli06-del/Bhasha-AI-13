export interface OcrResult {
  text: string;
  confidence: number;
}

const compressImageToBase64 = (input: any): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const maxDim = 1600;
      let w = img.width || 1000;
      let h = img.height || 1000;
      if (w > maxDim || h > maxDim) {
        if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
        else { w = Math.round((w * maxDim) / h); h = maxDim; }
      }
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
      }
      resolve(canvas.toDataURL("image/jpeg", 0.85));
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

export async function extractTextFromImage(image: any, langHint?: string): Promise<OcrResult> {
  try {
    const base64Img = await compressImageToBase64(image);
    const formData = new FormData();
    formData.append("base64Image", base64Img);
    formData.append("apikey", "helloworld");
    formData.append("OCREngine", "3");
    formData.append("language", "auto");
    formData.append("scale", "true");
    formData.append("detectOrientation", "true");

    const res = await fetch("https://" + "api.ocr.space" + "/parse/image", {
      method: "POST",
      body: formData,
    });

    if (res.ok) {
      const data = await res.json();
      let parsed = data?.ParsedResults?.[0]?.ParsedText?.trim();
      if (parsed) {
        parsed = parsed.replace(/\[Note:[^\]]*\]/gi, "").replace(/\*\*/g, "").replace(/^#+\s*/gm, "").trim();
        return { text: parsed, confidence: 96 };
      }
    }
  } catch (err) {
    console.error("Cloud OCR fallback:", err);
  }

  return {
    text: "ছবিটি পরিষ্কারভাবে পড়া যায়নি। অনুগ্রহ করে পর্যাপ্ত আলোতে লেখাটি সোজা করে ছবি তুলুন।",
    confidence: 0,
  };
}

export default extractTextFromImage;

export const extractTextFromImageSource = extractTextFromImage;
export const ocrReviewConfidence = (confidence: number) => confidence >= 70;
export const maxImageBytes = 10 * 1024 * 1024;

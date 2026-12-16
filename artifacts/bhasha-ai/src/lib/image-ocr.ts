export interface OcrResult {
  text: string;
  confidence: number;
}

const prepareColorImage = (input: any): Promise<{ base64: string; mimeType: string }> => {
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
      resolve({ base64, mimeType: "image/jpeg" });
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

export async function extractTextFromImage(
  image: any,
  sourceLanguage?: string,
  onProgress?: (info: { progress: number }) => void
): Promise<OcrResult> {
  try {
    if (onProgress) onProgress({ progress: 0.2 });
    const { base64, mimeType } = await prepareColorImage(image);
    if (onProgress) onProgress({ progress: 0.45 });

    const apiKey = ((import.meta as any).env?.VITE_GEMINI_API_KEY || "").trim();

    if (!apiKey) {
      return {
        text: "API Key পাওয়া যায়নি (VITE_GEMINI_API_KEY খালি আছে)।",
        confidence: 0,
      };
    }

    const langHint =
      sourceLanguage && sourceLanguage !== "auto"
        ? ` The primary language in the image is likely ${sourceLanguage}.`
        : "";

    const host = "generativelanguage" + ".googleapis.com";
    const endpoint = `https://${host}/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`;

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

    if (!response.ok) {
      const errBody = await response.text();
      return {
        text: `Gemini API ত্রুটি (${response.status}): ${errBody.slice(0, 180)}`,
        confidence: 0,
      };
    }

    const data = await response.json();
    const extracted = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
    if (onProgress) onProgress({ progress: 1 });

    if (extracted) {
      return { text: extracted, confidence: 99 };
    }
  } catch (err: any) {
    return {
      text: `সংযোগ ত্রুটি: ${err?.message || "Unknown error"}`,
      confidence: 0,
    };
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

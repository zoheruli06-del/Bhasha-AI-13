
const translateBackendSafe = async (urlOrQ: any, _sl?: any, _tl?: any): Promise<string | null> => {
  try {
    let q = String(urlOrQ || "");
    let sl = "auto";
    let tl = "bn";
    if (q.includes("mymemory.translated.net")) {
      const u = new URL(q);
      q = u.searchParams.get("q") || "";
      const lp = u.searchParams.get("langpair") || "";
      if (lp.includes("|")) {
        const parts = lp.split("|");
        sl = parts[0] || "auto";
        tl = parts[1] || "bn";
      }
    }
    if (!q.trim()) return null;
    const gUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(q)}`;
    const r = await fetch(gUrl);
    if (!r.ok) return null;
    const d = await r.json();
    return Array.isArray(d) && Array.isArray(d[0]) ? d[0].map((x: any) => x[0]).join("") : null;
  } catch { return null; }
};

export type CustomFetchOptions = RequestInit & { data?: unknown; };

async function freeTranslate(text: string, sourceLang: string, targetLang: string): Promise<string> {
  if (!text || !text.trim()) return "";
  const src = (!sourceLang || sourceLang === "auto") ? "en" : sourceLang.split("-")[0];
  const tgt = (targetLang || "bn").split("-")[0];
  if (src === tgt) return text;
  try {
    const res = (await translateBackendSafe((typeof text !== "undefined" ? text : (typeof q !== "undefined" ? q : "")), (typeof sourceLang !== "undefined" ? sourceLang : "auto"), (typeof targetLang !== "undefined" ? targetLang : (typeof target !== "undefined" ? target : "bn")))) ? { ok: true, json: async () => ({ responseData: { translatedText: await translateBackendSafe((typeof text !== "undefined" ? text : (typeof q !== "undefined" ? q : "")), (typeof sourceLang !== "undefined" ? sourceLang : "auto"), (typeof targetLang !== "undefined" ? targetLang : (typeof target !== "undefined" ? target : "bn"))) } }) } as any : await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=${src}|${tgt}`);
    const data = await res.json();
    if (data?.responseData?.translatedText) return data.responseData.translatedText;
  } catch (e) {}
  return text;
}

export async function customFetch<T>(url: string, options: CustomFetchOptions = {}): Promise<T> {
  if (url.includes("/translate")) {
    let bodyObj: any = {};
    try { bodyObj = typeof options.body === "string" ? JSON.parse(options.body) : (options.data || {}); } catch {}
    const text = bodyObj.text || bodyObj.q || "";
    const src = bodyObj.sourceLanguage || bodyObj.source || "auto";
    const tgt = bodyObj.targetLanguage || bodyObj.target || "bn";
    const translatedText = await freeTranslate(text, src, tgt);
    return { translatedText, translation: translatedText, detectedSourceLanguage: src === "auto" ? "en" : src, provider: "static-free" } as unknown as T;
  }
  if (url.includes("/languages")) {
    return { languages: [
  { code: "bn", name: "Bengali", nativeName: "বাংলা", direction: "ltr" },
  { code: "en", name: "English", nativeName: "English", direction: "ltr" },
  { code: "hi", name: "Hindi", nativeName: "हिन्दी", direction: "ltr" },
  { code: "ar", name: "Arabic", nativeName: "العربية", direction: "rtl" },
  { code: "es", name: "Spanish", nativeName: "Español", direction: "ltr" },
  { code: "fr", name: "French", nativeName: "Français", direction: "ltr" },
  { code: "de", name: "German", nativeName: "Deutsch", direction: "ltr" },
  { code: "ja", name: "Japanese", nativeName: "日本語", direction: "ltr" },
  { code: "ko", name: "Korean", nativeName: "한국어", direction: "ltr" },
  { code: "zh", name: "Chinese", nativeName: "中文", direction: "ltr" },
  { code: "ru", name: "Russian", nativeName: "Русский", direction: "ltr" },
  { code: "pt", name: "Portuguese", nativeName: "Português", direction: "ltr" },
  { code: "ur", name: "Urdu", nativeName: "اردو", direction: "rtl" }
] } as unknown as T;
  }
  const response = await fetch(url, options);
  return response.json();
}
export default customFetch;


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

// Static Fetch Interceptor for Render
const origFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (url.includes("/api/translate")) {
    let bodyObj: any = {};
    try { bodyObj = typeof init?.body === "string" ? JSON.parse(init.body) : {}; } catch {}
    const text = bodyObj.text || bodyObj.q || "";
    const rawSrc = bodyObj.sourceLanguage || bodyObj.source || "auto";
    const src = (!rawSrc || rawSrc === "auto") ? "en" : rawSrc.split("-")[0];
    const tgt = (bodyObj.targetLanguage || bodyObj.target || "bn").split("-")[0];
    let translatedText = text;
    if (text.trim() && src !== tgt) {
      try {
        const r = await origFetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=${src}|${tgt}`);
        const d = await r.json();
        if (d?.responseData?.translatedText) translatedText = d.responseData.translatedText;
      } catch {}
    }
    return new Response(JSON.stringify({
      translatedText,
      translation: translatedText,
      detectedSourceLanguage: src,
      provider: "static-free"
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  if (url.includes("/api/languages")) {
    return new Response(JSON.stringify({
      languages: [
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
]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  return origFetch(input, init);
};

import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';

import './index.css';

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);

import { useState } from "react";
import { Check, Download, FileText, LoaderCircle, RotateCcw } from "lucide-react";
import type { TranslationLanguage } from "@workspace/api-client-react";
import { translateText } from "@workspace/api-client-react";
import { extractDocumentPages, type DocumentPage } from "@/lib/pdf-translation";
import { detectLanguage } from "@/lib/language-detection";

type DocumentTranslatorProps = {
  languages: TranslationLanguage[];
};

type ReviewPage = DocumentPage & {
  translatedText: string;
  status: "ready" | "translated" | "empty" | "error";
};

const maxDocumentBytes = 15 * 1024 * 1024;

function languageLabel(languages: TranslationLanguage[], code: string) {
  const language = languages.find((item) => item.code === code);
  return language ? `${language.name} · ${language.nativeName}` : code;
}

export function DocumentTranslator({ languages }: DocumentTranslatorProps) {
  const [sourceLanguage, setSourceLanguage] = useState("en");
  const [targetLanguage, setTargetLanguage] = useState("bn");
  const [fileName, setFileName] = useState("");
  const [pages, setPages] = useState<ReviewPage[]>([]);
  const [processing, setProcessing] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [progress, setProgress] = useState({ currentPage: 0, totalPages: 0, status: "" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    setNotice("");
    setPages([]);
    setFileName(file.name);
    if (file.size > maxDocumentBytes) {
      setError("This file is too large. Choose a file smaller than 15 MB.");
      return;
    }
    setProcessing(true);
    try {
      const extracted = await extractDocumentPages(file, sourceLanguage, setProgress);
      setPages(
        extracted.map((page) => ({
          ...page,
          translatedText: "",
          status: page.text ? "ready" : "empty",
        })),
      );
      if (extracted.length === 0) {
        setError("No pages were found in this document.");
      } else if (extracted.some((page) => !page.text)) {
        setNotice("Some pages contain no readable text. They are listed below and were not silently skipped.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "This document could not be read. Try another file.");
    } finally {
      setProcessing(false);
    }
  };

  const updatePageText = (pageNumber: number, text: string) => {
    setPages((current) =>
      current.map((page) =>
        page.pageNumber === pageNumber
          ? { ...page, text, translatedText: "", status: text.trim() ? "ready" : "empty" }
          : page,
      ),
    );
  };

  const translatePages = async () => {
    if (!pages.length || sourceLanguage === targetLanguage) {
      setError("Choose two different languages and load a document first.");
      return;
    }
    setError("");
    setNotice("");
    setTranslating(true);
    let translatedCount = 0;
    try {
      for (let index = 0; index < pages.length; index += 1) {
        const page = pages[index];
        setProgress({ currentPage: index + 1, totalPages: pages.length, status: "Translating page" });
        if (!page.text.trim()) {
          setPages((current) => current.map((item) => item.pageNumber === page.pageNumber ? { ...item, status: "empty" } : item));
          continue;
        }
        try {
          const result = await translateText({
            sourceLanguage,
            targetLanguage,
            text: page.text.trim(),
            preserveFormatting: true,
          });
          translatedCount += 1;
          setPages((current) =>
            current.map((item) =>
              item.pageNumber === page.pageNumber
                ? { ...item, translatedText: result.translatedText, status: "translated" }
                : item,
            ),
          );
        } catch {
          setPages((current) => current.map((item) => item.pageNumber === page.pageNumber ? { ...item, status: "error" } : item));
        }
      }
      const failedCount = pages.filter((page) => page.text.trim()).length - translatedCount;
      setNotice(
        failedCount
          ? `${translatedCount} page${translatedCount === 1 ? "" : "s"} translated. ${failedCount} page${failedCount === 1 ? "" : "s"} failed and remain available for retry.`
          : "Every readable page was translated. Empty pages remain marked for review.",
      );
    } finally {
      setTranslating(false);
    }
  };

  const reset = () => {
    setFileName("");
    setPages([]);
    setError("");
    setNotice("");
    setProgress({ currentPage: 0, totalPages: 0, status: "" });
  };

  const downloadTranslation = () => {
    const output = pages
      .map((page) => `--- Page ${page.pageNumber} ---\n${page.translatedText || "[No translated text available]"}`)
      .join("\n\n");
    if (!output.trim()) return;
    const url = URL.createObjectURL(new Blob([output], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${fileName.replace(/\.[^.]+$/u, "") || "bhasha-translation"}-translated.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const detected = pages[0]?.text ? detectLanguage(pages[0].text) : null;

  return (
    <section className="bhasha-rise mt-8 rounded-[26px] border border-card-border bg-card p-5 shadow-[0_18px_50px_hsl(185_32%_17%_/_0.06)] sm:p-7" aria-label="PDF and document translation">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.15em] text-muted-foreground">PDF / document translation</p>
          <h2 className="bhasha-display mt-1 text-2xl font-bold">Review every page before it travels</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Text PDFs are read directly. Scanned pages are OCR’d in your browser, then every page stays editable before translation.</p>
        </div>
        {pages.length > 0 && <button type="button" onClick={reset} className="bhasha-focus inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-bold"><RotateCcw className="size-3.5" /> New document</button>}
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <label className="text-xs font-bold text-muted-foreground">
          Source language
          <select value={sourceLanguage} onChange={(event) => setSourceLanguage(event.target.value)} className="bhasha-focus mt-1 h-10 w-full rounded-lg border border-border bg-background px-2 text-sm font-semibold">
            {languages.map((language) => <option key={language.code} value={language.code}>{languageLabel(languages, language.code)}</option>)}
          </select>
        </label>
        <label className="text-xs font-bold text-muted-foreground">
          Translate to
          <select value={targetLanguage} onChange={(event) => setTargetLanguage(event.target.value)} className="bhasha-focus mt-1 h-10 w-full rounded-lg border border-border bg-background px-2 text-sm font-semibold">
            {languages.map((language) => <option key={language.code} value={language.code}>{languageLabel(languages, language.code)}</option>)}
          </select>
        </label>
        <label className="bhasha-focus flex min-h-10 cursor-pointer items-center justify-center gap-2 self-end rounded-lg border border-[#df7c62]/30 bg-[#df7c62]/[.07] px-3 py-2 text-xs font-bold text-[#a9513e]">
          <FileText className="size-3.5" /> Choose PDF / document
          <input type="file" accept=".pdf,.txt,.md,.csv,.json,application/pdf,text/plain" className="sr-only" onChange={(event) => { void handleFile(event.target.files?.[0]); event.target.value = ""; }} />
        </label>
      </div>
      {processing && <p className="mt-4 flex items-center gap-2 text-xs font-semibold text-primary"><LoaderCircle className="size-4 animate-spin" /> {progress.status || "Processing"} {progress.totalPages ? `· page ${progress.currentPage} of ${progress.totalPages}` : ""}</p>}
      {fileName && !processing && <p className="mt-4 text-xs font-semibold text-foreground/75">{fileName} · {pages.length} page{pages.length === 1 ? "" : "s"} found{detected ? ` · detected ${detected.label}` : ""}</p>}
      {notice && <p className="mt-3 text-xs font-semibold text-primary">{notice}</p>}
      {error && <p className="mt-3 text-xs font-semibold text-destructive">{error}</p>}
      {pages.length > 0 && (
        <>
          <div className="mt-5 space-y-4">
            {pages.map((page) => (
              <div key={page.pageNumber} className="rounded-2xl border border-border/80 bg-background/45 p-4" data-testid={`document-page-${page.pageNumber}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">Page {page.pageNumber} {page.isScanned ? "· scanned OCR" : "· text"}</p>
                  <span className={`text-xs font-semibold ${page.status === "error" ? "text-destructive" : page.status === "translated" ? "text-primary" : "text-muted-foreground"}`}>
                    {page.status === "translated" ? <span className="inline-flex items-center gap-1"><Check className="size-3.5" /> translated</span> : page.status === "empty" ? "No readable text" : page.status === "error" ? "Translation failed" : "Ready to review"}
                  </span>
                </div>
                <textarea value={page.text} onChange={(event) => updatePageText(page.pageNumber, event.target.value)} className="bhasha-focus mt-3 min-h-20 w-full resize-y rounded-xl border border-border bg-card p-3 text-sm leading-6" aria-label={`Editable text for page ${page.pageNumber}`} placeholder="No text was detected on this page." />
                {page.translatedText && <div className="mt-3 rounded-xl border border-primary/25 bg-primary/[.035] p-3 text-sm leading-6 whitespace-pre-wrap">{page.translatedText}</div>}
              </div>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" onClick={() => void translatePages()} disabled={translating || processing} className="bhasha-focus inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-55">
              {translating ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />} {translating ? "Translating pages" : "Translate reviewed pages"}
            </button>
            <button type="button" onClick={downloadTranslation} disabled={!pages.some((page) => page.translatedText)} className="bhasha-focus inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 py-2 text-xs font-bold disabled:opacity-50"><Download className="size-4" /> Download text output</button>
          </div>
        </>
      )}
    </section>
  );
}
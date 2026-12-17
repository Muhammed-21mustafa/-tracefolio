import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { getDocument, InvalidPDFException, PasswordException, type PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { MAX_PDF_BYTES } from "../files/read-pdf.js";
import { type NormalizedText, normalizeText } from "./normalize-text.js";

export interface PdfPageText extends NormalizedText {
  page: number;
  status: "text" | "no_extractable_text";
  displayText: string;
}

type PageResult = PdfPageText | {
  page: number;
  status: "failed";
  reason: "page_text_limit" | "page_extraction_failed";
};

type FailureReason = "empty_pdf" | "byte_limit" | "page_count_limit" | "document_text_limit"
  | "timeout" | "encrypted_pdf" | "invalid_pdf" | "document_extraction_failed" | "cleanup_failed";

export type PdfExtractionResult =
  | { status: "complete"; pageCount: number; pages: PdfPageText[] }
  | { status: "partial"; pageCount: number; pages: PageResult[] }
  | { status: "failed"; reason: FailureReason; pages: [] };

interface PdfLimits {
  maxBytes: number;
  maxPages: number;
  maxPageTextUnits: number;
  maxDocumentTextUnits: number;
  timeoutMs: number;
}

export const PDF_LIMITS: Readonly<PdfLimits> = Object.freeze({
  maxBytes: MAX_PDF_BYTES,
  maxPages: 500,
  maxPageTextUnits: 250_000,
  maxDocumentTextUnits: 4_000_000,
  timeoutMs: 30_000,
});

class DocumentFailure extends Error {
  constructor(readonly reason: FailureReason) {
    super(reason);
  }
}

class PageTextLimit extends Error {}

function failed(reason: FailureReason): PdfExtractionResult {
  return { status: "failed", reason, pages: [] };
}

function createDeadline(timeoutMs: number) {
  const expires = performance.now() + timeoutMs;
  const controller = new AbortController();
  const signal = controller.signal;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  function check() {
    if (signal.aborted || performance.now() >= expires) throw new DocumentFailure("timeout");
  }

  async function wait<T>(operation: Promise<T>): Promise<T> {
    let onAbort: () => void = () => {};
    const timeout = new Promise<never>((_, reject) => {
      onAbort = () => reject(new DocumentFailure("timeout"));
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      return await Promise.race([operation, timeout]);
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  }

  return { check, wait, close: () => clearTimeout(timer) };
}

async function readPage(
  page: PDFPageProxy,
  limits: PdfLimits,
  deadline: ReturnType<typeof createDeadline>,
  chargeText: (units: number) => void,
): Promise<string> {
  const reader = page.streamTextContent({ disableNormalization: true }).getReader();
  let text = "";
  let exceeded = false;
  try {
    for (;;) {
      deadline.check();
      const chunk = await deadline.wait(reader.read());
      deadline.check();
      if (chunk.done) {
        if (exceeded) throw new PageTextLimit();
        return text;
      }
      for (const item of chunk.value.items) {
        if (!("str" in item)) continue;
        const units = item.str.length + (item.hasEOL ? 1 : 0);
        chargeText(units);
        // Drain over-limit pages without retaining text. PDF.js can race with cancel()
        // if a CLOSE message is already queued.
        if (text.length + units > limits.maxPageTextUnits) exceeded = true;
        if (exceeded) continue;
        text += item.str;
        if (item.hasEOL) text += "\n";
      }
    }
  } finally {
    reader.releaseLock();
  }
}

const require = createRequire(import.meta.url);
const assets = dirname(require.resolve("pdfjs-dist/package.json"));

// PDF.js may take ownership of the bytes. Pass a fresh buffer from the reader.
export async function extractPdfText(bytes: Uint8Array, overrides: Partial<PdfLimits> = {}): Promise<PdfExtractionResult> {
  const limits = { ...PDF_LIMITS, ...overrides };
  for (const key of Object.keys(PDF_LIMITS) as (keyof PdfLimits)[]) {
    if (!Number.isSafeInteger(limits[key]) || limits[key] < 1 || limits[key] > PDF_LIMITS[key]) {
      throw new RangeError(`Invalid PDF limit: ${key}`);
    }
  }
  if (bytes.byteLength === 0) return failed("empty_pdf");
  if (bytes.byteLength > limits.maxBytes) return failed("byte_limit");

  const deadline = createDeadline(limits.timeoutMs);
  let task: ReturnType<typeof getDocument> | undefined;
  let result: PdfExtractionResult;
  try {
    task = getDocument({
      data: bytes,
      stopAtErrors: true,
      // PDF.js warnings can contain untrusted document strings. Report structured outcomes only.
      verbosity: 0,
      useSystemFonts: false,
      useWorkerFetch: false,
      cMapUrl: `${join(assets, "cmaps")}/`,
      standardFontDataUrl: `${join(assets, "standard_fonts")}/`,
      wasmUrl: `${join(assets, "wasm")}/`,
      iccUrl: `${join(assets, "iccs")}/`,
    });
    const document = await deadline.wait(task.promise);
    deadline.check();
    if (document.numPages === 0) throw new DocumentFailure("empty_pdf");
    if (document.numPages > limits.maxPages) throw new DocumentFailure("page_count_limit");
    const pages: PageResult[] = [];
    let rawUnits = 0;
    let searchUnits = 0;
    function chargeText(units: number) {
      rawUnits += units;
      if (rawUnits > limits.maxDocumentTextUnits) throw new DocumentFailure("document_text_limit");
    }

    for (let page = 1; page <= document.numPages; page++) {
      let pdfPage: PDFPageProxy | undefined;
      let cleanupSucceeded = true;
      try {
        deadline.check();
        pdfPage = await deadline.wait(document.getPage(page));
        const displayText = await readPage(pdfPage, limits, deadline, chargeText);
        const normalized = normalizeText(displayText);
        deadline.check();
        searchUnits += normalized.searchText.length;
        if (searchUnits > limits.maxDocumentTextUnits) throw new DocumentFailure("document_text_limit");
        if (normalized.searchText.length > limits.maxPageTextUnits) throw new PageTextLimit();
        pages.push({
          page,
          status: normalized.searchText ? "text" : "no_extractable_text",
          displayText,
          ...normalized,
        });
      } catch (error) {
        if (error instanceof DocumentFailure) throw error;
        deadline.check();
        pages.push({ page, status: "failed", reason: error instanceof PageTextLimit
          ? "page_text_limit" : "page_extraction_failed" });
      } finally {
        if (pdfPage) {
          try {
            cleanupSucceeded = pdfPage.cleanup();
          } catch {
            cleanupSucceeded = false;
          }
        }
      }
      if (!cleanupSucceeded) throw new DocumentFailure("cleanup_failed");
    }
    const pageCount = document.numPages;
    result = pages.every(page => page.status !== "failed")
      ? { status: "complete", pageCount, pages }
      : { status: "partial", pageCount, pages };
  } catch (error) {
    if (error instanceof DocumentFailure) result = failed(error.reason);
    else if (error instanceof PasswordException) result = failed("encrypted_pdf");
    else if (error instanceof InvalidPDFException) result = failed("invalid_pdf");
    else result = failed("document_extraction_failed");
  } finally {
    try {
      await task?.destroy();
    } catch {
      result = failed("cleanup_failed");
    } finally {
      deadline.close();
    }
  }
  if (result.status !== "failed") {
    try {
      deadline.check();
    } catch {
      return failed("timeout");
    }
  }
  return result;
}

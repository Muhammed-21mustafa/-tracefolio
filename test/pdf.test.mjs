import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { discoverPdfs } from "../dist/files/discovery.js";
import { readPdfCandidate } from "../dist/files/read-pdf.js";
import { mapSearchRange, normalizeText } from "../dist/pdf/normalize-text.js";

test("normalizes NFC and whitespace without changing technical text or display offsets", () => {
  const displayText = " \tI\u0307stanbul, ışık, güç, öğren\r\n\r\nHTTP\t  404\rHTTP 500\nconnectionTimeoutMs 2.4 2.40\u00a0test-\ncase  ";
  const normalized = normalizeText(displayText);
  assert.equal(normalized.searchText, "İstanbul, ışık, güç, öğren HTTP 404 HTTP 500 connectionTimeoutMs 2.4 2.40 test- case");
  function source(start, end) {
    const range = mapSearchRange(normalized, start, end);
    return displayText.slice(range.start, range.end);
  }
  assert.equal(source(0, 1), "I\u0307");
  const http = normalized.searchText.indexOf("HTTP 404");
  assert.equal(source(http - 1, http), "\r\n\r\n");
  assert.equal(source(http, http + "HTTP 404".length), "HTTP\t  404");
  const decimal = normalized.searchText.indexOf("2.40");
  assert.equal(source(decimal, decimal + 4), "2.40");
  assert.equal(source(0, normalized.searchText.length), displayText.trim());
  assert.deepEqual(normalizeText("\t\r\n\u00a0"), { searchText: "", searchSpans: [] });
});

test("maps UTF-16 ranges without splitting surrogate pairs or transformed graphemes", () => {
  const displayText = "  🚀 a\u0315\u0300 🧪  ";
  const normalized = normalizeText(displayText);
  assert.equal(normalized.searchText, "🚀 à\u0315 🧪");
  assert.deepEqual(mapSearchRange(normalized, 0, 2), { start: 2, end: 4 });
  const accent = mapSearchRange(normalized, 3, 4);
  assert.equal(displayText.slice(accent.start, accent.end), "a\u0315\u0300");
  for (const [start, end] of [[0, 1], [1, 2], [0, 7], [7, 8], [3, 3], [-1, 2], [0, 1.5], [0, 9]]) {
    assert.throws(() => mapSearchRange(normalized, start, end), RangeError);
  }
});

test("extracts physical PDF pages and handles invalid or locked inputs without network", async (t) => {
  const blockNetwork = () => {
    throw new Error("Unexpected network access during PDF extraction");
  };
  const fetch = t.mock.method(globalThis, "fetch", blockNetwork);
  const connect = t.mock.method(Socket.prototype, "connect", blockNetwork);
  const { extractPdfText } = await import("../dist/pdf/extract-text.js");
  const root = await mkdtemp(join(await realpath(tmpdir()), "localdoc-pdf-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const name of ["pages.pdf", "locked.pdf", "versions.pdf"]) {
    await copyFile(new URL(`fixtures/pdf/${name}`, import.meta.url), join(root, name));
  }
  await writeFile(join(root, "truncated.pdf"), "%PDF-1.4\n1 0 obj\n<< /Type /Catalog");

  const paths = new Map((await discoverPdfs(root)).map(item => [item.document, item]));
  async function extract(name) {
    const candidate = paths.get(name);
    assert.ok(candidate);
    const { bytes } = await readPdfCandidate(root, candidate);
    return extractPdfText(bytes);
  }

  await t.test("preserves page order and text, including empty and raster-only pages", async () => {
    const { status, pageCount, pages } = await extract("pages.pdf");
    assert.equal(status, "complete");
    assert.equal(pageCount, 4);
    assert.deepEqual(pages.map(({ searchSpans, ...page }) => page), [
      { page: 1, status: "text", displayText: "HTTP 404 | HTTP 500", searchText: "HTTP 404 | HTTP 500" },
      { page: 2, status: "no_extractable_text", displayText: "", searchText: "" },
      {
        page: 3, status: "text",
        displayText: "İstanbul, ışık, güç, öğren\nconnectionTimeoutMs | 2.40",
        searchText: "İstanbul, ışık, güç, öğren connectionTimeoutMs | 2.40",
      },
      { page: 4, status: "no_extractable_text", displayText: "", searchText: "" },
    ]);
    assert.deepEqual(pages[1].searchSpans, []);
    assert.deepEqual(pages[3].searchSpans, []);
  });
  await t.test("keeps version strings and their evidence on the physical source page", async () => {
    const { pages } = await extract("versions.pdf");
    assert.deepEqual(pages.map(({ page, searchText }) => [page, searchText]), [
      [1, "Version 2.4 HTTP 404"],
      [2, ""],
      [3, "Version 2.40 HTTP 500 connectionTimeoutMs"],
    ]);
    const page = pages[2];
    const start = page.searchText.indexOf("2.40");
    const end = start + "2.40 HTTP 500".length;
    const match = mapSearchRange(page, start, end);
    assert.equal(page.displayText.slice(match.start, match.end), "2.40\nHTTP 500");
  });
  await t.test("rejects a truncated PDF", async () => {
    assert.deepEqual(await extract("truncated.pdf"), { status: "failed", reason: "invalid_pdf", pages: [] });
  });
  await t.test("rejects a password-protected PDF", async () => {
    assert.deepEqual(await extract("locked.pdf"), { status: "failed", reason: "encrypted_pdf", pages: [] });
  });
  await t.test("can load again after failures", async () => {
    assert.equal((await extract("pages.pdf")).pageCount, 4);
  });
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(connect.mock.callCount(), 0);
});

async function fixtureBytes(name) {
  return new Uint8Array(await readFile(new URL(`fixtures/pdf/${name}`, import.meta.url)));
}

test("byte and text limits accept equality and report overruns at the correct scope", async () => {
  const { extractPdfText, PDF_LIMITS } = await import("../dist/pdf/extract-text.js");
  assert.equal(PDF_LIMITS.maxBytes, 32 * 1024 * 1024);
  const bytes = await fixtureBytes("versions.pdf");
  const largest = "Version 2.40\nHTTP 500\nconnectionTimeoutMs".length;
  const total = largest + "Version 2.4\nHTTP 404".length;
  const complete = await extractPdfText(bytes.slice(), {
    maxBytes: bytes.length, maxPageTextUnits: largest, maxDocumentTextUnits: total,
  });
  assert.equal(complete.status, "complete");
  assert.equal(complete.pages[2].displayText.length, largest);
  assert.deepEqual(await extractPdfText(bytes.slice(), { maxBytes: bytes.length - 1 }),
    { status: "failed", reason: "byte_limit", pages: [] });
  const partial = await extractPdfText(bytes.slice(), { maxPageTextUnits: largest - 1 });
  assert.equal(partial.status, "partial");
  assert.deepEqual(partial.pages.map(({ page, status }) => [page, status]),
    [[1, "text"], [2, "no_extractable_text"], [3, "failed"]]);
  assert.deepEqual(partial.pages[2], { page: 3, status: "failed", reason: "page_text_limit" });
  assert.deepEqual(await extractPdfText(bytes.slice(), { maxDocumentTextUnits: total - 1 }),
    { status: "failed", reason: "document_text_limit", pages: [] });
  await assert.rejects(extractPdfText(bytes, { maxBytes: PDF_LIMITS.maxBytes + 1 }), RangeError);
});

test("empty and malformed input return fresh failures with no pages", async () => {
  const { extractPdfText } = await import("../dist/pdf/extract-text.js");
  assert.equal((await extractPdfText(await fixtureBytes("pages.pdf"))).status, "complete");
  assert.deepEqual(await extractPdfText(new Uint8Array()),
    { status: "failed", reason: "empty_pdf", pages: [] });
  assert.deepEqual(await extractPdfText(new TextEncoder().encode("not a PDF")),
    { status: "failed", reason: "invalid_pdf", pages: [] });
});

// Small valid PDF with shared font resources and independent page streams.
function manyPages(count) {
  const kids = Array.from({ length: count }, (_, i) => `${4 + 2 * i} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${count} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (let page = 1; page <= count; page++) {
    const stream = `BT /F1 12 Tf 10 30 Td (Page ${page}) Tj ET\n`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    );
  }
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  return new TextEncoder().encode(`${pdf}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

test("enforces the 500 page default on valid compact PDFs", async () => {
  const { extractPdfText } = await import("../dist/pdf/extract-text.js");
  const bytes = manyPages(500);
  assert.ok(bytes.byteLength < 256 * 1024);
  const result = await extractPdfText(bytes);
  assert.equal(result.status, "complete");
  assert.equal(result.pageCount, 500);
  assert.deepEqual(result.pages.map(({ page, searchText }) => [page, searchText]),
    Array.from({ length: 500 }, (_, i) => [i + 1, `Page ${i + 1}`]));
  assert.deepEqual(await extractPdfText(manyPages(501)),
    { status: "failed", reason: "page_count_limit", pages: [] });
});

async function instrumentPdfJs(t) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: await fixtureBytes("pages.pdf") });
  let pagePrototype;
  try {
    const document = await task.promise;
    pagePrototype = Object.getPrototypeOf(await document.getPage(1));
  } finally {
    await task.destroy();
  }
  const cleaned = [];
  const destroyed = [];
  const cleanup = pagePrototype.cleanup;
  const loadingPrototype = Object.getPrototypeOf(task);
  const destroy = loadingPrototype.destroy;
  t.mock.method(pagePrototype, "cleanup", function (...args) {
    const result = cleanup.apply(this, args);
    cleaned.push([this.pageNumber, result]);
    return result;
  });
  t.mock.method(loadingPrototype, "destroy", async function (...args) {
    await destroy.apply(this, args);
    destroyed.push(this.destroyed);
  });
  return { pagePrototype, cleaned, destroyed };
}

test("cleans pages in order, reports an injected page error, and destroys success and failure tasks", async (t) => {
  const { extractPdfText } = await import("../dist/pdf/extract-text.js");
  const { pagePrototype, cleaned, destroyed } = await instrumentPdfJs(t);
  assert.equal((await extractPdfText(await fixtureBytes("versions.pdf"))).status, "complete");
  assert.deepEqual(cleaned, [[1, true], [2, true], [3, true]]);
  const streamText = pagePrototype.streamTextContent;
  t.mock.method(pagePrototype, "streamTextContent", function (...args) {
    if (this.pageNumber !== 1) return streamText.apply(this, args);
    return new ReadableStream({ start(controller) { controller.error(new Error("Injected page error")); } });
  });
  const partial = await extractPdfText(await fixtureBytes("versions.pdf"));
  assert.equal(partial.status, "partial");
  assert.equal(partial.pageCount, 3);
  assert.deepEqual(partial.pages[0], { page: 1, status: "failed", reason: "page_extraction_failed" });
  assert.equal(partial.pages[2].searchText, "Version 2.40 HTTP 500 connectionTimeoutMs");
  assert.deepEqual(cleaned, [[1, true], [2, true], [3, true], [1, true], [2, true], [3, true]]);
  assert.deepEqual(await extractPdfText(await fixtureBytes("locked.pdf")),
    { status: "failed", reason: "encrypted_pdf", pages: [] });
  assert.deepEqual(destroyed, [true, true, true]);
});

test("an asynchronous stalled page times out, releases its reader, and destroys the task", { timeout: 5000 }, async (t) => {
  const { extractPdfText } = await import("../dist/pdf/extract-text.js");
  const { pagePrototype, cleaned, destroyed } = await instrumentPdfJs(t);
  const stalled = new ReadableStream();
  const stream = t.mock.method(pagePrototype, "streamTextContent", () => stalled);
  assert.deepEqual(await extractPdfText(await fixtureBytes("pages.pdf"), { timeoutMs: 1000 }),
    { status: "failed", reason: "timeout", pages: [] });
  assert.equal(stream.mock.callCount(), 1);
  assert.equal(stalled.locked, false);
  assert.deepEqual(cleaned, [[1, true]]);
  assert.deepEqual(destroyed, [true]);
});

test("failed page cleanup discards extracted text and still destroys the loading task", async (t) => {
  const { extractPdfText } = await import("../dist/pdf/extract-text.js");
  const { pagePrototype, cleaned, destroyed } = await instrumentPdfJs(t);
  const cleanup = pagePrototype.cleanup;
  t.mock.method(pagePrototype, "cleanup", function (...args) {
    cleanup.apply(this, args);
    return false;
  });
  assert.deepEqual(await extractPdfText(await fixtureBytes("versions.pdf")),
    { status: "failed", reason: "cleanup_failed", pages: [] });
  assert.deepEqual(cleaned, [[1, true]]);
  assert.deepEqual(destroyed, [true]);
});

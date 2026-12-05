import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { discoverPdfs } from "../dist/files/discovery.js";
import { readPdfCandidate } from "../dist/files/read-pdf.js";
import { extractPdfText } from "../dist/pdf/extract-text.js";
import { mapSearchRange } from "../dist/pdf/normalize-text.js";

// Pinned with Python hashlib, independently of the reader and extractor.
const before = "e6411d498b8ed376e61e24583eb3dbcbf7f9e6667c075b94563fbe06ccdb1f5a";
const after = "25f5ec7d2d5c95aa25a67defd8fd0cc2802809fa73e907ac101f1c99a0a1a292";
const expectedPage = new Map([
  [before, "😀 Ayar: timeoutMs = 30."],
  [after, "😀 Ayar: timeoutMs = 40."],
]);

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

// Test-only oracle. No production indexing or search is exercised.
function checkPair(digest, page) {
  assert.ok(expectedPage.has(digest), "unknown source digest");
  assert.equal(page.page, 2);
  assert.equal(page.status, "text");
  assert.equal(page.displayText, expectedPage.get(digest), "source version and page text disagree");
  const start = page.searchText.indexOf("timeoutMs");
  assert.ok(start >= 0);
  assert.deepEqual(mapSearchRange(page, start, start + "timeoutMs".length), { start: 9, end: 18 });
}

async function extractSecondPage({ bytes, contentDigest }, pinnedDigest) {
  assert.equal(contentDigest, pinnedDigest);
  // Hash the exact input before PDF.js can transfer ownership of its buffer.
  assert.equal(sha256(bytes), contentDigest);
  const result = await extractPdfText(bytes);
  assert.equal(result.status, "complete");
  const page = result.pages[1];
  checkPair(contentDigest, page);
  return page;
}

test("a disk edit between reading and extraction cannot mix source versions", async t => {
  const dir = await mkdtemp(join(tmpdir(), "localdoc-same-read-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = await realpath(dir);
  const relativePath = "A/manual.pdf";
  const file = join(root, relativePath);
  const original = await readFile(new URL("./fixtures/trace/A/manual.pdf", import.meta.url));
  assert.equal(sha256(original), before);

  const edited = Buffer.from(original);
  const marker = "30.) Tj";
  const pos = edited.indexOf(marker);
  assert.ok(pos >= 0);
  assert.equal(edited.lastIndexOf(marker), pos);
  edited[pos] = "4".charCodeAt(0);
  assert.equal(sha256(edited), after);

  await mkdir(join(root, "A"));
  await writeFile(file, original, { flag: "wx" });
  const candidates = await discoverPdfs(root);
  assert.equal(candidates.length, 1);
  const [candidate] = candidates;
  assert.equal(candidate.relativePath, relativePath);
  assert.equal(candidate.documentId, sha256(JSON.stringify([root, relativePath])));

  const first = await readPdfCandidate(root, candidate);
  assert.equal(first.contentDigest, before);
  assert.ok(original.equals(first.bytes));

  // Finish the same-size replacement before extracting either version.
  await writeFile(file, edited);
  const onDisk = await readFile(file);
  assert.equal(onDisk.length, original.length);
  assert.equal(sha256(onDisk), after);
  await extractSecondPage(first, before);

  assert.deepEqual(await discoverPdfs(root), candidates);
  const second = await readPdfCandidate(root, candidate);
  assert.ok(edited.equals(second.bytes));
  const newPage = await extractSecondPage(second, after);

  // Same identity, page and offsets. Only the full text reveals the mix-up.
  assert.throws(() => checkPair(first.contentDigest, newPage), {
    code: "ERR_ASSERTION",
    message: /source version and page text disagree/,
  });
});

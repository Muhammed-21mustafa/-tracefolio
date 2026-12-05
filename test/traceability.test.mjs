// Isolated Phase 03.2 contract probe. No production search or index is exercised.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { discoverPdfs } from "../dist/files/discovery.js";
import { readPdfCandidate } from "../dist/files/read-pdf.js";
import { extractPdfText } from "../dist/pdf/extract-text.js";
import { mapSearchRange } from "../dist/pdf/normalize-text.js";

// Digests pinned from fixture bytes with Python hashlib. PDF ToUnicode maps
// code 0x40 to U+1F600. No generated expectation depends on extractor output.
const A = "A/manual.pdf";
const B = "B/manual.pdf";
const fixtures = new Map([
  [A, { digest: "e6411d498b8ed376e61e24583eb3dbcbf7f9e6667c075b94563fbe06ccdb1f5a",
    pages: ["", "😀 Ayar: timeoutMs = 30.", "😀 Ayar: timeoutMs = 60."] }],
  [B, { digest: "bce1391c27ade345ce831f2249dea33c499a47df8c35202bc0652106d05b731b",
    pages: ["", "😀 Ayar: timeoutMs = 90."] }],
]);

function oracle(root) {
  // The canonical temp root varies. Encode the specified identity independently
  // before discovery, without calling the production identity helper.
  return new Map([...fixtures].map(([path, fixture]) => [path, {
    ...fixture,
    id: createHash("sha256").update(JSON.stringify([root, path]), "utf8").digest("hex"),
  }]));
}

function checkRange(text, { start, end }) {
  assert.ok(Number.isSafeInteger(start) && Number.isSafeInteger(end)
    && start >= 0 && start < end && end <= text.length, "invalid range");
  for (const i of [start, end]) {
    assert.ok(!(text.codePointAt(i - 1) > 0xffff), "split surrogate");
  }
}

// Reusable oracle for a future response adapter. Context width may vary.
function checkEvidence(gold, hit) {
  const source = gold.get(hit.relativePath);
  assert.ok(source, "unknown path");
  assert.equal(hit.document, "manual.pdf", "basename");
  assert.equal(hit.documentId, source.id, "identity");
  assert.equal(hit.digest, source.digest, "digest");
  assert.ok(Number.isInteger(hit.page) && hit.page >= 1
    && hit.page <= source.pages.length, "physical page");
  const text = source.pages[hit.page - 1];
  assert.ok(text, "empty page");
  checkRange(text, hit.match);
  checkRange(text, hit.context);
  assert.deepEqual(hit.match, { start: 9, end: 18 }, "match position");
  assert.equal(text.slice(hit.match.start, hit.match.end), "timeoutMs");
  assert.ok(hit.context.start <= hit.match.start && hit.context.end >= hit.match.end,
    "context excludes match");
  assert.equal(hit.excerpt, text.slice(hit.context.start, hit.context.end), "source excerpt");
}

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), "localdoc-trace-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = await realpath(dir);
  const gold = oracle(root);
  assert.notEqual(gold.get(A).id, gold.get(B).id);
  for (const path of gold.keys()) {
    await mkdir(join(root, path.split("/")[0]));
    await copyFile(new URL("./fixtures/trace/" + path, import.meta.url), join(root, path));
  }
  const candidates = await discoverPdfs(root);
  assert.deepEqual(candidates.map(c => c.relativePath).sort(), [A, B]);
  const records = new Map();
  for (const c of candidates) {
    const expected = gold.get(c.relativePath);
    assert.equal(c.documentId, expected.id);
    const { bytes, contentDigest } = await readPdfCandidate(root, c);
    assert.equal(contentDigest, expected.digest);
    const result = await extractPdfText(bytes);
    assert.equal(result.status, "complete");
    assert.equal(result.pageCount, expected.pages.length);
    assert.deepEqual(result.pages.map(p => [p.page, p.status, p.displayText]),
      expected.pages.map((text, i) => [i + 1, text ? "text" : "no_extractable_text", text]));
    const hits = result.pages.slice(1).map(p => {
      const start = p.searchText.indexOf("timeoutMs");
      assert.ok(start >= 0);
      const match = mapSearchRange(p, start, start + "timeoutMs".length);
      const context = mapSearchRange(p, p.searchText.indexOf("Ayar"), p.searchText.length);
      assert.deepEqual(context, { start: 3, end: 24 });
      const hit = { ...c, digest: contentDigest, page: p.page, match, context,
        excerpt: p.displayText.slice(context.start, context.end) };
      checkEvidence(gold, hit);
      return hit;
    });
    records.set(c.relativePath, { candidate: c, hits });
  }
  return { root, gold, records };
}

// Test-only simulation of a per-document freshness gate. The oracle above
// checks provenance separately. Digest equality alone cannot prove provenance.
async function simulate({ root, records }, read = readPdfCandidate) {
  const hits = [];
  const issues = [];
  for (const [path, record] of records) {
    let current;
    try {
      current = await read(root, record.candidate);
    } catch {
      issues.push([path, "unreadable"]);
      continue;
    }
    if (record.hits.some(hit => hit.digest !== current.contentDigest)) {
      issues.push([path, "changed"]);
      continue;
    }
    hits.push(...record.hits);
  }
  return { hits, issues, incomplete: issues.length > 0 };
}

test("isolated evidence binds identical basenames to distinct pages and values", async t => {
  const state = await setup(t);
  const result = await simulate(state);
  assert.equal(result.incomplete, false);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.hits.map(h => [h.relativePath, h.page, h.excerpt]).sort(), [
    [A, 2, "Ayar: timeoutMs = 30."],
    [A, 3, "Ayar: timeoutMs = 60."],
    [B, 2, "Ayar: timeoutMs = 90."],
  ]);
  const [a, next] = state.records.get(A).hits;
  const [b] = state.records.get(B).hits;
  for (const [label, patch, reason] of [
    ["wrong ID", { documentId: b.documentId }, /identity/],
    ["wrong path", { relativePath: B }, /identity/],
    ["wrong digest", { digest: b.digest }, /digest/],
    ["wrong existing page", { page: 3 }, /source excerpt/],
    ["blank page", { page: 1 }, /empty page/],
    ["missing page", { page: 4 }, /physical page/],
    ["other document text", { excerpt: b.excerpt }, /source excerpt/],
    ["other page text", { excerpt: next.excerpt }, /source excerpt/],
    ["altered punctuation", { excerpt: "Ayar: timeoutMs = 30!" }, /source excerpt/],
    ["shifted match", { match: { start: 8, end: 17 } }, /match position/],
    ["split emoji", { context: { start: 1, end: 24 } }, /split surrogate/],
    ["clipped match", { context: { start: 3, end: 17 } }, /context excludes match/],
    ["oversized context", { context: { start: 3, end: 25 } }, /invalid range/],
  ]) {
    await t.test(label, () => {
      assert.throws(() => checkEvidence(state.gold, { ...a, ...patch }), reason);
    });
  }
});

for (const scenario of ["same-size edit", "deletion", "injected read failure"]) {
  test(scenario + " suppresses both A pages and preserves B", async t => {
    const state = await setup(t);
    const file = join(state.root, A);
    if (scenario === "same-size edit") {
      const bytes = await readFile(file);
      const pos = bytes.indexOf("30.) Tj");
      assert.ok(pos >= 0);
      bytes[pos] = "4".charCodeAt(0);
      await writeFile(file, bytes);
    }
    if (scenario === "deletion") await unlink(file);
    const calls = [];
    const result = await simulate(state, async (root, candidate) => {
      calls.push(candidate.relativePath);
      if (scenario === "injected read failure" && candidate.relativePath === A) {
        throw new Error("simulated read failure");
      }
      return readPdfCandidate(root, candidate);
    });
    assert.deepEqual(calls.sort(), [A, B]);
    assert.equal(result.incomplete, true);
    assert.deepEqual(result.issues, [[A, scenario === "same-size edit" ? "changed" : "unreadable"]]);
    assert.equal(result.hits.length, 1);
    const [hit] = result.hits;
    assert.equal(hit.relativePath, B);
    assert.equal(hit.page, 2);
    assert.equal(hit.excerpt, "Ayar: timeoutMs = 90.");
    checkEvidence(state.gold, hit);
  });
}

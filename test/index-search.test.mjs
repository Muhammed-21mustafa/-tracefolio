import assert from "node:assert/strict";
import { chmod, copyFile, mkdir, mkdtemp, open, readFile, realpath, rm, unlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readPdfCandidate } from "../dist/files/read-pdf.js";
import { refreshIndex } from "../dist/index/refresh.js";
import { openIndex } from "../dist/index/storage.js";
import { normalizeText } from "../dist/pdf/normalize-text.js";
import { exactMatch } from "../dist/search/exact-match.js";
import { searchIndex } from "../dist/search/search.js";
import { ownFixture } from "./private-fixture.mjs";

const A = "A/manual.pdf";
const B = "B/manual.pdf";
const refreshOptions = { preparationBytes: 100_000 };

async function fixture(t, files, options = refreshOptions) {
  const dir = await realpath(await mkdtemp(join(process.platform === "win32" ? process.env.LOCALAPPDATA : tmpdir(), "tracefolio-search-")));
  let index;
  t.after(async () => {
    index?.close();
    await rm(dir, { recursive: true, force: true });
  });
  const root = join(dir, "pdfs");
  const store = join(dir, "store");
  await mkdir(root);
  await mkdir(store, { mode: 0o700 });
  ownFixture(store);
  for (const [source, path] of files) {
    if (path.includes("/")) await mkdir(join(root, path.split("/")[0]), { recursive: true });
    await copyFile(new URL(`./fixtures/${source}`, import.meta.url), join(root, path));
  }
  index = await openIndex(join(store, "index.sqlite"), root);
  const refresh = await refreshIndex(index, options);
  assert.equal(refresh.published, true, JSON.stringify(refresh));
  return { index, root };
}

const manuals = [[`trace/${A}`, A], [`trace/${B}`, B]];
const terms = [["pdf/search-terms.pdf", "terms.pdf"]];
// Pages 16 and 17 alone carry 601 separate NFC-to-display mappings.
const termsOptions = { preparationBytes: 300_000 };

test("matches complete versions after punctuation without exposing a base or inner version", async t => {
  const { index } = await fixture(t, [["pdf/version-boundaries.pdf", "versions.pdf"]]);
  for (const [query, expected] of [
    ["2.4", [[3, 8], [4, 8]]],
    ["2.4.1", [[1, 3], [5, 8]]],
    ["2.4-beta", [[2, 8], [6, 8]]],
    ["2.4+build", [[7, 8]]],
  ]) {
    const result = await searchIndex(index, { query, limit: 10 });
    assert.equal(result.status, "ok");
    const hits = result.hits.toSorted((a, b) => a.page - b.page);
    assert.deepEqual(hits.map(hit => [hit.page, hit.match.start]), expected, query);
    for (const { match, context, excerpt } of hits) {
      assert.equal(excerpt.slice(match.start - context.start, match.end - context.start), query);
    }
  }
  await assert.rejects(searchIndex(index, { query: "2.4-" }), /Invalid search query/);
});

test("prefixed versions take priority over dotted names in PDF search", async t => {
  const { index } = await fixture(t, [["pdf/version-prefixes.pdf", "prefixes.pdf"]]);
  for (const [query, expected] of [
    ["2.4", [[4, 8, 11], [5, 8, 11]]],
    ["v2.4", [[2, 3, 7], [3, 8, 12]]],
    ["v1.2.4", [[1, 3, 9]]],
    ["2.4-beta", [[6, 8, 16]]],
    ["v2.4.1", [[7, 8, 14]]],
    ["v2.4-beta", [[8, 8, 17]]],
    [".NET", [[9, 0, 4]]],
    ["C++", [[9, 9, 12]]],
    ["foo.bar", [[10, 0, 7]]],
  ]) {
    await t.test(query, async () => {
      const result = await searchIndex(index, { query, limit: 10 });
      assert.equal(result.status, "ok");
      const hits = result.hits.toSorted((a, b) => a.page - b.page);
      assert.deepEqual(hits.map(hit => [hit.page, hit.match.start, hit.match.end]), expected);
      for (const { match, context, excerpt } of hits) {
        assert.equal(excerpt.slice(match.start - context.start, match.end - context.start), query);
      }
    });
  }
});

test("matches complete technical expressions on the expected PDF pages", async t => {
  const { index } = await fixture(t, terms, termsOptions);
  for (const [query, page, original, start] of [
    ["C", 1, "C", 0], ["C++", 2, "C++", 0], ["C#", 3, "C#", 0],
    [".NET", 5, ".NET", 0], ["2.4", 7, "2.4", 0], ["2.4.1", 8, "2.4.1", 0],
    ["timeoutMs", 10, "timeoutMs", 4], ["HTTP\tstatus", 12, "HTTP status", 0],
    ["réseau", 14, "re\u0301seau", 0], ["re\u0301seau", 14, "re\u0301seau", 0],
  ]) {
    const result = await searchIndex(index, { query, limit: 10 });
    assert.equal(result.status, "ok", query);
    assert.deepEqual(result.hits.map(hit => [hit.document, hit.page, hit.match]), [
      ["terms.pdf", page, { start, end: start + original.length }],
    ], query);
    const [hit] = result.hits;
    assert.equal(hit.excerpt.slice(start - hit.context.start, hit.match.end - hit.context.start), original);
  }
});

test("bounds long excerpts and rejects a match whose original range cannot fit", async t => {
  const { index } = await fixture(t, terms, termsOptions);
  const longPage = `${"x".repeat(340)} anchor ${"y".repeat(340)}`;
  const center = await searchIndex(index, { query: "anchor" });
  assert.equal(center.status, "ok");
  assert.deepEqual(center.hits.map(({ page, context, match, excerpt }) => [page, context, match, excerpt]), [
    [15, { start: 44, end: 644 }, { start: 341, end: 347 }, longPage.slice(44, 644)],
  ]);

  // The fixture maps one PDF character to two original UTF-16 units (e + acute).
  const exact = await searchIndex(index, { query: "é".repeat(300) });
  assert.equal(exact.status, "ok");
  assert.deepEqual(exact.hits.map(({ page, match, excerpt }) => [page, match, excerpt]), [
    [16, { start: 0, end: 600 }, "e\u0301".repeat(300)],
  ]);
  const over = await searchIndex(index, { query: "é".repeat(301) });
  assert.equal(over.status, "incomplete");
  assert.deepEqual(over.warnings, ["excerpt_budget"]);
  assert.deepEqual(over.hits, []);
});

test("partial index preserves verified evidence and discloses incomplete coverage on misses", async t => {
  const { index } = await fixture(t, [...terms, ["pdf/locked.pdf", "locked.pdf"]], termsOptions);
  for (const [query, pages] of [["timeoutMs", [10]], ["absent", []]]) {
    const result = await searchIndex(index, { query });
    assert.equal(result.status, "incomplete");
    assert.deepEqual(result.warnings, ["partial_index"]);
    assert.deepEqual(result.hits.map(hit => hit.page), pages);
  }
});

test("source verification stops before a 33rd matching document", async t => {
  const files = Array.from({ length: 33 }, (_, i) => [`trace/${B}`, `manual-${String(i).padStart(2, "0")}.pdf`]);
  const { index, root } = await fixture(t, files);
  for (const [, name] of files.slice(0, 32)) await unlink(join(root, name));
  const reads = [];
  const result = await searchIndex(index, { query: "timeoutMs" }, async (dir, candidate) => {
    reads.push(candidate.document);
    return readPdfCandidate(dir, candidate);
  });
  assert.deepEqual(reads, files.slice(0, 32).map(([, name]) => name));
  assert.equal(result.status, "incomplete");
  assert.deepEqual(result.warnings.sort(), ["search_budget", "unverified_source"]);
  assert.deepEqual(result.hits, []);
});

test("finds correct physical pages and preserves evidence from both manuals", async t => {
  const { index } = await fixture(t, manuals);
  const reads = [];
  const result = await searchIndex(index, { query: "timeoutMs" }, async (root, candidate) => {
    reads.push(candidate.relativePath);
    return readPdfCandidate(root, candidate);
  });
  assert.equal(result.status, "ok");
  assert.deepEqual(reads, [A, B]);
  assert.deepEqual(result.hits.map(hit => [hit.relativePath, hit.page, hit.rank]), [[A, 2, 1], [A, 3, 2], [B, 2, 3]]);
  for (const [i, hit] of result.hits.entries()) {
    assert.equal(hit.document, "manual.pdf");
    assert.equal(hit.excerpt, `😀 Ayar: timeoutMs = ${[30, 60, 90][i]}.`);
    assert.deepEqual(hit.match, { start: 9, end: 18 });
    assert.deepEqual(hit.context, { start: 0, end: 24 });
    assert.equal(hit.excerpt.slice(hit.match.start, hit.match.end), "timeoutMs");
  }
  const selected = await searchIndex(index, {
    query: "timeoutMs", documentId: result.hits[2].documentId, name: "manual",
  });
  assert.deepEqual(selected.hits.map(hit => hit.relativePath), [B]);
  assert.equal((await searchIndex(index, { query: "timeoutMs", name: "missing" })).status, "no_matches");
});

for (const scenario of ["same-size edit", "deleted", "unreadable"]) {
  test(`${scenario} suppresses A and lets B fill the result limit`, async t => {
    const { index, root } = await fixture(t, manuals);
    const path = join(root, A);
    if (scenario === "same-size edit") {
      const bytes = await readFile(path);
      const offset = bytes.indexOf("30.) Tj");
      assert.ok(offset >= 0);
      bytes[offset] = "4".charCodeAt(0);
      await writeFile(path, bytes);
    }
    if (scenario === "deleted") await unlink(path);
    const result = await searchIndex(index, { query: "timeoutMs", limit: 1 }, async (dir, candidate) => {
      if (scenario === "unreadable" && candidate.relativePath === A) {
        throw Object.assign(new Error("Injected access denial"), { code: "EACCES", path });
      }
      return readPdfCandidate(dir, candidate);
    });
    assert.equal(result.status, "incomplete");
    assert.deepEqual(result.warnings, ["unverified_source"]);
    assert.deepEqual(result.hits.map(hit => [hit.relativePath, hit.page, hit.excerpt]), [
      [B, 2, "😀 Ayar: timeoutMs = 90."],
    ]);
  });
}

test("filters FTS5 decoys by case, technical token and literal phrase semantics", async t => {
  const { index } = await fixture(t, [["pdf/pages.pdf", "pages.pdf"], ["pdf/versions.pdf", "versions.pdf"]]);
  for (const [query, expected] of [
    ["2.4", [["versions.pdf", 1]]],
    ["2.40", [["pages.pdf", 3], ["versions.pdf", 3]]],
    ["HTTP\n404", [["pages.pdf", 1], ["versions.pdf", 1]]],
    ["http 404", []],
    ["connectionTimeout", []],
    ["timeoutMs", []],
    ["I\u0307stanbul", [["pages.pdf", 3]]],
  ]) {
    const result = await searchIndex(index, { query });
    assert.deepEqual(result.hits.map(hit => [hit.document, hit.page]).sort(), expected, query);
    assert.equal(result.status, expected.length ? "ok" : "no_matches");
  }
});

for (const failure of [new TypeError("reader bug"), Object.assign(new Error("file table full"), { code: "EMFILE" }),
  new Error("unclassified read error"),
  Object.assign(new Error("forged internal code"), { code: "source_changed" }),
  Object.assign(new TypeError("reader bug with file error code"), { code: "EACCES" })]) {
  test(`propagates unexpected reader failure: ${failure.message}`, async t => {
    const { index } = await fixture(t, manuals);
    await assert.rejects(searchIndex(index, { query: "timeoutMs" }, async () => {
      throw failure;
    }), error => error === failure);
  });
}

test("a real mid-read PDF change suppresses A while retaining verified B", async t => {
  const { index, root } = await fixture(t, manuals);
  const path = join(root, A);
  const changed = await readFile(path);
  const offset = changed.indexOf("30.) Tj");
  assert.ok(offset >= 0);
  changed[offset] = "4".charCodeAt(0);
  const probe = await open(path);
  const prototype = Object.getPrototypeOf(probe);
  await probe.close();

  const originalRead = prototype.read;
  let changedHandle;
  t.mock.method(prototype, "read", async function (...args) {
    if (!changedHandle) {
      changedHandle = this;
      await writeFile(path, changed);
      await utimes(path, new Date(0), new Date(0));
    }
    return originalRead.apply(this, args);
  });

  const result = await searchIndex(index, { query: "timeoutMs" });
  assert.equal(changedHandle?.fd, -1);
  assert.equal(result.status, "incomplete");
  assert.deepEqual(result.warnings, ["unverified_source"]);
  assert.deepEqual(result.hits.map(hit => hit.relativePath), [B]);
});

test("a real POSIX permission denial suppresses A while retaining verified B", {
  skip: process.platform === "win32" || process.getuid?.() === 0
    ? "Requires POSIX mode enforcement for an unprivileged user" : false,
}, async t => {
  const { index, root } = await fixture(t, manuals);
  const path = join(root, A);
  await chmod(path, 0o000);
  try {
    const denied = index.snapshot().documents.find(doc => doc.relativePath === A);
    assert.ok(denied);
    await assert.rejects(readPdfCandidate(root, denied), { code: "EACCES" });
    const result = await searchIndex(index, { query: "timeoutMs" });
    assert.equal(result.status, "incomplete");
    assert.deepEqual(result.warnings, ["unverified_source"]);
    assert.deepEqual(result.hits.map(hit => hit.relativePath), [B]);
  } finally {
    await chmod(path, 0o600);
  }
});

for (const total of [128, 129]) {
  test(`FTS and literal scan share a budget across ${total} unique pages`, async t => {
    const { index } = await fixture(t, manuals);
    const { generation, documents: [doc] } = index.snapshot();
    const text = total === 128
      ? [...Array(127).fill("FOO"), "foo\uE000"]
      : ["foo\uE000", "foo\uE001", ...Array(127).fill("FOO")];
    assert.ok(index.publish(generation, [{
      ...doc, pageCount: total,
      pages: text.map((displayText, i) => ({
        page: i + 1, status: "text", displayText, ...normalizeText(displayText),
      })),
    }], []));
    assert.equal(index.candidateBatch(generation + 1, '"foo"', null, doc.documentId, 128, 0).length, 127);
    const reads = [];
    const result = await searchIndex(index, { query: "foo", documentId: doc.documentId }, async (root, candidate) => {
      reads.push(candidate.relativePath);
      return readPdfCandidate(root, candidate);
    });
    assert.deepEqual(reads, [A]);
    assert.deepEqual(result.hits.map(hit => [hit.page, hit.rank, hit.excerpt]), [
      [total === 128 ? 128 : 1, 1, "foo\uE000"],
    ]);
    assert.equal(result.status, total === 128 ? "ok" : "incomplete");
    assert.deepEqual(result.warnings, total === 128 ? [] : ["search_budget"]);
  });
}

test("a new page beyond the shared budget cannot turn an uncertain result into no_matches", async t => {
  const { index } = await fixture(t, manuals);
  const { generation, documents: [doc] } = index.snapshot();
  const text = [...Array(128).fill("FOO"), "foo\uE000"];
  assert.ok(index.publish(generation, [{
    ...doc, pageCount: text.length,
    pages: text.map((displayText, i) => ({
      page: i + 1, status: "text", displayText, ...normalizeText(displayText),
    })),
  }], []));
  const result = await searchIndex(index, { query: "foo", documentId: doc.documentId }, async () => {
    assert.fail("the 129th candidate must not reach source verification");
  });
  assert.equal(result.status, "incomplete");
  assert.deepEqual(result.warnings, ["search_budget"]);
  assert.deepEqual(result.hits, []);
});

test("rejects unsupported outer punctuation explicitly", async t => {
  const { index } = await fixture(t, manuals);
  for (const query of ["(timeoutMs)", "timeoutMs!", '"HTTP 404" OR "HTTP 500"']) {
    await assert.rejects(searchIndex(index, { query }), /Invalid search query/);
  }
});

test("finds exact Unicode boundaries that the FTS5 tokenizer misses", async t => {
  const { index } = await fixture(t, manuals);
  const { generation, documents: [doc] } = index.snapshot();
  // Synthetic extracted text exercises the production publisher and search
  // without relying on a PDF font to emit a private-use character.
  assert.ok(index.publish(generation, [{
    ...doc,
    pages: ["foo", "foo\uE000", "foobar"].map((displayText, i) => ({
      page: i + 1, status: "text", displayText, ...normalizeText(displayText),
    })),
  }], []));
  const raw = index.candidateBatch(generation + 1, '"foo"', null, null, 8, 0);
  assert.deepEqual(raw.map(row => row.page), [1]);
  const result = await searchIndex(index, { query: "foo" });
  assert.equal(result.status, "ok");
  assert.deepEqual(result.hits.map(hit => [hit.page, hit.excerpt, hit.match]), [
    [1, "foo", { start: 0, end: 3 }],
    [2, "foo\uE000", { start: 0, end: 3 }],
  ]);
});

test("uses whole technical tokens and keeps punctuation between phrase terms literal", () => {
  for (const [query, text, expected] of [
    ["C", "C++ C# C", 7], ["C#", "(C#)", 1], ["C++", "(C++)", 1],
    ["C++", "C++17", -1], [".NET", "ASP.NET .NETCore", -1], [".NET", "(.NET)", 1],
    ["2.4", "v2.4 2.40 2.4.1 2.4-beta 2.4+build", -1],
    ["2.4.1", "2.4.1 2.4.10", 0], ["timeoutMs", "obj.timeoutMs", 4],
    ["HTTP status", "HTTP-status HTTP response status", -1],
    ["HTTP status", "HTTP status 404", 0], ["HTTP 404", "HTTP 4040 HTTP 404.1", -1],
  ]) {
    assert.deepEqual(exactMatch(text, query), expected < 0 ? undefined : { start: expected, end: expected + query.length });
  }
});

test("rejects results if another generation is published during source verification", async t => {
  const { index } = await fixture(t, manuals);
  await assert.rejects(searchIndex(index, { query: "timeoutMs" }, async (root, candidate) => {
    assert.equal((await refreshIndex(index, refreshOptions)).published, true);
    return readPdfCandidate(root, candidate);
  }), /Index changed during search/);
});

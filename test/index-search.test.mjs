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

// Synthetic normalized pages enter the real SQLite publisher. Real PDF sourcing
// and excerpt fidelity are tested separately with the binary fixtures above.
function publishText(index, groups) {
  const {generation, documents} = index.snapshot();
  assert.ok(index.publish(generation, groups.map((text, i) => ({
    ...documents[i], pageCount: text.length,
    pages: text.map((displayText, j) => ({
      status: "text", page: j + 1, displayText, ...normalizeText(displayText),
    })),
  })), []));
}

test("1,025 literal C pages, 909 decoys before 116 exact pages, one source read", async t => {
  const {index} = await fixture(t, [...manuals, ["trace/A/manual.pdf", "C.pdf"]]);
  publishText(index, [Array(500).fill("C++"), Array(409).fill("C#"), Array(116).fill("C")]);
  const reads = [];
  const result = await searchIndex(index, {query:"C"}, async (root, doc) => {
    reads.push(doc.relativePath);
    return readPdfCandidate(root,doc);
  });
  assert.deepEqual(reads, ["C.pdf"]);
  assert.equal(result.status,"ok");
  assert.equal(result.limitReached,true);
  assert.deepEqual(result.hits.map(h=>[h.relativePath,h.page,h.excerpt]),
    [1,2,3,4,5].map(n=>["C.pdf",n,"C"]));
});

test("FTS noise, case and literal substrings cannot exhaust evidence checks", async t => {
  const {index} = await fixture(t, manuals);
  const text = [...Array(180).fill("C C++17 ASP.NET SQLData 2.40 getElementByIdExtra"),
    "C#","C++",".NET","SQL","2.4","getElementById"];
  publishText(index,[text]);
  for (const [i,query] of text.slice(180).entries()) {
    const found=await searchIndex(index,{query});
    assert.equal(found.status,"ok",query);
    assert.deepEqual(found.hits.map(h=>[h.page,h.excerpt]),[[181+i,query]],query);
    assert.equal(found.limitReached,false);
  }
  for (const query of ["getElementByID","C###","2.400","getElementBy","absent"]) {
    const miss=await searchIndex(index,{query},async()=>assert.fail("decoy read"));
    assert.equal(miss.status,"no_matches",query);
    assert.deepEqual(miss.warnings,[]);
  }
});

for (const total of [128, 129]) {
  test("case decoys leave literal fallback complete across "+total+" rows", async t => {
    const {index} = await fixture(t,manuals);
    const text=total===128 ? [...Array(127).fill("FOO"),"foo\uE000"]
      : ["foo\uE000","foo\uE001",...Array(127).fill("FOO")];
    publishText(index,[text]);
    const { generation, documents: [{ documentId }] } = index.snapshot();
    const rows = [...index.scanCandidates(generation, '"foo"', "foo", null, null, 130)];
    assert.equal(rows.length, 127);
    assert.ok(rows.every(row => row.text === null));
    const reads=[];
    const result=await searchIndex(index,{query:"foo", documentId},async(root,doc)=>{
      reads.push(doc.relativePath);
      return readPdfCandidate(root,doc);
    });
    assert.deepEqual(reads,[A]);
    assert.deepEqual(result.hits.map(h=>[h.page,h.rank,h.excerpt]),total===128?
      [[128,1,"foo\uE000"]]:[[1,1,"foo\uE000"],[2,2,"foo\uE001"]]);
    assert.equal(result.status,"ok");
    assert.deepEqual(result.warnings,[]);
  });

  test("FTS and fallback share 128 exact evidence slots, needed page "+total, async t=>{
    const {index,root}=await fixture(t,manuals);
    publishText(index,[Array(total-1).fill("foo"),["foo\uE000"]]);
    await unlink(join(root,A));
    const reads=[];
    const result=await searchIndex(index,{query:"foo"},async(dir,doc)=>{
      reads.push(doc.relativePath);
      return readPdfCandidate(dir,doc);
    });
    assert.deepEqual(reads,total===128?[A,B]:[A]);
    assert.equal(result.status,"incomplete");
    assert.deepEqual(result.hits.map(h=>h.relativePath),total===128?[B]:[]);
    assert.deepEqual(result.warnings.sort(),total===128?["unverified_source"]:["search_budget","unverified_source"]);
  });
}

test("128 FTS false positives do not hide the only Unicode fallback hit",async t=>{
  const {index}=await fixture(t,manuals);
  publishText(index,[[...Array(128).fill("FOO"),"foo\uE000"]]);
  const result=await searchIndex(index,{query:"foo"});
  assert.equal(result.status,"ok");
  assert.deepEqual(result.hits.map(h=>h.page),[129]);
});

test("a bounded literal scan never declares absence past its page limit",async t=>{
  const {index}=await fixture(t,Array.from({length:17},(_,i)=>["trace/B/manual.pdf","doc"+i+".pdf"]));
  const groups=Array.from({length:16},()=>Array(500).fill("other"));
  publishText(index,[...groups,Array(192).fill("other")]);
  assert.equal((await searchIndex(index,{query:"missing"})).status,"no_matches");
  publishText(index,[...groups,[...Array(192).fill("other"),"missing\uE000"]]);
  const result=await searchIndex(index,{query:"missing"});
  assert.equal(result.status,"incomplete");
  assert.deepEqual(result.warnings,["search_budget"]);
  assert.deepEqual(result.hits,[]);
  const filtered = await searchIndex(index, { query: "missing", name: "doc" });
  assert.equal(filtered.status, "incomplete");
  assert.deepEqual(filtered.warnings, ["search_budget"]);
});

test("filtered search ignores 8192 unrelated FTS pages in either publication order", async t => {
  const files = Array.from({ length: 17 }, (_, i) => ["trace/B/manual.pdf", `noise-${i}.pdf`]);
  const { index } = await fixture(t, [...files, ["trace/A/manual.pdf", "target.pdf"]]);
  const { documents } = index.snapshot();
  const target = documents.find(d => d.document === "target.pdf");
  const noise = documents.filter(d => d !== target);
  function prepared(doc, text) {
    return { ...doc, pageCount: text.length, pages: text.map((displayText, i) => ({
      status: "text", page: i + 1, displayText, ...normalizeText(displayText),
    })) };
  }
  const others = noise.map((d, i) => prepared(d, Array(i < 16 ? 500 : 192).fill("FOO")));
  const wanted = prepared(target, ["foo\uE000", "foo", "foo foo foo"]);
  for (const docs of [[...others, wanted], [wanted, ...others]]) {
    assert.ok(index.publish(index.snapshot().generation, docs, []));
    for (const filter of [{ name: "arget" }, { documentId: target.documentId }]) {
      const result = await searchIndex(index, { query: "foo", ...filter });
      assert.equal(result.status, "ok");
      assert.deepEqual(result.warnings, []);
      assert.deepEqual(result.hits.map(h => h.page), [3, 2, 1]);
      assert.ok(result.hits.every(h => h.documentId === target.documentId));
      assert.equal((await searchIndex(index, { query: "missing", ...filter })).status, "no_matches");
    }
  }
});

test("filtered technical terms retain exact Unicode evidence and reject a changed source", async t => {
  const { index, root } = await fixture(t, manuals);
  const queries = ["C", "C#", "SQL", "JavaScript", "Dönüşüm"];
  const text = queries.map(q => q.normalize("NFD"));
  publishText(index, [["C++ SQLData javascript Donusum", ...text], text]);
  const { documents } = index.snapshot();
  const documentId = documents.find(d => d.relativePath === A).documentId;
  for (const [i, query] of queries.entries()) {
    const result = await searchIndex(index, { query, documentId });
    assert.equal(result.status, "ok");
    assert.deepEqual(result.hits.map(h => [h.relativePath, h.page, h.excerpt, h.match]),
      [[A, i + 2, text[i], { start: 0, end: text[i].length }]]);
  }
  await copyFile(join(root, B), join(root, A));
  const stale = await searchIndex(index, { query: "JavaScript", name: "manual" });
  assert.equal(stale.status, "incomplete");
  assert.deepEqual(stale.warnings, ["unverified_source"]);
  assert.deepEqual(stale.hits.map(h => h.relativePath), [B]);
});

test("fallback excludes all FTS rows including literal misses before charging scan work", async t => {
  const { index } = await fixture(t, manuals);
  publishText(index, [["FOO", "foo", "foo\uE000"], ["other"]]);
  const scanned = [];
  const reader = {
    ...index,
    *scanCandidates(...args) {
      for (const row of index.scanCandidates(...args)) {
        scanned.push(row.pageId);
        yield row;
      }
    },
  };
  const result = await searchIndex(reader, { query: "foo" });
  assert.equal(result.status, "ok");
  assert.deepEqual(result.hits.map(h => h.page), [2, 3]);
  assert.equal(new Set(scanned).size, 4);
  assert.equal(scanned.length, 4);
});

test("the two passes share 32 MiB of UTF-8 scan work even on literal misses", async t => {
  const files = Array.from({ length: 4 }, (_, i) => ["trace/B/manual.pdf", `bytes-${i}.pdf`]);
  const { index } = await fixture(t, files);
  // 256 distinct 64 KiB pages per pass. FTS rows must not be charged twice.
  const fill = "\u3002".repeat(21844);
  const fts = Array(128).fill("FOO " + fill);
  const other = Array(128).fill("bar " + fill);
  assert.equal(Buffer.byteLength(fts[0]), 65536);
  assert.equal(Buffer.byteLength(other[0]), 65536);
  publishText(index, [fts, fts, other, other]);
  const noRead = async () => assert.fail("no exact source");
  assert.equal((await searchIndex(index, { query: "foo" }, noRead)).status, "no_matches");
  publishText(index, [fts, fts, other, [...other, "."]]);
  const over = await searchIndex(index, { query: "foo" }, noRead);
  assert.equal(over.status, "incomplete");
  assert.deepEqual(over.warnings, ["search_budget"]);
  assert.deepEqual(over.hits, []);
});

test("literal pages count once against 4M UTF-16 units even across both passes", async t => {
  const { index } = await fixture(t, manuals);
  const pages = Array(16).fill("C++" + ".".repeat(249997));
  const noRead = async () => assert.fail("decoys cannot reach verification");
  publishText(index, [pages, ["other"]]);
  assert.equal((await searchIndex(index, { query: "C" }, noRead)).status, "no_matches");
  publishText(index, [pages, ["C\uE000"]]);
  const over = await searchIndex(index, { query: "C" }, noRead);
  assert.equal(over.status, "incomplete");
  assert.deepEqual(over.warnings, ["search_budget"]);
  assert.deepEqual(over.hits, []);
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
  const raw = [...index.scanCandidates(generation + 1, '"foo"', "foo", null, null, 8)];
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

// Phase 03.2 experiment. The schema, matcher and search response are test-only.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { discoverPdfs } from "../dist/files/discovery.js";
import { readPdfCandidate } from "../dist/files/read-pdf.js";
import { extractPdfText } from "../dist/pdf/extract-text.js";
import { mapSearchRange, normalizeText } from "../dist/pdf/normalize-text.js";

const A = "A/manual.pdf";
const B = "B/manual.pdf";
const hash = value => createHash("sha256").update(value).digest("hex");

function openIndex(path) {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys=ON");
  return db;
}

function createIndex(path) {
  const db = openIndex(path);
  db.exec(
    "CREATE TABLE revision(value INTEGER); INSERT INTO revision VALUES(0);" +
    "CREATE TABLE docs(id INTEGER PRIMARY KEY, path TEXT UNIQUE, digest TEXT);" +
    "CREATE TABLE pages(id INTEGER PRIMARY KEY, doc INTEGER REFERENCES docs(id), page INTEGER, payload TEXT);" +
    "CREATE VIRTUAL TABLE terms USING fts5(body, tokenize='unicode61 remove_diacritics 0')",
  );
  return db;
}

function refresh(db, records, budget = Infinity) {
  const prepared = [];
  let used = 0;
  for (const record of records) {
    const payloads = record.pages.map(page => JSON.stringify(page));
    // Deterministic serialized byte accounting for this experiment only.
    const charge = Buffer.byteLength(JSON.stringify([record.path, record.digest, payloads]));
    if (used + charge > budget) return { status: "incomplete", prepared: prepared.length };
    used += charge;
    prepared.push({ ...record, payloads });
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec("DELETE FROM terms; DELETE FROM pages; DELETE FROM docs;");
    const insertDoc = db.prepare("INSERT INTO docs(path,digest) VALUES(?,?)");
    const insertPage = db.prepare("INSERT INTO pages(doc,page,payload) VALUES(?,?,?)");
    const insertTerm = db.prepare("INSERT INTO terms(rowid,body) VALUES(?,?)");
    for (const record of prepared) {
      const doc = insertDoc.run(record.path, record.digest).lastInsertRowid;
      for (const [i, page] of record.pages.entries()) {
        const id = insertPage.run(doc, page.page, record.payloads[i]).lastInsertRowid;
        if (page.searchText) insertTerm.run(id, page.searchText);
      }
    }
    db.exec("UPDATE revision SET value=value+1; COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { status: "ok", used };
}

// Only the agreed fixture forms are modeled. Unresolved compound forms and
// punctuation rules must be settled independently before production use.
function matches(text, query) {
  const tokens = [...text.matchAll(/v?[0-9]+(?:\.[0-9]+)+(?:[-+][\p{L}\p{N}.-]+)*|(?<![\p{L}\p{M}\p{N}_$])\.[\p{L}][\p{L}\p{M}\p{N}_$]*|[\p{L}\p{M}\p{N}_$]+(?:\+\+|#)?/gu)];
  const starts = new Set(tokens.map(m => m.index));
  const ends = new Set(tokens.map(m => m.index + m[0].length));
  const ranges = [];
  for (const start of starts) {
    const end = start + query.length;
    if (ends.has(end) && text.startsWith(query, start)) ranges.push({ start, end });
  }
  return ranges;
}

function candidates(db, query) {
  const phrase = '"' + query.replaceAll('"', '""') + '"';
  return db.prepare(
    "SELECT docs.path, docs.digest, pages.payload FROM terms JOIN pages ON pages.id=terms.rowid " +
    "JOIN docs ON docs.id=pages.doc WHERE terms MATCH ? ORDER BY bm25(terms), docs.path, pages.page",
  ).all(phrase).map(row => ({ ...row, page: JSON.parse(row.payload) }));
}

async function search(db, input, verify, limit = 10) {
  const { searchText: query } = normalizeText(input);
  const rows = candidates(db, query);
  const freshness = new Map();
  const hits = [];
  for (const row of rows) {
    const { path, digest, page } = row;
    for (const range of matches(page.searchText, query)) {
      if (!freshness.has(path)) {
        try {
          freshness.set(path, await verify(path) === digest);
        } catch {
          freshness.set(path, false);
        }
      }
      if (!freshness.get(path)) break;
      const match = mapSearchRange(page, range.start, range.end);
      const start = page.displayText.startsWith("😀 ") ? 3 : 0;
      const context = { start, end: page.displayText.length };
      hits.push({ path, page: page.page, match, context, excerpt: page.displayText.slice(start) });
      if (hits.length === limit) break;
    }
    if (hits.length === limit) break;
  }
  return { hits, status: [...freshness.values()].includes(false) ? "incomplete" : hits.length ? "ok" : "no_matches" };
}

async function pdfRecords(t, paths) {
  const dir = await mkdtemp(join(tmpdir(), "tracefolio-search-"));
  const root = join(await realpath(dir), "pdfs");
  const path = join(dir, "index.sqlite");
  const db = createIndex(path);
  t.after(async () => {
    db.close();
    await rm(dir, { recursive: true, force: true });
  });
  await mkdir(root);
  for (const relative of paths) {
    const [folder, name] = relative.split("/");
    await mkdir(join(root, folder), { recursive: true });
    const prefix = folder === "pdf" ? "" : "trace/";
    await copyFile(new URL("./fixtures/" + prefix + relative, import.meta.url), join(root, folder, name));
  }

  const discovered = new Map((await discoverPdfs(root)).map(candidate => [candidate.relativePath, candidate]));
  assert.deepEqual([...discovered.keys()].sort(), [...paths].sort());
  const records = [];
  for (const [relative, candidate] of discovered) {
    assert.equal(candidate.documentId, hash(JSON.stringify([root, relative])));
    const { bytes, contentDigest } = await readPdfCandidate(root, candidate);
    const result = await extractPdfText(bytes);
    assert.equal(result.status, "complete");
    records.push({ path: relative, digest: contentDigest, pages: result.pages });
  }
  refresh(db, records);
  const verify = async relative => (await readPdfCandidate(root, discovered.get(relative))).contentDigest;
  return { db, dir, path, root, records, verify };
}

function expected(path, page, value) {
  return {
    path, page, match: { start: 9, end: 18 }, context: { start: 3, end: 24 },
    excerpt: "Ayar: timeoutMs = " + value + ".",
  };
}

test("timeoutMs returns three exact physical pages with original UTF-16 ranges", async t => {
  const { db, records, verify } = await pdfRecords(t, [A, B]);
  assert.equal(records.find(r => r.path === A).digest, "e6411d498b8ed376e61e24583eb3dbcbf7f9e6667c075b94563fbe06ccdb1f5a");
  assert.equal(records.find(r => r.path === B).digest, "bce1391c27ade345ce831f2249dea33c499a47df8c35202bc0652106d05b731b");
  const result = await search(db, "timeoutMs", verify);
  assert.equal(result.status, "ok");
  assert.deepEqual(result.hits.sort((a,b) => a.path.localeCompare(b.path) || a.page-b.page),
    [expected(A, 2, 30), expected(A, 3, 60), expected(B, 2, 90)]);
});

for (const scenario of ["same-size edit", "deleted", "read error"]) {
  test(scenario + " excludes stale A and keeps B at limit one", async t => {
    const { db, root, verify } = await pdfRecords(t, [A, B]);
    assert.equal(candidates(db, "timeoutMs")[0].path, A);
    if (scenario === "same-size edit") {
      const file = join(root, A);
      const bytes = await readFile(file);
      const pos = bytes.indexOf("30.) Tj");
      assert.ok(pos >= 0);
      bytes[pos] = 52;
      await writeFile(file, bytes);
      assert.equal((await readFile(file)).length, bytes.length);
    }
    if (scenario === "deleted") await unlink(join(root, A));
    const checked = [];
    const result = await search(db, "timeoutMs", async relative => {
      checked.push(relative);
      if (relative === A && scenario === "read error") throw new Error("Injected read error");
      return verify(relative);
    }, 1);
    assert.deepEqual(checked, [A, B]);
    assert.deepEqual(result, { hits: [expected(B, 2, 90)], status: "incomplete" });
  });
}

test("real PDFs keep HTTP codes, version strings and full identifiers apart", async t => {
  const { db, verify } = await pdfRecords(t, ["pdf/pages.pdf", "pdf/versions.pdf"]);
  for (const [query, wanted] of [
    ["HTTP 404", [["pdf/pages.pdf", 1], ["pdf/versions.pdf", 1]]],
    ["HTTP 500", [["pdf/pages.pdf", 1], ["pdf/versions.pdf", 3]]],
    ["2.4", [["pdf/versions.pdf", 1]]],
    ["2.40", [["pdf/pages.pdf", 3], ["pdf/versions.pdf", 3]]],
    ["timeoutMs", []],
  ]) {
    const { hits } = await search(db, query, verify);
    assert.deepEqual(hits.map(hit => [hit.path, hit.page]).sort(), wanted, query);
  }
});

const pageRecord = (path, page, displayText) => ({
  path, digest: hash(displayText), pages: [{ page, displayText, ...normalizeText(displayText) }],
});

test("raw FTS5 candidates are filtered before evidence is returned", async t => {
  const db = createIndex(":memory:");
  t.after(() => db.close());
  const cases = [
    ["C", "C++ C# Cache", "(C)", 1],
    ["C++", "C C#","(C++)", 1],
    ["C#", "C C++","(C#)", 1],
    [".NET", "NET .NETCore","(.NET)", 1],
    ["HTTP status", "HTTP-status", "HTTP\nstatus 404", 0],
    ["2.4", "2.40 2.4.1 v2.4 2.4-beta 2.4+build 2 4","(2.4)", 1],
    ["2.4.1", "2.4 2.4.10 2.4.1-beta","2.4.1", 0],
    ["timeoutMs", "connectionTimeoutMs timeoutMsExtra TimeoutMs","timeoutMs = 30", 0],
    ["réseau", "reseau Réseau","re\u0301seau", 0],
  ];
  for (const [query, wrong, right, start] of cases) {
    const records = [pageRecord("wrong",1,wrong),pageRecord("right",2,right)];
    refresh(db, records);
    const raw = candidates(db, normalizeText(query).searchText).map(r => r.path);
    assert.ok(raw.includes("right"), "FTS missed " + query);
    if (["C", "2.4", "HTTP status"].includes(query)) assert.ok(raw.includes("wrong"));
    const { hits } = await search(db, query, async path => records.find(r => r.path === path).digest);
    const original = (query === "réseau" ? "re\u0301seau" : query);
    assert.deepEqual(hits, [{ path: "right", page: 2,
      match: { start, end: start + original.length },
      context: { start: 0, end: right.length }, excerpt: right }], query);
  }
  const mixed = pageRecord("mixed", 1, "C++ C");
  refresh(db, [mixed]);
  assert.deepEqual((await search(db,"C",async () => mixed.digest)).hits.map(h => h.match),
    [{ start: 4, end: 5 }]);

  const split = pageRecord("split", 1, "HTTP");
  split.pages.push(pageRecord("split", 2, "status 404").pages[0]);
  refresh(db, [split]);
  assert.deepEqual(await search(db, "HTTP status", async () => split.digest),
    { hits: [], status: "no_matches" });
});

test("preparation overflow preserves the entire prior published snapshot", async t => {
  const { db, path } = await pdfRecords(t, [A, B]);
  const staged = [pageRecord(A, 2, "replacement"), pageRecord(B, 2, "updated")];
  // On an independent database determine the exact serialized charge.
  const trial = createIndex(":memory:");
  t.after(() => trial.close());
  const { used } = refresh(trial, staged);
  const snapshot = handle => [
    ...["revision", "docs", "pages", "terms"].map(table =>
      handle.prepare("SELECT rowid, * FROM " + table + " ORDER BY rowid").all()),
    candidates(handle, "timeoutMs").map(r => [r.path, r.page.page]),
  ];
  const before = snapshot(db);
  assert.deepEqual(refresh(db, staged, used - 2), { status: "incomplete", prepared: 1 });
  assert.deepEqual(refresh(db, staged, used - 1), { status: "incomplete", prepared: 1 });
  const reopened = openIndex(path);
  try {
    assert.deepEqual(snapshot(reopened), before);
  } finally {
    reopened.close();
  }
  assert.deepEqual(refresh(db, staged, used), { status: "ok", used });
  assert.deepEqual(candidates(db, "timeoutMs"), []);
  assert.deepEqual(candidates(db, "replacement").map(r => r.path), [A]);
  assert.deepEqual(candidates(db, "updated").map(r => r.path), [B]);
  assert.equal(db.prepare("SELECT value FROM revision").get().value, 2);
});

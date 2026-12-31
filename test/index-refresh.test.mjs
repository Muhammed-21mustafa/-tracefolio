import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, open, utimes, readFile, realpath, rename, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { discoverPdfs } from "../dist/files/discovery.js";
import { readPdfCandidate } from "../dist/files/read-pdf.js";
import { openIndex } from "../dist/index/storage.js";
import { refreshIndex } from "../dist/index/refresh.js";
import { mapSearchRange } from "../dist/pdf/normalize-text.js";
import { ownFixture } from "./private-fixture.mjs";

const A = "A/manual.pdf";
const B = "B/manual.pdf";
const ORIGINAL_A = "e6411d498b8ed376e61e24583eb3dbcbf7f9e6667c075b94563fbe06ccdb1f5a";
const options = { preparationBytes: 100_000 };

async function fixture(t) {
  const dir = await realpath(await mkdtemp(join(process.platform === "win32" ? process.env.LOCALAPPDATA : tmpdir(), "tracefolio-index-")));
  let index;
  t.after(async () => {
    index?.close();
    await rm(dir, { recursive: true, force: true });
  });
  const root = join(dir, "pdfs");
  const store = join(dir, "store");
  const path = join(store, "index.sqlite");
  await mkdir(store, { mode: 0o700 });
  ownFixture(store);
  await mkdir(join(root, "A"), { recursive: true });
  await mkdir(join(root, "B"));
  for (const filename of [A, B]) {
    await copyFile(new URL(`./fixtures/trace/${filename}`, import.meta.url), join(root, filename));
  }
  index = await openIndex(path, root);
  return { root, path, get index() { return index; }, async reopen() {
    const next = await openIndex(path, root);
    index.close();
    index = next;
  } };
}

function inspect(path, read) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return read(db);
  } finally {
    db.close();
  }
}

function evidence(path, term) {
  return inspect(path, db => db.prepare(
    "SELECT relative_path, physical_page, display_text FROM page_fts " +
    "JOIN pages ON page_id=page_fts.rowid JOIN documents USING(document_id) " +
    "WHERE page_fts MATCH ? ORDER BY relative_path, physical_page",
  ).all(term).map(row => [row.relative_path, row.physical_page, row.display_text]));
}

function dump(path) {
  return inspect(path, db => ["index_meta", "documents", "pages", "page_fts"].map(table =>
    db.prepare(`SELECT rowid, * FROM ${table} ORDER BY rowid`).all()));
}

async function editA(root) {
  const path = join(root, A);
  const bytes = await readFile(path);
  const offset = bytes.indexOf("30.) Tj");
  assert.ok(offset >= 0);
  bytes[offset] = "4".charCodeAt(0);
  await writeFile(path, bytes);
}

test("publishes physical pages, full text and source spans from the same guarded read", async t => {
  const state = await fixture(t);
  assert.deepEqual(state.index.snapshot(), {
    generation: 0, completedAt: null, coverage: { complete: 0, partial: 0, failed: 0 }, documents: [],
  });
  const readPaths = [];
  const result = await refreshIndex(state.index, { ...options, async read(root, candidate) {
    readPaths.push(candidate.relativePath);
    const source = await readPdfCandidate(root, candidate);
    if (candidate.relativePath === A) await editA(root);
    return source;
  } });
  assert.deepEqual(readPaths.sort(), [A, B]);
  assert.equal(result.status, "ok");
  assert.deepEqual(result.coverage, { complete: 2, partial: 0, failed: 0 });
  await state.reopen();
  const snapshot = state.index.snapshot();
  assert.equal(snapshot.generation, 1);
  assert.equal(snapshot.completedAt, result.completedAt);
  assert.equal(new Date(snapshot.completedAt).toISOString(), snapshot.completedAt);
  assert.deepEqual(snapshot.coverage, result.coverage);
  const [a,b] = snapshot.documents;
  assert.notEqual(a.documentId,b.documentId);
  assert.equal(a.digest, ORIGINAL_A);
  assert.equal(a.pageCount, 3);
  assert.equal(b.pageCount, 2);

  const pages = inspect(state.path, db => db.prepare(
    "SELECT physical_page, status, display_text, search_text, source_spans FROM pages " +
    "WHERE document_id=? ORDER BY physical_page",
  ).all(a.documentId));
  assert.deepEqual(pages.map(row => [row.physical_page,row.status,row.display_text,row.search_text]), [
    [1,"no_extractable_text","",""],
    [2,"text","😀 Ayar: timeoutMs = 30.","😀 Ayar: timeoutMs = 30."],
    [3,"text","😀 Ayar: timeoutMs = 60.","😀 Ayar: timeoutMs = 60."],
  ]);
  assert.deepEqual(JSON.parse(pages[0].source_spans), []);
  assert.deepEqual(mapSearchRange({
    searchText: pages[1].search_text, searchSpans: JSON.parse(pages[1].source_spans),
  }, 9, 18), { start: 9, end: 18 });
  assert.deepEqual(evidence(state.path,"timeoutMs"), [
    [A,2,"😀 Ayar: timeoutMs = 30."],[A,3,"😀 Ayar: timeoutMs = 60."],[B,2,"😀 Ayar: timeoutMs = 90."],
  ]);
});

test("refresh updates same-size replacements, reuses unchanged text and removes deleted PDFs", async t => {
  const state = await fixture(t);
  await refreshIndex(state.index, options);
  const [original] = state.index.snapshot().documents;
  await editA(state.root);
  const updated = await refreshIndex(state.index, options);
  assert.equal(updated.unchanged, 1);
  const [edited] = state.index.snapshot().documents;
  assert.equal(edited.documentId, original.documentId);
  assert.notEqual(edited.digest, original.digest);
  assert.deepEqual(evidence(state.path, "40"), [[A,2,"😀 Ayar: timeoutMs = 40."]]);
  assert.deepEqual(evidence(state.path, "30"), []);

  await unlink(join(state.root, A));
  const deleted = await refreshIndex(state.index, options);
  assert.equal(deleted.removed, 1);
  await state.reopen();
  assert.deepEqual(state.index.snapshot().documents.map(doc => doc.relativePath), [B]);
  assert.deepEqual(evidence(state.path, "timeoutMs"), [[B,2,"😀 Ayar: timeoutMs = 90."]]);
});

for (const persistent of [false, true]) {
  test(`refresh retries a changing source once (persistent=${persistent})`, async t => {
    const state = await fixture(t);
    await refreshIndex(state.index, options);
    const path = join(state.root, A);
    const probe = await open(path);
    const prototype = Object.getPrototypeOf(probe);
    await probe.close();
    const original = prototype.read;
    let attempts = 0;
    let mutate = false;
    t.mock.method(prototype, "read", async function (...args) {
      if (mutate) {
        mutate = false;
        await utimes(path, 1, attempts);
      }
      return original.apply(this, args);
    });
    const result = await refreshIndex(state.index, { ...options, async read(root, candidate) {
      if (candidate.relativePath === A) {
        attempts++;
        if (attempts === 2) await editA(root);
        mutate = persistent || attempts === 1;
      }
      return readPdfCandidate(root, candidate);
    } });
    assert.equal(attempts, 2);
    assert.equal(result.published, true);
    assert.equal(result.unchanged, 1);
    const [a] = state.index.snapshot().documents;
    assert.equal(a.reason, persistent ? "source_changed" : null);
    assert.equal(result.status, persistent ? "incomplete" : "ok");
    assert.deepEqual(evidence(state.path, "30"), []);
    assert.deepEqual(evidence(state.path, "40"), persistent ? [] : [[A,2,"😀 Ayar: timeoutMs = 40."]]);
    assert.equal(a.digest, persistent ? null : (await readPdfCandidate(state.root, a)).contentDigest);
  });
}

for (const kind of ["EACCES", "EPERM", "ENOENT", "encrypted"]) {
  test(`${kind} replacement publishes failure coverage and drops A's old FTS and pages`, async t => {
    const state = await fixture(t);
    await refreshIndex(state.index, options);
    if (kind === "encrypted") {
      await copyFile(new URL("./fixtures/pdf/locked.pdf", import.meta.url), join(state.root,A));
    }
    const result = await refreshIndex(state.index, { ...options, async read(root, candidate) {
      if (candidate.relativePath === A) {
        if (kind === "ENOENT") await unlink(join(root, A));
        if (kind === "EACCES" || kind === "EPERM") {
          throw Object.assign(new Error("Injected read denial"), { code: kind, path: join(root, A) });
        }
      }
      return readPdfCandidate(root,candidate);
    } });
    assert.equal(result.status, "incomplete");
    assert.equal(result.published, true);
    assert.deepEqual(result.coverage, { complete: 1, partial: 0, failed: 1 });
    await state.reopen();
    const snapshot = state.index.snapshot();
    assert.equal(snapshot.generation, 2);
    assert.equal(snapshot.completedAt, result.completedAt);
    assert.deepEqual(snapshot.coverage, { complete: 1, partial: 0, failed: 1 });
    const [failed] = snapshot.documents;
    assert.equal(failed.status, "failed");
    assert.equal(failed.reason, {
      encrypted: "encrypted_pdf", ENOENT: "source_missing", EACCES: "read_failed", EPERM: "read_failed",
    }[kind]);
    assert.equal(failed.pageCount, null);
    assert.equal(inspect(state.path, db =>
      db.prepare("SELECT count(*) AS count FROM pages WHERE document_id=?").get(failed.documentId).count), 0);
    assert.equal(inspect(state.path, db =>
      db.prepare("SELECT count(*) AS count FROM page_fts").get().count), 1);
    assert.deepEqual(evidence(state.path, "timeoutMs"), [[B,2,"😀 Ayar: timeoutMs = 90."]]);
  });
}

test("an incomplete real discovery scan does not publish an edit or infer deletions", async t => {
  const state = await fixture(t);
  await refreshIndex(state.index, options);
  const before = dump(state.path);
  await editA(state.root);
  await unlink(join(state.root,B));
  // Sixty-five short components trigger discovery's depth bound.
  await mkdir(join(state.root,...Array(65).fill("d")), { recursive: true });
  await assert.rejects(refreshIndex(state.index, options), /depth limit/);
  await state.reopen();
  assert.deepEqual(dump(state.path), before);
});

for (const failure of [
  new TypeError("unexpected reader bug"),
  Object.assign(new Error("descriptor limit"), { code: "EMFILE" }),
  Object.assign(new Error("forged internal code"), { code: "source_changed" }),
  Object.assign(new TypeError("reader bug with file error code"), { code: "EACCES" }),
]) {
  test(`unexpected ${failure.name} ${failure.message} aborts after preparing A`, async t => {
    const state = await fixture(t);
    await refreshIndex(state.index, options);
    const before = dump(state.path);
    const snapshot = state.index.snapshot();
    await editA(state.root);
    const reads = [];
    await assert.rejects(refreshIndex(state.index, { ...options, async discover(root) {
      return (await discoverPdfs(root)).sort((a, b) => a.relativePath.localeCompare(b.relativePath));
    }, async read(root, candidate) {
      reads.push(candidate.relativePath);
      if (candidate.relativePath === B) throw failure;
      return readPdfCandidate(root, candidate);
    } }), error => error === failure);
    assert.deepEqual(reads, [A, B]);
    await state.reopen();
    assert.deepEqual(state.index.snapshot(), snapshot);
    assert.deepEqual(dump(state.path), before);
  });
}

test("replacing the root after discovery is not treated as a missing PDF", async t => {
  const state = await fixture(t);
  await refreshIndex(state.index, options);
  const before = dump(state.path);
  await assert.rejects(refreshIndex(state.index, { ...options, async read(root, candidate) {
    await rename(root, `${root}-previous`);
    await mkdir(root);
    return readPdfCandidate(root, candidate);
  } }), /Index root changed/);
  await state.reopen();
  assert.deepEqual(dump(state.path), before);
});

test("exact preparation budget publishes and one byte less leaves the snapshot unchanged", async t => {
  const calibration = await fixture(t);
  const state = await fixture(t);
  await refreshIndex(calibration.index, options);
  await refreshIndex(state.index, options);
  for (const {root} of [calibration,state]) {
    await editA(root);
    await unlink(join(root,B));
  }
  const { preparationBytes } = await refreshIndex(calibration.index, options);
  assert.ok(Number.isSafeInteger(preparationBytes));
  const before = dump(state.path);
  assert.deepEqual(await refreshIndex(state.index, { preparationBytes: preparationBytes-1 }),
    { status: "incomplete", reason: "preparation_budget", published: false });
  await state.reopen();
  assert.deepEqual(dump(state.path), before);
  const exact = await refreshIndex(state.index, { preparationBytes });
  assert.equal(exact.published, true);
  assert.equal(exact.preparationBytes, preparationBytes);
  assert.equal(exact.generation, 2);
  assert.deepEqual(evidence(state.path, "40"), [[A,2,"😀 Ayar: timeoutMs = 40."]]);
  assert.deepEqual(evidence(state.path, "90"), []);
});

test("a competing refresh can publish during preparation and stale preparation loses", async t => {
  const state = await fixture(t);
  await refreshIndex(state.index, options);
  const peer = await openIndex(state.path,state.root);
  try {
    let winner;
    const stale = await refreshIndex(state.index, { ...options, async read(root,candidate) {
      const source = await readPdfCandidate(root,candidate);
      if (!winner) {
        await editA(root);
        winner = await refreshIndex(peer,options);
      }
      return source;
    } });
    assert.equal(winner.generation, 2);
    assert.deepEqual(stale, { status: "conflict", published: false });
    assert.equal(state.index.snapshot().generation, 2);
    assert.deepEqual(evidence(state.path, "40"), [[A,2,"😀 Ayar: timeoutMs = 40."]]);
  } finally {
    peer.close();
  }
});

test("a forced page insert failure rolls back removals, replacements, FTS and generation", async t => {
  const state = await fixture(t);
  await refreshIndex(state.index, options);
  const before = dump(state.path);
  await editA(state.root);
  await unlink(join(state.root,B));
  const fault = new DatabaseSync(state.path);
  try {
    fault.exec("CREATE TRIGGER reject_second_page BEFORE INSERT ON pages WHEN new.physical_page=2 " +
      "BEGIN SELECT RAISE(ABORT, 'injected publication error'); END;");
  } finally {
    fault.close();
  }
  await assert.rejects(refreshIndex(state.index, options), /injected publication error/);
  await state.reopen();
  assert.deepEqual(dump(state.path), before);
});

test("index open rejects a mismatched root and a path inside the PDF root", async t => {
  const state = await fixture(t);
  await assert.rejects(openIndex(state.path, join(state.root, "A")), /root mismatch/);
  await assert.rejects(openIndex(join(state.root, "index.sqlite"), state.root), /outside the PDF root/);
});

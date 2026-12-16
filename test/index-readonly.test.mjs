import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmod, copyFile, link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { readPdfCandidate } from "../dist/files/read-pdf.js";
import { indexLocation } from "../dist/index/location.js";
import { refreshIndex } from "../dist/index/refresh.js";
import { openRootIndex, openRootIndexReadOnly } from "../dist/index/storage.js";
import { searchIndex } from "../dist/search/search.js";
import { ownFixture } from "./private-fixture.mjs";

async function fixture(t) {
  const key = process.platform === "win32" ? "LOCALAPPDATA" : process.platform === "darwin" ? "HOME" : "XDG_DATA_HOME";
  const previous = process.env[key];
  const base = process.platform === "win32" ? previous : tmpdir();
  const dir = await realpath(await mkdtemp(join(base, "tracefolio-reader-")));
  process.env[key] = dir;
  t.after(async () => {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
    await rm(dir, { recursive: true, force: true });
  });
  const root = join(dir, "pdfs");
  await mkdir(root);
  const location = await indexLocation(root);
  assert.ok(location.app.startsWith(dir + sep));
  const read = () => openRootIndexReadOnly(root);
  const files = async () => {
    const parent = dirname(location.path);
    return Promise.all((await readdir(parent)).sort().map(async name => {
      const file = join(parent, name);
      return [name, (await lstat(file, { bigint: true })).mtimeNs, await readFile(file)];
    }));
  };
  const reject = async code => {
    const before = await files();
    await assert.rejects(read(), { code });
    assert.deepEqual(await files(), before);
  };
  return { ...location, read, files, reject };
}

test("missing stores stay missing, empty and malformed databases stay untouched", async t => {
  const { root, app, path, read, reject } = await fixture(t);
  await assert.rejects(read(), { code: "INDEX_MISSING" });
  await assert.rejects(lstat(app), { code: "ENOENT" });
  (await openRootIndex(root)).close();
  await reject("INDEX_UNPUBLISHED");
  await unlink(path);
  await reject("INDEX_MISSING");
  await writeFile(path, "", { mode: 0o600 });
  ownFixture(path);
  await reject("INDEX_CORRUPT");
  await writeFile(path, Buffer.alloc(512, 42));
  await reject("INDEX_CORRUPT");
});

test("reader searches physical pages, exposes no writer, and SQLite itself rejects writes", async t => {
  const { root, path, read, files } = await fixture(t);
  const pdf = join(root, "manual.pdf");
  await copyFile(new URL("./fixtures/pdf/version-prefixes.pdf", import.meta.url), pdf);
  const writer = await openRootIndex(root);
  try {
    assert.equal((await refreshIndex(writer, { preparationBytes: 100000 })).published, true);
  } finally { writer.close(); }
  const before = await files();
  // Probe the actual connection, with the extra query-only guard temporarily disabled.
  const original = DatabaseSync.prototype.prepare;
  let checked = false;
  const probe = t.mock.method(DatabaseSync.prototype, "prepare", function(sql) {
    if (!checked) {
      checked = true;
      assert.equal(original.call(this, "PRAGMA query_only").get().query_only, 1);
      this.exec("PRAGMA query_only=OFF");
      assert.throws(() => this.exec("UPDATE index_meta SET id=id WHERE 0"), { errcode: 8 });
      this.exec("PRAGMA query_only=ON");
    }
    return original.call(this, sql);
  });
  const reader = await read();
  probe.mock.restore();
  try {
    assert.equal(checked, true);
    assert.equal("publish" in reader, false);
    const result = await searchIndex(reader, { query: "v2.4" });
    assert.equal(result.status, "ok");
    assert.deepEqual(result.hits.map(h => [h.document, h.page]), [["manual.pdf", 2], ["manual.pdf", 3]]);
    await unlink(pdf);
    const stale = await searchIndex(reader, { query: "v2.4" });
    assert.equal(stale.status, "incomplete");
    assert.deepEqual(stale.hits, []);
    assert.ok(stale.warnings.includes("unverified_source"));
  } finally { reader.close(); }
  assert.deepEqual(await files(), before);
  await link(path, join(root, "alias"));
  await assert.rejects(read(), /Unsafe index file/);
});

test("root, projection, schema, application and missing FTS table are checked without repair", async t => {
  const { root, path, reject } = await fixture(t);
  (await openRootIndex(root)).close();
  const baseline = await readFile(path);
  for (const [sql, code] of [
    ["UPDATE index_meta SET root='other'", "INDEX_ROOT_MISMATCH"],
    ["UPDATE index_meta SET projection=99", "INDEX_INCOMPATIBLE"],
    ["PRAGMA user_version=99", "INDEX_INCOMPATIBLE"],
    ["PRAGMA application_id=123", "INDEX_INCOMPATIBLE"],
    ["DROP TABLE page_fts", "INDEX_CORRUPT"],
    ["DROP TABLE index_meta", "INDEX_CORRUPT"],
    ["UPDATE index_meta SET generation=1", "INDEX_CORRUPT"],
    ["DELETE FROM index_meta", "INDEX_CORRUPT"],
  ]) {
    await writeFile(path, baseline);
    const db = new DatabaseSync(path);
    try { db.exec(sql); } finally { db.close(); }
    await reject(code);
  }
});

test("reader enforces directory and database permissions before trusting the index", async t => {
  const { root, path, app, read, files } = await fixture(t);
  await mkdir(dirname(app), { recursive: true, mode: 0o700 });
  await symlink(root, app, process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(read(), /Unsafe index directory/);
  await unlink(app);
  (await openRootIndex(root)).close();
  const before = await files();
  if (process.platform === "win32") {
    execFileSync(join(process.env.SystemRoot, "System32", "icacls.exe"), [path, "/grant", "*S-1-1-0:R"]);
    await assert.rejects(read(), { code: "INDEX_ACL_UNTRUSTED_GRANT" });
  } else {
    await chmod(path, 0o644);
    await assert.rejects(read(), /Unsafe index permissions/);
  }
  assert.deepEqual(await files(), before);
});

test("reader detects publication by a separate writer during source verification", async t => {
  const { root, read } = await fixture(t);
  await copyFile(new URL("./fixtures/pdf/version-prefixes.pdf", import.meta.url), join(root, "manual.pdf"));
  const writer = await openRootIndex(root);
  const options = { preparationBytes: 100000 };
  try {
    assert.equal((await refreshIndex(writer, options)).generation, 1);
    const reader = await read();
    try {
      await assert.rejects(searchIndex(reader, { query: "v2.4" }, async (dir, candidate) => {
        assert.equal((await refreshIndex(writer, options)).generation, 2);
        return readPdfCandidate(dir, candidate);
      }), /Index changed during search/);
      assert.equal((await searchIndex(reader, { query: "v2.4" })).generation, 2);
    } finally { reader.close(); }
  } finally { writer.close(); }
});

test("WAL headers and sidecars are refused before SQLite can create or remove files", async t => {
  const { root, path, reject } = await fixture(t);
  (await openRootIndex(root)).close();
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    await writeFile(path + suffix, "keep", { mode: 0o600 });
    ownFixture(path + suffix);
    await reject("INDEX_UNAVAILABLE");
    await unlink(path + suffix);
  }
  const db = new DatabaseSync(path);
  try { assert.equal(db.prepare("PRAGMA journal_mode=WAL").get().journal_mode, "wal"); }
  finally { db.close(); }
  assert.deepEqual(await readdir(dirname(path)), ["index.sqlite"]);
  assert.equal((await readFile(path))[18], 2);
  await reject("INDEX_UNAVAILABLE");
});

test("an interrupted writer leaves recovery to the writer, never to search", async t => {
  const { root, path, reject } = await fixture(t);
  (await openRootIndex(root)).close();
  const baseline = await readFile(path);
  const crash = spawnSync(process.execPath, ["-e", `
    const db = new (require('node:sqlite').DatabaseSync)(process.argv[1]);
    db.exec("PRAGMA cache_size=5; PRAGMA cache_spill=ON; BEGIN IMMEDIATE; UPDATE index_meta SET root='unfinished'; CREATE TABLE spill(data BLOB); INSERT INTO spill VALUES(zeroblob(1048576))");
    process.kill(process.pid, "SIGKILL");
  `, path], { timeout: 15000, windowsHide: true });
  assert.ifError(crash.error);
  assert.notEqual(crash.status, 0);
  const journal = path + "-journal";
  assert.equal((await readFile(journal)).subarray(0, 8).toString("hex"), "d9d505f920a163d7");
  assert.ok(!(await readFile(path)).equals(baseline));
  ownFixture(journal);
  await reject("INDEX_UNAVAILABLE");
  (await openRootIndex(root)).close();
  await assert.rejects(lstat(journal), { code: "ENOENT" });
  assert.deepEqual(await readFile(path), baseline);
});

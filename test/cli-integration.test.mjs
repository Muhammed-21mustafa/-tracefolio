import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, link, mkdir, mkdtemp, readFile, realpath, rm, stat, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { terminalText } from "../dist/cli/output.js";
import { indexLocation } from "../dist/index/location.js";

const entry = fileURLToPath(new URL("../dist/cli/main.js", import.meta.url));
const key = process.platform === "win32" ? "LOCALAPPDATA" : process.platform === "darwin" ? "HOME" : "XDG_DATA_HOME";
const folder = "Teknik Belgeler ıŞ";
const A = "A/manual.pdf";
const B = "B/manual.pdf";

async function fixture(t) {
  const previous = process.env[key];
  const home = await realpath(await mkdtemp(join(process.platform === "win32" ? previous : tmpdir(), "tracefolio-cli-")));
  process.env[key] = home;
  t.after(async () => {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
    await rm(home, { recursive: true, force: true, maxRetries: 3 });
  });
  const root = join(home, folder);
  await mkdir(root);
  for (const sub of ["A", "B"]) await mkdir(join(root, sub));
  const { path } = await indexLocation(root);
  function run(code, ...args) {
    const result = spawnSync(process.execPath, [entry, ...args], { cwd: home, encoding: "utf8", timeout: 120000 });
    assert.ifError(result.error);
    assert.equal(result.status, code, result.stderr + result.stdout);
    return result;
  }
  const copy = (source, name) => copyFile(new URL(`./fixtures/${source}`, import.meta.url), join(root, name));
  return { root, path, home, copy, run,
    index: (code=0) => run(code, "index", folder),
    search: (code=0, query="timeoutMs") => run(code, "search", root, query) };
}

test("CLI rejects ambiguous input before opening a store and escapes terminal fields", async t => {
  const { run, path } = await fixture(t);
  for (const args of [["index"], ["index", folder, "extra"], ["index", "alias/../docs"],
    ["search", folder], ["search", folder, " "], ["search", folder, "(timeoutMs)"],
    ["search", folder, "word", "extra"], ["search", folder, "x".repeat(513)]]) {
    assert.equal(run(2, ...args).stdout, "");
  }
  assert.equal(terminalText("İ😀\nA\tB"), "İ😀 A B");
  assert.doesNotMatch(terminalText("\x1b[2J\r\x07\u009b\u202e\u2028"), /[\p{Cc}\p{Bidi_Control}\p{Zl}]/u);
  await assert.rejects(stat(path), { code: "ENOENT" });
});

test("new processes search a persistent read-only index and reject stale evidence", async t => {
  const { search, index, root, path, copy } = await fixture(t);
  assert.match(search(1).stderr, /No index found/);
  await assert.rejects(stat(path), {code:"ENOENT"});
  assert.match(index().stdout, /PDFs found: 0/);
  assert.match(search().stdout, /No verified matches/);
  await copy("trace/A/manual.pdf", A);
  await copy("trace/B/manual.pdf", B);
  assert.match(index().stdout, /Complete: 2/);
  assert.match(index().stdout, /Unchanged: 2/);
  const bytes = await readFile(path);
  const timestamp = (await stat(path,{bigint:true})).mtimeNs;
  const hits = search().stdout;
  assert.match(hits, /A\/manual.pdf \| PDF page 2\s+😀 Ayar: timeoutMs = 30\./);
  assert.match(hits, /A\/manual.pdf \| PDF page 3\s+😀 Ayar: timeoutMs = 60\./);
  assert.match(hits, /B\/manual.pdf \| PDF page 2\s+😀 Ayar: timeoutMs = 90\./);
  assert.deepEqual(await readFile(path), bytes);
  assert.equal((await stat(path,{bigint:true})).mtimeNs,timestamp);
  await copy("trace/B/manual.pdf", A);
  const changed = search(3);
  assert.match(changed.stderr,/excluded/);
  assert.doesNotMatch(changed.stdout,/A\/manual/);
  assert.match(changed.stdout,/B\/manual/);
  assert.match(index().stdout,/Unchanged: 1/);
  assert.match(search().stdout,/A\/manual.pdf \| PDF page 2\s+😀 Ayar: timeoutMs = 90/);
  await unlink(join(root,B));
  assert.doesNotMatch(search(3).stdout,/B\/manual/);
  assert.match(index().stdout,/Removed: 1/);
  assert.doesNotMatch(search().stdout,/B\/manual/);
});

test("partial coverage keeps verified hits, sanitizes names and never promises absence", async t => {
  const {copy, index, search} = await fixture(t);
  await copy("trace/A/manual.pdf", "Örnek\u202e.pdf");
  await copy("pdf/locked.pdf","locked.pdf");
  const partial = index(3);
  assert.match(partial.stdout,/Failed: 1/);
  assert.match(partial.stderr,/password protected/);
  const hits = search(3);
  assert.match(hits.stdout,/Örnek�\.pdf/);
  assert.doesNotMatch(hits.stdout,/\u202e/u);
  assert.match(hits.stderr,/could not be indexed/);
  assert.doesNotMatch(search(3,"missing").stdout,/No verified matches/);
});

test("complete literal miss and 64 MiB preparation overflow are reported without partial publication", async t => {
  const {copy, index, search, path} = await fixture(t);
  for (let i=0;i<8;i++) await copy("pdf/search-terms.pdf", `terms-${i}.pdf`);
  index();
  const miss = search(0,"missing");
  assert.doesNotMatch(miss.stderr,/Search limit reached/);
  assert.match(miss.stdout,/No verified matches/);
  assert.match(search().stdout,/Additional matches may exist/);
  const before = await readFile(path);
  // Each copy contains at least 601 mapping spans charged at 384 bytes each.
  for (let i=8;i<300;i++) await copy("pdf/search-terms.pdf", `terms-${i}.pdf`);
  const refused = index(3);
  assert.match(refused.stderr,/64 MiB/);
  assert.doesNotMatch(refused.stdout,/Index ready/);
  assert.deepEqual(await readFile(path),before);
  assert.match(search().stdout,/Verified results shown: 5/);
});

test("unsafe and corrupted index files are refused without replacement", async t => {
  const {index, search, home, path} = await fixture(t);
  index();
  const alias = join(home,"alias.sqlite");
  await link(path,alias);
  const original = await readFile(path);
  search(1);
  index(1);
  assert.deepEqual(await readFile(alias),original);
  await unlink(alias);
  const bad = Buffer.alloc(1024,42);
  await writeFile(path,bad);
  assert.match(search(1).stderr,/damaged/);
  index(1);
  assert.deepEqual(await readFile(path),bad);
});

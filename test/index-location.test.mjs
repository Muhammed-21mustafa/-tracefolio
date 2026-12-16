import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, lstat, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import test from "node:test";
import { checkSeparation, indexLocation, userDataDirectory } from "../dist/index/location.js";

test("uses per-user paths and rejects unsafe local bases without using cwd", () => {
  const windows = local => userDataDirectory("win32", "", { LOCALAPPDATA: local });
  assert.equal(windows("D:\\Kişisel Veri"), "D:\\Kişisel Veri");
  for (const input of [undefined, "", "X:local", "\\\\server\\share", "C:\\A\\..\\B", "C:\\data:stream"]) {
    assert.throws(() => windows(input));
  }
  assert.equal(userDataDirectory("darwin", "/Users/Zoë", {}), "/Users/Zoë/Library/Application Support");
  assert.equal(userDataDirectory("linux", "/home/u", { XDG_DATA_HOME: "/data" }), "/data");
  for (const xdg of ["", undefined, "relative"]) {
    assert.equal(userDataDirectory("linux", "/home/u", { XDG_DATA_HOME: xdg }), "/home/u/.local/share");
  }
  assert.throws(() => userDataDirectory("linux", "", {}));
});

async function fixture(t) {
  const base = process.platform === "win32" ? process.env.LOCALAPPDATA : tmpdir();
  const dir = await realpath(await mkdtemp(join(base, "tracefolio-loc-")));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "İş belgeleri");
  await mkdir(root);
  return { dir, root: await realpath(root) };
}

test("hashes canonical paths, distinguishes siblings and rejects both containment directions", async t => {
  const { root, dir } = await fixture(t);
  const sibling = `${root}-old`;
  await mkdir(sibling);
  const first = await indexLocation(root);
  const hash = createHash("sha256").update(root).digest("hex");
  assert.equal(first.path, join(first.app, "indexes", hash, "index.sqlite"));
  assert.deepEqual(await indexLocation(`${root}${sep}.${sep}`), first);
  assert.notEqual((await indexLocation(sibling)).path, first.path);
  checkSeparation(root, sibling);
  for (const [a, b] of [[root, root], [dir, root], [root, dir]]) {
    assert.throws(() => checkSeparation(a, b), /outside/);
  }
  if (process.platform === "win32") checkSeparation("C:\\docs", "D:\\docs");
});

test("a second process in a different cwd finds the published PDF without reindexing", async t => {
  const { dir, root } = await fixture(t);
  await copyFile(new URL("./fixtures/pdf/version-prefixes.pdf", import.meta.url), join(root, "manual.pdf"));
  const data = join(dir, "Veri & Özel");
  await mkdir(data);
  const base = new URL("../dist/", import.meta.url).href;
  const child = `
    const { openRootIndex, openRootIndexReadOnly } = await import(process.env.BASE + 'index/storage.js');
    const { indexLocation } = await import(process.env.BASE + 'index/location.js');
    const { path } = await indexLocation(process.env.ROOT);
    const index = await (process.env.WRITE === 'yes' ? openRootIndex : openRootIndexReadOnly)(process.env.ROOT);
    try {
      if (process.env.WRITE === 'yes') {
        const { refreshIndex } = await import(process.env.BASE + 'index/refresh.js');
        const result = await refreshIndex(index, { preparationBytes: 100000 });
        if (!result.published) throw Error('publication failed');
      }
      const { searchIndex } = await import(process.env.BASE + 'search/search.js');
      const { hits } = await searchIndex(index, { query: 'v2.4' });
      console.log(JSON.stringify([path, index.searchMetadata().generation, hits.map(h => [h.document,h.page])]));
    } finally { index.close(); }
  `;
  function run(cwd, write, target) {
    return JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", child], {
      cwd, encoding: "utf8", timeout: 60000, stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, HOME: target, XDG_DATA_HOME: target, LOCALAPPDATA: target,
        ROOT: root, BASE: base, WRITE: write },
    }));
  }
  const app = process.platform === "linux" ? "tracefolio" : "Tracefolio";
  const store = path => join(userDataDirectory(process.platform, path, { LOCALAPPDATA: path, XDG_DATA_HOME: path }), app);
  assert.throws(() => run(dir, "yes", root), /outside the PDF root/);
  await assert.rejects(lstat(store(root)), { code: "ENOENT" });
  const written = run(dir, "yes", data);
  const hash = createHash("sha256").update(root).digest("hex");
  assert.deepEqual(written, [join(store(data), "indexes", hash, "index.sqlite"), 1,
    [["manual.pdf", 2], ["manual.pdf", 3]]]);
  assert.deepEqual(run(root, "no", data), written);
});

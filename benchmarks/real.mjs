import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, realpath, rm, stat } from "node:fs/promises";
import os from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { indexLocation } from "../dist/index/location.js";
import { refreshIndex } from "../dist/index/refresh.js";
import { openRootIndex, openRootIndexReadOnly } from "../dist/index/storage.js";
import { searchIndex } from "../dist/search/search.js";

const manifest = JSON.parse(readFileSync(new URL("./real-sources.json", import.meta.url)));
const hash = file => createHash("sha256").update(readFileSync(file)).digest("hex");
const key = process.platform === "win32" ? "LOCALAPPDATA" : process.platform === "darwin" ? "HOME" : "XDG_DATA_HOME";
const now = () => performance.now();
const emit = value => console.log(JSON.stringify(value));
const mib = 1024 ** 2;

async function worker({ root, phase, count, start, ceiling }) {
  const searching = phase === "search";
  const t = now();
  const db = await (searching ? openRootIndexReadOnly : openRootIndex)(root);
  const m = { openMs: now() - t };
  try {
    if (searching) {
      async function run(query) {
        const begin = now();
        const result = await searchIndex(db, { query });
        const ms = now() - begin;
        if (query === "ArrayStack") {
          assert.equal(result.status, "ok");
          assert.equal(result.hits.length, 5);
          assert.ok(result.hits.every(h => h.excerpt.includes(query)));
        } else {
          assert.equal(result.hits.length, 0);
          assert.equal(result.status, "incomplete");
          assert.deepEqual(result.warnings, ["search_budget"]);
        }
        return ms;
      }
      m.firstMs = await run("ArrayStack");
      m.firstTotalMs = performance.timeOrigin + now() - start;
      m.warmMs = [];
      m.absentMs = [];
      for (let i = 0; i < 5; i++) {
        m.warmMs.push(await run("ArrayStack"));
        m.absentMs.push(await run("absentSetting"));
      }
      m.absentStatus = "incomplete:search_budget";
    } else {
      const begin = now();
      const r = await refreshIndex(db, { preparationBytes: ceiling * mib });
      m.refreshMs = now() - begin;
      m.result = r;
      if (r.published) {
        assert.equal(r.status, "ok");
        assert.equal(r.coverage.complete, count);
        assert.equal(r.unchanged, phase === "repeat" ? count : phase === "change" ? count - 1 : 0);
        for (const doc of db.snapshot().documents) {
          const id = doc.document === "data.pdf" && phase === "change" ? "next" : doc.document.slice(0,-4);
          const source = manifest.find(s => s.id === id);
          assert.equal(doc.pageCount, source.pages);
          assert.equal(doc.digest, source.sha256);
        }
      } else {
        assert.equal(phase, "probe64");
        assert.equal(r.reason, "preparation_budget");
        const snapshot = db.snapshot();
        assert.equal(snapshot.generation, 0);
        assert.equal(snapshot.documents.length, 0);
      }
    }
  } finally { db.close(); }
  m.peakKiB = process.resourceUsage().maxRSS;
  m.dbBytes = (await stat((await indexLocation(root)).path)).size;
  emit(m);
}

async function series(dir, trial, count) {
  const base = await realpath(await mkdtemp(join(process.platform === "win32" ? process.env.LOCALAPPDATA : os.tmpdir(), "tracefolio-real-")));
  try {
    const root = join(base, "pdfs");
    await mkdir(root);
    const sources = manifest.slice(0, count);
    const copy = (s, id = s.id) => copyFile(join(dir, s.file+".pdf"), join(root, id+".pdf"));
    for (const s of sources) await copy(s);
    for (const phase of ["initial", "repeat", "change", "search", "probe64"]) {
      if (phase === "change") await copy(manifest.at(-1), "data");
      const probe = phase === "probe64";
      const home = probe ? join(base, "probe") : base;
      if (probe) {
        await copy(sources[1]);
        await mkdir(home);
      }
      const ceiling = probe ? 64 : 128;
      const pages = sources.reduce((n,s) => n+s.pages,0);
      const t = now();
      const start = performance.timeOrigin + t;
      const output = execFileSync(process.execPath, [fileURLToPath(import.meta.url), "--worker",
        JSON.stringify({root,phase,count,start,ceiling})], {
        env: {...process.env, [key]:home}, encoding:"utf8", timeout:240000,
      });
      const wallMs = now()-t;
      const metrics = JSON.parse(output.trim().split("\n").at(-1));
      emit({ trial, count, pages, phase, ceiling: phase === "search" ? null : ceiling, wallMs, ...metrics });
    }
  } finally {
    await rm(base, {recursive:true,force:true});
  }
}

if (process.argv[2] === "--worker") {
  await worker(JSON.parse(process.argv[3]));
} else {
  const dir = await realpath(process.argv[2]);
  for (const source of manifest) assert.equal(hash(join(dir,source.file+".pdf")),source.sha256);
  emit({node:process.version, sqlite:process.versions.sqlite, os:os.type(), release:os.release(),
    arch:os.arch(), cpu:os.cpus()[0].model, logical:os.cpus().length, ram:os.totalmem(), free:os.freemem()});
  for (let trial=1; trial<=3; trial++) {
    for (const count of trial === 2 ? [6,2] : [2,6]) await series(dir,trial,count);
  }
}

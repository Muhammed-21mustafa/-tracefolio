import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { indexLocation } from "../dist/index/location.js";
import { refreshIndex } from "../dist/index/refresh.js";
import { openRootIndex, openRootIndexReadOnly } from "../dist/index/storage.js";
import { searchIndex } from "../dist/search/search.js";

// Original, deterministic ASCII manuals. All offsets below are byte offsets.
function manual(id, count, revision) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${count} /Kids [${Array.from({length: count}, (_, i) => `${4+2*i} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (let page = 1; page <= count; page++) {
    const lines = [`Service${id} revision${revision} reference page ${page} connectionTimeoutMs`];
    for (let i = 1; i < 48; i++) {
      const n = id * 100000 + page * 100 + i;
      lines.push(i % 2 ? `Endpoint${n} returns HTTP 404 when resource ${n} is unavailable.`
        : `Policy${n} version 2.4 sets the retry interval to ${n % 97} milliseconds.`);
    }
    const stream = `BT /F1 10 Tf 40 750 Td 14 TL\n${lines.map(line => `(${line}) Tj T*`).join("\n")}\nET\n`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length+2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
  }
  let pdf = "%PDF-1.4\n";
  const entries = ["0000000000 65535 f "];
  for (const obj of objects) {
    entries.push(`${String(pdf.length).padStart(10,"0")} 00000 n `);
    pdf += `${entries.length-1} 0 obj\n${obj}\nendobj\n`;
  }
  return pdf + `xref\n0 ${entries.length}\n${entries.join("\n")}\ntrailer\n<< /Size ${entries.length} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;
}

const now = () => performance.now();
const emit = data => console.log(JSON.stringify(data));
const key = process.platform === "win32" ? "LOCALAPPDATA" : process.platform === "darwin" ? "HOME" : "XDG_DATA_HOME";

async function measure({root, phase, docs, pages}) {
  const search = phase === "search";
  const start = now();
  const db = await (search ? openRootIndexReadOnly : openRootIndex)(root);
  const metrics = {openMs: now()-start};
  try {
    if (search) {
      async function query(query, limit, hits) {
        const t = now();
        const result = await searchIndex(db, {query, limit});
        const elapsed = now()-t;
        assert.equal(result.hits.length, hits);
        assert.ok(result.hits.every(hit => hit.excerpt.includes(query)));
        if (hits) assert.equal(result.status, "ok");
        else {
          assert.equal(result.status, docs*pages > 128 ? "incomplete" : "no_matches");
          if (docs*pages > 128) assert.deepEqual(result.warnings, ["search_budget"]);
        }
        return elapsed;
      }
      metrics.firstMs = await query("connectionTimeoutMs", 5, 5);
      metrics.warmMs = [];
      metrics.absentMs = [];
      for (let i = 0; i < 5; i++) {
        metrics.warmMs.push(await query("connectionTimeoutMs", 5, 5));
        metrics.absentMs.push(await query("absentSetting", 5, 0));
      }
      await query("revision2", 1, 1);
    } else {
      const before = db.snapshot();
      const t = now();
      const result = await refreshIndex(db, {preparationBytes: (phase === "probe64" ? 64 : 128) * 2**20});
      metrics.refreshMs = now()-t;
      metrics.result = result;
      const after = db.snapshot();
      if (!result.published) {
        assert.equal(phase, "probe64");
        assert.equal(result.reason, "preparation_budget");
        assert.deepEqual(after, before);
      } else {
        assert.equal(result.status, "ok");
        assert.equal(result.unchanged, phase === "repeat" ? docs : phase === "change" ? docs-1 : 0);
        assert.equal(after.coverage.complete, docs);
        assert.ok(after.documents.every(doc => doc.pageCount === pages));
      }
    }
  } finally { db.close(); }
  metrics.peakKiB = process.resourceUsage().maxRSS;
  metrics.dbBytes = (await stat((await indexLocation(root)).path)).size;
  emit(metrics);
}

async function run(docs, pages, trial) {
  const base = await realpath(await mkdtemp(join(process.platform === "win32" ? process.env.LOCALAPPDATA : os.tmpdir(), "tracefolio-bench-")));
  try {
    const root = join(base, "pdfs");
    await mkdir(root);
    const file = i => join(root, `manual-${i}.pdf`);
    let pdfBytes = 0;
    for (let i=1; i<=docs; i++) {
      const data = manual(i, pages, 1);
      pdfBytes += data.length;
      await writeFile(file(i), data);
    }
    for (const phase of ["initial", "repeat", "change", "search", "probe64"]) {
      const home = phase === "probe64" ? join(base, "probe") : base;
      if (phase === "probe64") await mkdir(home);
      if (phase === "change") await writeFile(file(1), manual(1, pages, 2));
      if (phase === "probe64") await writeFile(file(1), manual(1, pages, 1));
      const start = now();
      const out = execFileSync(process.execPath, [fileURLToPath(import.meta.url), JSON.stringify({root,phase,docs,pages})],
        {env: {...process.env, [key]:home}, encoding:"utf8", timeout:180000});
      const wallMs = now()-start;
      emit({trial,docs,pages,pdfBytes,phase,wallMs,...JSON.parse(out.trim().split("\n").at(-1))});
    }
  } finally {
    assert.ok(base.includes(sep+"tracefolio-bench-"));
    await rm(base, {recursive:true,force:true});
  }
}

if (process.argv[2]) {
  await measure(JSON.parse(process.argv[2]));
} else {
  emit({node:process.version,sqlite:process.versions.sqlite,os:os.type(),release:os.release(),arch:os.arch(),
    cpu:os.cpus()[0].model,logical:os.cpus().length,ram:os.totalmem(),free:os.freemem()});
  const sizes = [[2,10],[10,40],[40,10],[40,40]];
  for (let trial=1; trial<=3; trial++) {
    for (const [docs,pages] of sizes) await run(docs,pages,trial);
    sizes.push(sizes.shift());
  }
}

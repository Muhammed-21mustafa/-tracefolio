import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { discoverPdfs } from "../dist/files/discovery.js";
import { readPdfCandidate } from "../dist/files/read-pdf.js";
import { extractPdfText } from "../dist/pdf/extract-text.js";
import { indexLocation } from "../dist/index/location.js";
import { refreshIndex } from "../dist/index/refresh.js";
import { openRootIndex, openRootIndexReadOnly } from "../dist/index/storage.js";
import { searchIndex } from "../dist/search/search.js";

// Page references chosen from Xpdf layout output, before invoking the search.
const cases = [
  ["java",35,"Summary of List and USet implementations"],
  ["java",44,"A sequence of add"],
  ["java",45,"void resize"],
  ["cpp",1,"C++"],
  ["core",61,"sha256sum"],
  ["polish",81,"żółć".normalize("NFD")],
  ["polish",82,"żółć".normalize("NFD")],
  ["exts",139,"R_registerRoutines"],
  ["data",1,"4.6.2"],
];
const docs = JSON.parse(readFileSync(new URL("./real-sources.json",import.meta.url)));
const source = await realpath(process.argv[2]);
const sha = path => createHash("sha256").update(readFileSync(path)).digest("hex");
const compact = text => text.normalize("NFC").replace(/\s/gu,"");
const key = process.platform === "win32" ? "LOCALAPPDATA" : process.platform === "darwin" ? "HOME" : "XDG_DATA_HOME";
const base = await realpath(await mkdtemp(join(process.platform === "win32" ? process.env.LOCALAPPDATA : tmpdir(),"tracefolio-evidence-")));
process.env[key] = base;
const root = join(base,"books");
const output = { documents:[], checks:[] };

async function copy(doc, id=doc.id) {
  const path = join(source,doc.file+".pdf");
  assert.equal(sha(path),doc.sha256);
  await copyFile(path,join(root,id+".pdf"));
}

async function verify(index, doc, id, checks) {
  const file = id+".pdf";
  const reference = readFileSync(join(source,doc.file+".txt"),"utf8").split("\f");
  assert.equal(reference.length-1,doc.pages);
  const candidate = (await discoverPdfs(root)).find(c => c.document === file);
  const read = await readPdfCandidate(root,candidate);
  assert.equal(read.contentDigest,doc.sha256);
  const fresh = await extractPdfText(read.bytes);
  assert.equal(fresh.status,"complete");
  assert.equal(fresh.pages.length,doc.pages);
  const stats = {id:doc.id,empty:[],independentTextEqual:0,units:0,spans:0,statusUnits:0};
  for (const p of fresh.pages) {
    if (!p.displayText.trim()) stats.empty.push(p.page);
    if (compact(reference[p.page-1]) === compact(p.displayText)) stats.independentTextEqual++;
    stats.units += p.displayText.length+p.searchText.length;
    stats.statusUnits += p.status.length;
    stats.spans += p.searchSpans.length;
    if (id === "java" && p.page === 45) stats.codeSpacingPreserved = p.displayText.includes("void resize() {");
    if (id === "java" && p.page === 44) stats.diagramLabel = compact(p.displayText).includes("add(2,e)");
    if (id === "polish" && p.page === 82) stats.literalPreserved = p.displayText.includes('fhand_pl1.write("żółć")');
  }
  output.documents.push(stats);
  for (const [,page,query] of checks) {
    const expected = query.normalize("NFC");
    const ref = compact(reference[page-1]);
    assert.ok(ref.includes(compact(expected)));
    const result = await searchIndex(index,{name:file,query,limit:10});
    const check = {id:doc.id,page,query,status:result.status,warnings:result.warnings,returned:result.hits.map(h => h.page)};
    const hit = result.hits.find(h => h.page === page);
    const display = fresh.pages[page-1].displayText;
    check.inDisplayIgnoringWhitespace = compact(display).includes(compact(expected));
    check.inDisplayLiteral = display.normalize("NFC").includes(expected);
    check.inSearchTextLiteral = fresh.pages[page-1].searchText.includes(expected);
    if (hit) {
      assert.equal(hit.documentId,candidate.documentId);
      assert.equal(hit.document,file);
      assert.equal(hit.relativePath,file);
      assert.equal(hit.digest,doc.sha256);
      const {match,context,excerpt} = hit;
      assert.ok(0 <= context.start && context.start <= match.start && match.start < match.end &&
        match.end <= context.end && context.end <= display.length && excerpt.length <= 600);
      assert.equal(display.slice(context.start,context.end),excerpt);
      assert.equal(display.slice(match.start,match.end).normalize("NFC").replace(/\s+/gu," "),expected);
      Object.assign(check,{match,context,independentExcerpt:ref.includes(compact(excerpt))});
    }
    output.checks.push(check);
  }
}

async function refresh(preparationBytes) {
  const writer = await openRootIndex(root);
  try { return await refreshIndex(writer,{preparationBytes}); }
  finally { writer.close(); }
}

try {
  await mkdir(root);
  for (const doc of docs.slice(0,6)) await copy(doc);
  const initial = await refresh(64*2**20);
  assert.equal(initial.status,"ok");
  const reader = await openRootIndexReadOnly(root);
  try {
    for (const doc of docs.slice(0,6)) await verify(reader,doc,doc.id,cases.filter(c=>c[0]===doc.id));
  } finally { reader.close(); }
  const total = output.documents.reduce((n,d,i) => n + 528 + 4*(d.id+".pdf").length +
    docs[i].pages*128 + 2*(d.units+d.statusUnits) + 384*d.spans,0);
  assert.equal(total,initial.preparationBytes);
  output.accountedBytes = total;

  // Use the observed charge for this exact update, not a production default.
  const raw = readFileSync(new URL("./real-windows.jsonl",import.meta.url),"utf8").trim().split(/\r?\n/).map(JSON.parse);
  const required = raw.find(r => r.count === 6 && r.phase === "change").result.preparationBytes;
  await copy(docs.at(-1),"data");
  const {path} = await indexLocation(root);
  const before = sha(path);
  const aborted = await refresh(required-1);
  assert.equal(aborted.reason,"preparation_budget");
  assert.equal(aborted.published,false);
  assert.equal(sha(path),before);
  const old = await openRootIndexReadOnly(root);
  try {
    const stale = await searchIndex(old,{name:"data.pdf",query:"4.6.2"});
    assert.equal(stale.generation,initial.generation);
    assert.equal(stale.hits.length,0);
    assert.ok(stale.warnings.includes("unverified_source"));
    output.atomic = {required,aborted,identicalFile:true,staleWarnings:stale.warnings};
  } finally { old.close(); }
  const updated = await refresh(required);
  assert.equal(updated.status,"ok");
  assert.equal(updated.generation,initial.generation+1);
  const current = await openRootIndexReadOnly(root);
  try { await verify(current,docs.at(-1),"data",[["data",1,"4.7.0"]]); }
  finally { current.close(); }
  const scan = join(base,"scan");
  await mkdir(scan);
  await copyFile(join(source,"raster.pdf"),join(scan,"image.pdf"));
  const image = await readPdfCandidate(scan,(await discoverPdfs(scan))[0]);
  const extracted = await extractPdfText(image.bytes);
  assert.equal(extracted.pages[0].status,"no_extractable_text");
  output.imageOnly = {digest:image.contentDigest,page:extracted.pages[0].page,status:extracted.pages[0].status};
  console.log(JSON.stringify(output,null,2));
} finally { await rm(base,{recursive:true,force:true}); }

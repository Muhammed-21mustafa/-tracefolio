import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const [environment, ...rows] = readFileSync(process.argv[2], "utf8").trim().split(/\r?\n/).map(line => JSON.parse(line));
assert.equal(rows.length, 60);
console.log(environment);

function median(values) {
  assert.ok(values.every(Number.isFinite));
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
}

const mib = bytes => (bytes / 2**20).toFixed(2);
const ms = value => value.toFixed(1);
for (const [docs, pages] of [[2,10],[10,40],[40,10],[40,40]]) {
  console.log(docs, "x", pages);
  for (const phase of ["initial", "repeat", "change", "search", "probe64"]) {
    const group = rows.filter(r => r.docs === docs && r.pages === pages && r.phase === phase);
    assert.deepEqual(group.map(r => r.trial), [1,2,3]);
    const mid = fn => median(group.map(fn));
    const peak = group.map(r => r.peakKiB * 1024);
    const times = group.map(r => r.refreshMs ?? r.firstMs);
    const metrics = [phase, mib(mid(r => r.pdfBytes)), ms(mid(r => r.openMs)),
      ms(median(times)), ms(Math.min(...times)), ms(Math.max(...times)),
      mib(median(peak)), mib(Math.max(...peak)), mib(mid(r => r.dbBytes))];
    if (phase === "search") {
      metrics.push(ms(mid(r => median(r.warmMs))), ms(mid(r => median(r.absentMs))));
    } else {
      metrics.push(ms(mid(r => r.wallMs)), group.filter(r => r.result.published).length,
        group.every(r => r.result.published) ? mib(mid(r => r.result.preparationBytes)) : "unpublished");
    }
    console.log(metrics.join(" | "));
  }
}

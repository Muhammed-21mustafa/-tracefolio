import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const [env,...rows] = readFileSync(new URL("./real-windows.jsonl",import.meta.url),"utf8")
  .trim().split(/\r?\n/).map(JSON.parse);
assert.equal(rows.length,30);
console.log(env);
const median = values => values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)];
for (const pages of [369,1479]) {
  for (const phase of ["initial","repeat","change","search","probe64"]) {
    const group = rows.filter(r=>r.pages===pages && r.phase===phase);
    assert.deepEqual(group.map(r=>r.trial),[1,2,3]);
    function range(fn) {
      const values = group.map(fn).sort((a,b)=>a-b);
      assert.ok(values.every(Number.isFinite));
      return values.map(n=>n.toFixed(2)).join("/");
    }
    console.log(pages,phase,"open",range(r=>r.openMs),"peak MiB",range(r=>r.peakKiB/1024),
      "disk MiB",range(r=>r.dbBytes/2**20));
    if (phase === "search") {
      console.log("first",range(r=>r.firstMs),"total",range(r=>r.firstTotalMs),
        "warm",range(r=>median(r.warmMs)),"absent",range(r=>median(r.absentMs)));
    } else {
      console.log("refresh",range(r=>r.refreshMs),"total",range(r=>r.wallMs),
        "preparation bytes",range(r=>r.result.preparationBytes));
    }
  }
}

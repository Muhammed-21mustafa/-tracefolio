import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractPdfText } from "../dist/pdf/extract-text.js";
import { normalizeText, mapSearchRange } from "../dist/pdf/normalize-text.js";
import { exactMatch } from "../dist/search/exact-match.js";

// Characterize the current behavior. Never rewrite the stored or indexed text.
const controls = [
  ["😀 z\u0307o\u0301łc\u0301", "żółć", true],
  ["ż ó ł ć", "żółć", false],
  ["I\u0307stanbul ışık", "İstanbul", true],
  ["réseau Straße año", "réseau", true],
  ["fhand_pl1.write(\"żółć\")", "żółć", true],
  ["fhand_pl1 . write", "fhand_pl1.write", false],
  ["HTTP 404", "HTTP404", false],
  ["a b", "ab", false],
  ["x = a + b", "x=a+b", false],
  ["C++ C# .NET", "C++", true],
  ["C + +", "C++", false],
  ["2 . 4", "2.4", false],
  ["data\nbase", "database", false],
];
for (const [text, query, expected] of controls) {
  const normalized = normalizeText(text);
  const match = exactMatch(normalized.searchText, query);
  assert.equal(Boolean(match), expected, text);
  if (match) {
    const range = mapSearchRange(normalized, match.start, match.end);
    assert.equal(text.slice(range.start, range.end).normalize("NFC"), query);
    if (text.startsWith("😀")) assert.deepEqual(range, { start: 3, end: 10 });
  }
}
console.log("Literal and mapping controls:", controls.length);
const source = JSON.parse(readFileSync(new URL("./real-sources.json", import.meta.url))).find(s => s.id === "polish");
const input = readFileSync(process.argv[2]);
assert.equal(createHash("sha256").update(input).digest("hex"), source.sha256);
const fresh = await extractPdfText(new Uint8Array(input));
assert.equal(fresh.status, "complete");
const assets = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
const task = getDocument({
  data: new Uint8Array(input), stopAtErrors: true, useSystemFonts: false, useWorkerFetch: false,
  cMapUrl: join(assets, "cmaps") + "/", standardFontDataUrl: join(assets, "standard_fonts") + "/",
  wasmUrl: join(assets, "wasm") + "/", iccUrl: join(assets, "iccs") + "/",
});
try {
  const pdf = await task.promise;
  assert.equal(pdf.numPages, source.pages);
  for (const number of [81, 82]) {
    const page = await pdf.getPage(number);
    try {
      const stored = fresh.pages[number - 1];
      assert.equal(stored.page, number);
      const { items } = await page.getTextContent({ disableNormalization: true });
      const joined = items.map(i => i.str + (i.hasEOL ? "\n" : "")).join("");
      assert.equal(joined, stored.displayText);
      const match = exactMatch(stored.searchText, "żółć");
      if (number === 81) {
        assert.ok(match);
        const range = mapSearchRange(stored, match.start, match.end);
        assert.equal(joined.slice(range.start, range.end), "żółć");
        console.log(number, range);
      } else {
        assert.equal(match, undefined);
        assert.ok(joined.includes('fhand_pl1 . write ( " ż ó ł ć " )'));
        const rawItem = items.find(i => i.str.includes("ż"));
        assert.equal(rawItem.str, 'fhand_pl1 . write ( " ż ó ł ć " )');
        const { fnArray, argsArray } = await page.getOperatorList();
        const runs = fnArray.flatMap((fn, i) => fn === OPS.showText
          ? [argsArray[i][0].map(x => typeof x === "number" ? x : x.unicode)] : []);
        const first = runs.findIndex(r => r.includes("ż"));
        assert.ok(first >= 0);
        assert.deepEqual(runs.slice(first, first + 4), [..."żółć"].map(c => [-105, c]));
        const start = joined.indexOf("ż ó ł ć");
        console.log(number, { start, end: start + "ż ó ł ć".length });
        for (const disableNormalization of [true, false]) {
          const { items: raw } = await page.getTextContent({ disableNormalization });
          const text = raw.map(i => i.str).join("");
          assert.ok(text.includes("ż ó ł ć"));
          console.log({ disableNormalization, spaced: text.includes("ż ó ł ć"), contiguous: text.includes("żółć") });
        }
      }
    } finally { page.cleanup(); }
  }
} finally { await task.destroy(); }

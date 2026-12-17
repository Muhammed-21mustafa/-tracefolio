import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { normalizeText } from "../dist/pdf/normalize-text.js";

const sources = JSON.parse(readFileSync(new URL("./real-sources.json", import.meta.url)));
const assets = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
const pages = { polish: [81,82], java: [35,44,45], core: [12,61], control: [1] };
const now = () => performance.now();

// Known author intent, before PDF layout. Numeric adjustments use thousandths of an em.
// Both fonts get identical controls, including a deliberately ambiguous pair.
const controls = [
  ["(con)-120(nect)", "connect"],
  ["(a)-120(b)", "ab"],
  ["(2)-140(.)-140(4)", "2.4"],
  ["(C)-180(+)-180(+)", "C++"],
  ["(a)-120(b)", "a b"],
  ["(data)-140(base)", "data base"],
  ["(x)-150(+)-150(y)", "x + y"],
  ["(HTTP 404)", "HTTP 404"],
  ["(left)-650(right)", "left right"],
  ["(one)-330(two)", "one two"],
];

function controlPdf() {
  const commands = ["M","P"].flatMap((font,k) => controls.map(([tj],i) =>
    `BT /${font} 12 Tf 40 ${750-30*(i+k*controls.length)} Td [${tj}] TJ ET`)).join("\n")+"\n";
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /M 4 0 R /P 5 0 R >> >> /Contents 6 0 R >>",
    ...["Courier","Helvetica"].map(font => `<< /Type /Font /Subtype /Type1 /BaseFont /${font} >>`),
    `<< /Length ${commands.length} >>\nstream\n${commands}endstream`];
  let pdf = "%PDF-1.4\n";
  const refs = ["0000000000 65535 f "];
  for (const obj of objects) {
    refs.push(String(pdf.length).padStart(10,"0")+" 00000 n ");
    pdf += `${refs.length-1} 0 obj\n${obj}\nendobj\n`;
  }
  return new Uint8Array(Buffer.from(pdf+`xref\n0 7\n${refs.join("\n")}\ntrailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`));
}

function bytes(id) {
  if (id === "control") return controlPdf();
  const data = readFileSync(join(process.argv[2],(id==="polish"?id:id+"-full")+".pdf"));
  assert.equal(createHash("sha256").update(data).digest("hex"),sources.find(s=>s.id===id).sha256);
  return new Uint8Array(data);
}

async function read(id, data, visit) {
  const task = getDocument({data,stopAtErrors:true,useSystemFonts:false,useWorkerFetch:false,
    cMapUrl:join(assets,"cmaps")+"/", standardFontDataUrl:join(assets,"standard_fonts")+"/",
    wasmUrl:join(assets,"wasm")+"/",iccUrl:join(assets,"iccs")+"/"});
  try {
    const pdf = await task.promise;
    for (const number of pages[id]) {
      const page = await pdf.getPage(number);
      try {
        const items = [];
        const reader = page.streamTextContent({disableNormalization:true}).getReader();
        try {
          for (;;) {
            const {done,value} = await reader.read();
            if (done) break;
            items.push(...value.items.filter(item=>"str" in item));
          }
        } finally { reader.releaseLock(); }
        const display = items.map(i=>i.str+(i.hasEOL?"\n":"")).join("");
        normalizeText(display);
        await visit({id, number, page, items, display});
      } finally { page.cleanup(); }
    }
  } finally { await task.destroy(); }
}

// Keep original UTF-16 positions. A gap can only be removed within a horizontal
// item, between adjacent glyphs across TJ/showText and color changes.
async function project({page, items, display}) {
  const {fnArray,argsArray} = await page.getOperatorList();
  const glyphs = [];
  let font, delta = 0, boundary = true;
  for (let i=0; i<fnArray.length; i++) {
    const op = fnArray[i];
    if (op === OPS.setFont) font = argsArray[i][0];
    if (op === OPS.showText) {
      for (const g of argsArray[i][0]) {
        if (typeof g === "number") { delta -= g; continue; }
        if (!g.unicode || /\s/u.test(g.unicode)) { boundary = true; delta = 0; continue; }
        for (const c of g.unicode) {
          glyphs.push({c, font, gap: boundary ? null : delta});
          boundary = false;
          delta = 0;
        }
      }
    } else if (![OPS.setFillRGBColor, OPS.setStrokeRGBColor].includes(op)) {
      delta = 0;
      boundary = true;
    }
  }
  const codes = glyphs.map(g=>g.c).join("");
  const aligned = display.replace(/\s/gu,"") === codes;
  const drops = new Set();
  let offset = 0, ordinal = 0;
  for (const item of items) {
    const compact = item.str.replace(/\s/gu,"");
    const start = codes.indexOf(compact);
    const unique = compact.length >= 4 && start >= 0 && codes.lastIndexOf(compact) === start;
    if ((aligned || unique) && item.dir === "ltr" && item.transform[0]>0 &&
        item.transform[1]===0 && item.transform[2]===0) {
      let j = aligned ? ordinal : [...codes.slice(0,start)].length;
      let local = 0;
      for (const c of item.str) {
        if (c === " " && local && local+1 < item.str.length &&
            !/\s/u.test(item.str[local-1]+item.str[local+1])) {
          const right = glyphs[j];
          if (right?.font === item.fontName && glyphs[j-1]?.font === item.fontName &&
              right.gap >= 102 && right.gap <= 160) drops.add(offset+local);
        }
        if (!/\s/u.test(c)) j++;
        local += c.length;
      }
    }
    ordinal += [...compact].length;
    offset += item.str.length + Number(item.hasEOL);
  }
  const map = [];
  let text = "";
  for (let i=0; i<display.length; i++) {
    if (!drops.has(i)) { text += display[i]; map.push(i); }
  }
  normalizeText(text);
  return {text,map,drops,aligned};
}

// Exact display fragments, desired visual text and 1-based occurrence, fixed before scoring.
const labels = {
  polish81: [
    ["polski . txt","polski.txt"], ["print ( fhand )","print(fhand)"],
    ["fhand . read ()","fhand.read()"], ["UTF -8","UTF-8"],
    ["Kodowanie plików"], ["Dla przykładu"], ["fhand = open"], ["Z kolei w systemie Linux"],
  ],
  polish82: [
    ['fhand_pl1 . write ( " ż ó ł ć " )','fhand_pl1.write("żółć")'],
    ['fhand_pl2 . write ( " ż ó ł ć " )','fhand_pl2.write("żółć")'],
    ["proba1 . txt","proba1.txt"], ["print ( fhand_pl1 )","print(fhand_pl1)"],
    ["fhand_pl1 . close ()","fhand_pl1.close()"], ["cp1252 . py","cp1252.py"],
    ["fhand_pl1 = open"], ["most recent call last"], ["line 1"], ["Na szczęście"],
    ["Problemy z kodowaniem"], ["1 2"], ["s ="],
  ],
  java35: [["List implementations"],["ArrayStack O(1)"],["O(1 + n − i)"],["find(x) add(x)"]],
  java44: [["b r e d"], ["0 1 2 3"], ["A sequence of add"], ["Arrows denote"]],
  java45: [["void resize"], ["return x"], ["a[j] = a[j+1]"], ["int j = i"], ["a new array"]],
  core12: [["Common options"], ["sort -r passwd -t :"], ["rmdir --i’"], ["--help and --version"], ["POSIXLY_CORRECT is"]],
  core61: [["Print or check"], ["sha224sum, sha256sum"], ["standard input"], ["[option]... [file]"]],
};

function check(sample, result) {
  const {id,number,display} = sample;
  const {text,map,drops,aligned} = result;
  const rows = [];
  const accounted = new Set();
  function score(start,raw,wanted=raw) {
    const end = start+raw.length;
    assert.equal(display.slice(start,end),raw);
    const a = map.indexOf(start), b = map.indexOf(end-1)+1;
    assert.ok(a>=0 && b>a);
    const actual = text.slice(a,b);
    const kept = [];
    for (let i=start; i<end; i++) {
      if (drops.has(i)) accounted.add(i);
      else kept.push(i);
    }
    assert.deepEqual(map.slice(a,b),kept);
    assert.equal(kept.map(i=>display[i]).join(""),actual);
    if (actual===wanted) {
      assert.equal(text.indexOf(wanted,a),a);
      assert.deepEqual([map[a],map[a+wanted.length-1]+1],[start,end]);
    }
    rows.push({start,end,raw,wanted,actual});
  }
  if (id==="control") {
    let start=0;
    const lines = display.trimEnd().split("\n");
    assert.equal(lines.length,20);
    for (const [i,line] of lines.entries()) {
      score(start,line,controls[i%10][1]);
      start+=line.length+1;
    }
  } else {
    for (const [raw,wanted] of labels[id+number]) {
      const start = display.indexOf(raw);
      assert.ok(start>=0,raw);
      score(start,raw,wanted);
    }
  }
  const extra = [...drops].filter(p=>!accounted.has(p));
  return {id,number,aligned,removed:drops.size,extra:extra.length,rows};
}

async function run(mode) {
  const data = Object.keys(pages).map(id=>[id,bytes(id)]);
  const results = [];
  const begin = now();
  for (const [id,buf] of data) {
    await read(id,buf,async sample=>{
      if (mode==="base") return;
      const candidate = await project(sample);
      if (mode==="check") results.push(check(sample,candidate));
    });
  }
  return mode==="check"? results : {ms:now()-begin,peakKiB:process.resourceUsage().maxRSS};
}

const mode = process.argv[3];
if (mode) console.log(JSON.stringify(await run(mode)));
else {
  const child = m => JSON.parse(execFileSync(process.execPath,
    [fileURLToPath(import.meta.url), process.argv[2],m],{encoding:"utf8"}).trim().split("\n").at(-1));
  const checks = child("check");
  const times = [];
  for (let i=0;i<6;i++) {
    const pair = {};
    for (const m of i%2 ? ["candidate","base"] : ["base","candidate"]) pair[m]=child(m);
    times.push(pair);
  }
  assert.deepEqual(child("check"),checks);
  console.log(JSON.stringify({node:process.version,checks,times},null,2));
}

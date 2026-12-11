# Phase 03.2 — Technical feasibility spike

In progress, awaiting owner review. Production implementation has not started. Phase 03.1 direction is accepted, including path identity, one FTS row per physical page, complete page text and mappings, bounded query-time excerpts and source verification. The 500-page processing budget is unchanged.

## Driver and publication

Windows x64 10.0.26300, Intel i7-14700HX, Node 22.22.1, bundled SQLite 3.51.2. Built-in node:sqlite emitted ExperimentalWarning. No installation was needed. File creation, commit/reopen, bound inserts, FK rejection, FTS5 and BM25 passed. Keep this driver as the leading candidate pending runner checks. Synchronous calls blocked the calling thread, including while waiting for locks.

Single paired trial. DELETE journal, FULL sync, 60 ms busy timeout, deliberately small 16-page cache. Replace 256 existing 4 KiB blobs. A reserves the writer and changes one row before a simulated 150 ms extraction delay. B delays before beginning the same writes. This isolates lock placement, without measuring real extraction or staging. Separate connections attempt a read and a writer reservation sequentially while the publisher is paused. Times include statement execution and OS overhead. Busy means SQLITE_BUSY, not eventual acquisition.

| Strategy and checkpoint | Reader ms | Writer ms | Journal bytes |
|---|---:|---:|---:|
| A preparation | 1.22 OK | 125.79 busy | 4,616 |
| B preparation | 0.86 OK | 0.53 OK | 0 |
| A after bulk write | 329.89 busy | 357.04 busy | 1,203,808 |
| B after bulk write | 358.53 busy | 363.60 busy | 1,203,808 |

Commit alone took 25.75 ms (A), 14.12 ms (B). Both journals disappeared. Sizes are checkpoint samples. The timing difference does not establish faster commits. Both blocked readers after bulk writes consistent with cache spill. A held reader separately caused commit to fail busy after 130.09 ms. Explicit rollback preserved the baseline. The busy setting is no wall-clock deadline.

Both strategies passed explicit rollback after injected FK failure. A separate publisher then killed itself after bulk update before commit. Both left a 1,203,808-byte journal with valid magic. Reopening, integrity check and checking all 256 original rows and payloads took 11.63 ms (A), 21.13 ms (B). Both journals disappeared. No power loss, mid-commit crash, disk exhaustion or production FTS synchronization was tested.

An initial PowerShell ACL subprocess failed. The complete rerun used icacls. Directory, DB and surviving journal listed inherited full control for the local account, SYSTEM and Administrators only. This describes this directory's ACL, without testing access from another account. Require a private local directory outside the PDF root, validate ownership, inheritance and link boundaries before creation, protect sidecars and any staging text equally. SHA-256 cannot authenticate a tampered database.

**Recommend B.** Bound prepared changes by a collection-wide byte budget and abort explicitly on overflow. Avoid an unbounded array or generation manager. Under BEGIN IMMEDIATE verify the root and unchanged base revision, then publish pages, FTS, deletions and failure states together. Roll back on conflict or write failure. Never infer deletions from incomplete discovery. A known failed replacement must remove prior evidence on publication. Report failed refresh and retain source checks on any older snapshot. Keep PDF reads outside DB locks. B shortens writer reservation during preparation but leaves publication contention and journal costs.

## Search contract proposed for approval

For the reference cases use NFC, collapsed whitespace and case-sensitive literal spelling, including four distinct Turkish I forms. HTTP plus three digits is adjacent across whitespace only. Compare complete dotted numeric sequences as strings. Letters, marks, numbers, underscore and dollar continue identifiers. Parentheses and member-access dots delimit identifiers. A dot continuing a numeric sequence prevents a shorter version match. Ordinary terms are proposed as same-page AND. No implicit locale folding, wildcard or user FTS syntax.

The appendix supplies 26 synthetic page rows and 11 hand-labeled queries. Quoted unicode61 remove_diacritics 0 candidates followed by literal verification equaled the full scan and gold sets for all 11. The scan shares the predicate, so the independent oracle is the explicit gold list. Raw candidates in BM25 order and accepted row IDs in ascending order follow.

```text
HTTP 404 25,1,4,5 1,5,25
HTTP 500 2 2
2.4 6,9,10,8,11 6,10
2.40 7 7
connectionTimeoutMs 12,15,16,17 12,17
connectiontimeoutms 12,15,16,17 15
İ 18,22 18,22
i 19,20 19
I 19,20 20
ı 21 21
ç 23,24 23,24
```

HTTP 404 excluded HTTP 500 and HTTP status 404 but admitted HTTP-404. Repetition ranked first (−1.582 vs −1.483). For 2.4, FTS excluded 2.40 but admitted 2 4, 2.4.1 and 1.2.4. Identifier case, underscore and I/i also required verification. No recall loss observed here. Defer the extra encoded-token column pending broader recall tests. The fixed-query regex is only a probe, including a numeric-dot guard applied to all terms. Resolve mixed forms such as v2.4, suffixes, identifier punctuation, ordinary-word case and multi-term parsing before freezing semantics. Test Unicode tokenizer disagreements. Verify before final result truncation, continue through ranked candidates and report incomplete coverage if a work budget runs out. Map verified ranges back to displayText on the same physical page.

## Source verification

Two repository PDFs plus a copy padded with 1 MiB of spaces for I/O only. No parsing of padded or mutated bytes. Synthetic repeated hits, sequential guarded reads, query-local document ID deduplication. Timing includes validation, reading, hashing and comparison. Bytes count returned payload, excluding filesystem overhead. Baselines were read immediately beforehand.

```text
case hits unique payload_bytes elapsed_ms outcomes
warm 6 3 1123808 34.48 ok,ok,ok
warm 6 3 1123808 28.59 ok,ok,ok
warm 6 3 1123808 24.59 ok,ok,ok
growth 1 1 36500 8.50 changed
same-size 2 1 2234 9.00 changed
deleted 2 1 0 4.65 unreadable
```

Warm median 28.59 ms. Repeated hits shared one check. Both mutations failed digest equality and the missing file failed reading. Suppress all evidence from such a document and disclose incomplete coverage. Verification establishes byte equality at read time only. It cannot detect newly relevant documents absent from the candidate set. Cold storage, near-limit collections, peak memory and end-to-end latency remain unmeasured.

## Follow-up — Isolated source traceability

The project owner ran the build and the [isolated traceability suite](../test/traceability.test.mjs) and reported the results below. Neither command was rerun for this report update.

| Command | Owner-reported result |
|---|---|
| `npm run build` | Passed |
| `node --test test/traceability.test.mjs` | 17 passed, 0 failed |

The 17 results include all 13 invalid-evidence cases. The isolated checks rejected incorrect associations between document identity, SHA-256, physical page, UTF-16 ranges and excerpt. The same-size edit, deletion and injected read failure cases also passed. In each case the test helper withheld both A citations and retained B's valid citation.

**Production verification remains open.** The suite exercised a test-only evidence check and simulated freshness filtering. End-to-end verification through actual indexing and search has not been performed. Separately verify that production indexing stores the digest from the same guarded read whose bytes are passed to PDF.js to extract the associated pages. A matching source digest alone cannot establish that indexed page text came from those bytes.

## Follow-up — Digest and extraction from the same read

On December 5, 2026, the local Windows build succeeded and `node --test test/same-read.test.mjs` passed with 1 pass, 0 failures and 0 skips. After a same-size edit to a temporary PDF, the test checked the first read's SHA-256 and passed those bytes to the extractor. Page 2 still returned the original value `30`. A separate read verified the edited digest and returned `40`. The test oracle rejected the original digest paired with the edited page text.

This result covers the isolated reader-to-extractor path. Production indexing still needs an acceptance test that checks the digest and page text published together and verifies that search suppresses evidence from a changed source.

## Local driver qualification follow-up

Windows x64 10.0.26300, Node 22.22.1, SQLite 3.51.2. The [isolated test](../test/sqlite-driver.test.mjs) passed 18 checks with zero failures or skips using `node --test --test-reporter=tap test/sqlite-driver.test.mjs`. Node emitted ExperimentalWarning. The filesystem type code was 0 (unknown).

| Check | Local result |
|---|---|
| Unicode storage after reopen | TR, EN, DE, FR and ES passed individually |
| Raw FTS5 retrieval | TR, EN, DE, FR and ES passed individually. C also retrieved C++ and C#, and 2.4 retrieved 2 4 and 2.4.1. Production filtering remains unverified. |
| BM25 | Frequency ordering and unordered tie membership passed |
| Settings and permissions | DELETE/FULL, foreign key rejection, disabled extension loading and read-only rejection passed. Inherited ACL entries observed for directory, database and journal. Effective access from other accounts remains unverified. |
| Locks | Reserved writer blocked competing writer (161 ms), reader saw original. Exclusive writer blocked writer (429 ms) and reader (482 ms). Retries succeeded after release. These elapsed times include connection overhead. |
| Transactions | Commit, explicit rollback after FK failure and independent recovery all preserved expected relational and FTS contents. |

Before forced termination and after process exit, the main file differed from baseline. The 643,616-byte journal retained its header and a matching original page image. A fresh process recovered all 128 original rows, checked integrity and FTS results, then committed and reopened successfully. Missing interruption evidence is labeled Doğrulanmadı and blocks a passing run. Power loss and production publication remain untested.

## Hosted driver qualification

At commit f166e65, all 25 jobs passed. Each of the 12 SQLite artifacts was inspected individually. Each cell below passed 18 checks with zero failures or skips. The separate pack and 12 verify jobs passed for the CLI foundation. [GitHub Actions run](https://github.com/Muhammed-21mustafa/-tracefolio/actions/runs/47570595085)

| Node target | Resolved Node | SQLite | Windows x64 | macOS arm64 | Ubuntu x64 |
|---|---|---|---|---|---|
| 22.22.1 | 22.22.1 | 3.51.2 | Pass | Pass | Pass |
| 22.x | 22.23.5 | 3.54.1 | Pass | Pass | Pass |
| 24.15.0 | 24.15.0 | 3.51.3 | Pass | Pass | Pass |
| 24.x | 24.23.0 | 3.54.1 | Pass | Pass | Pass |

This follow-up supersedes earlier Windows-only coverage for the isolated driver checks. Production indexing, search, effective cross-account permissions and power-loss recovery remain unverified. Following this run, the owner selected `node:sqlite` for the MVP. [Decision D4](DECISIONS.md#mvp-sqlite-driver)

## Gates and recommended sequence

1. After approval replay on actual Windows, macOS and Linux CI runners at Node 22.22.1, 24.15.0 and maintained patches of both lines. Record bundled versions, warnings, FTS behavior, busy outcomes and crash recovery. Check POSIX directory/file modes and umask, Windows ACLs, read-only access, disabled extensions and clean packed installation. Only the Windows version above was exercised.
2. Confirm driver, staging budget and search grammar. Build private root-bound storage and transactional page/FTS consistency tests first.
3. Add bounded preparation and atomic publication, including concurrent publishers, interruption and failed refresh tests.
4. Add ranked candidates, literal verification, digest checks and mapped excerpts. Test evidence fidelity and measure realistic collections before adapter work.

## Replay

Use a fresh private scratch subdirectory directly under the project with existing compiled Phase 02 modules in dist. Save each block under its heading and run it with node from that scratch directory. The DB probe intentionally terminates a child. Use synthetic files only. Inspect ACL and contention output manually. Assertions cover data integrity and gold sets. Remove the scratch directory after inspection. No production schema or application API is exercised.

### db.mjs

```js
import {DatabaseSync as DB} from 'node:sqlite'
import {existsSync,statSync,readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import os from 'node:os'
const open=()=>{const d=new DB('toy.db');d.exec('PRAGMA busy_timeout=60; PRAGMA cache_size=16; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON');return d}
const scalar=(d,q)=>Object.values(d.prepare(q).get())[0]
const journal='toy.db-journal', size=()=>existsSync(journal)?statSync(journal).size:0
const now=()=>performance.now(), ms=t=>+(now()-t).toFixed(2)
const pause=()=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,150)
const first="UPDATE t SET v=1 WHERE id=1", rest="UPDATE t SET v=1,p=randomblob(4096)"
function stage(d,mode,probe=()=>{}){
 if(mode==='B'){pause();probe('prep')}
 d.exec('BEGIN IMMEDIATE;'+first)
 if(mode==='A'){pause();probe('prep')}
 d.exec(rest);probe('written')
}
if(process.argv[2]){
 const w=open();stage(w,process.argv[2]);process.kill(process.pid,'SIGKILL')
}else{
 let d=open()
 console.log(os.platform(),os.release(),os.arch(),os.cpus()[0].model,process.version,scalar(d,'SELECT sqlite_version()'))
 assert.equal(scalar(d,'PRAGMA journal_mode=DELETE'),'delete')
 d.exec('CREATE TABLE t(id INTEGER PRIMARY KEY,v,p);CREATE TABLE f(x REFERENCES t(id));BEGIN')
 const insert=d.prepare('INSERT INTO t VALUES(?,0,zeroblob(4096))')
 for(let i=1;i<=256;i++)insert.run(i)
 d.exec('COMMIT')
 assert.throws(()=>d.exec('INSERT INTO f VALUES(999)'),/FOREIGN KEY/)
 function check(v){
 assert.equal(scalar(d,'PRAGMA integrity_check'),'ok')
 assert.equal(scalar(d,'SELECT count(*) FROM t WHERE v='+v+(v?'':' AND p=zeroblob(4096)')),256)
 }
 for(const mode of ['A','B']){
 const r=open(),w=open()
 function wait(conn,sql){
 let t=now()
 try{conn.exec(sql);return 'ok/'+ms(t)}
 catch(e){assert.equal(e.errcode,5);return 'busy/'+ms(t)}
 }
 stage(d,mode,phase=>console.log(mode,phase,size(),wait(r,'SELECT sum(v) FROM t'),wait(w,'BEGIN IMMEDIATE;ROLLBACK')))
 let t=now();d.exec('COMMIT');console.log(mode,'commit',ms(t),size())
 r.close();w.close();d.close();d=open();check(1)
 d.exec('UPDATE t SET v=0,p=zeroblob(4096)')
 stage(d,mode)
 assert.throws(()=>d.exec('INSERT INTO f VALUES(999)'),/FOREIGN KEY/)
 d.exec('ROLLBACK');check(0);d.close()
 const child=spawnSync(process.execPath,['db.mjs',mode],{timeout:10000})
 assert.ifError(child.error);assert.notEqual(child.status,0)
 assert.equal(readFileSync(journal).subarray(0,8).toString('hex'),'d9d505f920a163d7')
 console.log(mode,'hot journal',size())
 if(mode==='A' && process.platform==='win32'){
 for(const p of ['.','toy.db',journal]){
 const acl=spawnSync('icacls',[p],{encoding:'utf8'})
 assert.equal(acl.status,0);console.log(acl.stdout)
 }
 }
 t=now();d=open();check(0);assert.equal(size(),0)
 console.log(mode,'reopen+check',ms(t))
 }
 const r=open();r.exec('BEGIN; SELECT * FROM t LIMIT 1')
 d.exec('BEGIN IMMEDIATE;'+first)
 let t=now();assert.throws(()=>d.exec('COMMIT'),e=>e.errcode===5)
 console.log('reader blocks commit',ms(t));d.exec('ROLLBACK');r.exec('ROLLBACK');r.close();check(0);d.close()
}
```

### search.mjs

```js
import {DatabaseSync} from 'node:sqlite'
import {normalizeText} from '../dist/pdf/normalize-text.js'
import assert from 'node:assert/strict'
const d=new DatabaseSync('fts.db'),n=x=>normalizeText(x).searchText
d.exec("CREATE VIRTUAL TABLE s USING fts5(body,tokenize='unicode61 remove_diacritics 0')")
const a=['HTTP 404','HTTP 500','HTTP status 404','HTTP-404','(HTTP\n404).','2.4','2.40','2.4.1','2 4','(2.4).','1.2.4','connectionTimeoutMs','connectionTimeoutMsExtra','xconnectionTimeoutMs','connectiontimeoutms','_connectionTimeoutMs','obj.connectionTimeoutMs()','İ','i','I','ı','I\u0307','c\u0327','ç','HTTP 404 HTTP 404',''].map(n)
for(const x of a)d.prepare('INSERT INTO s VALUES(?)').run(x)
const query=d.prepare('SELECT rowid i,bm25(s) b FROM s WHERE s MATCH ? ORDER BY b,i')
for(const [q,g] of Object.entries({'HTTP 404':[1,5,25],'HTTP 500':[2],'2.4':[6,10],'2.40':[7],connectionTimeoutMs:[12,17],connectiontimeoutms:[15],İ:[18,22],i:[19],I:[20],ı:[21],ç:[23,24]})){
 const rows=query.all('"'+q+'"')
 const atom='[\\p{L}\\p{M}\\p{N}_$]'
 const re=new RegExp('(?<!'+atom+')(?<![0-9]\\.)'+q.replaceAll('.','\\.')+'(?!'+atom+'|\\.[0-9])','u')
 const hit=i=>re.test(a[i-1])
 const ids=rows.map(r=>r.i)
 assert.deepEqual(a.map((_,j)=>j+1).filter(hit),g)
 assert.deepEqual(ids.filter(hit).sort((x,y)=>x-y),g)
 console.log(q,ids.join(','),g.join(','))
 if(q==='HTTP 404'){console.log(rows.map(r=>r.b));assert(rows[0].b<rows.at(-1).b)}
}
d.close()
```

### digest.mjs

```js
import {readPdfCandidate as read} from '../dist/files/read-pdf.js'
import {discoverPdfs} from '../dist/files/discovery.js'
import {mkdirSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs'
import assert from 'node:assert/strict'
const root=process.cwd()+'/sources'
mkdirSync(root)
const f=i=>root+'/'+i+'.pdf'
const fixture=x=>readFileSync('../test/fixtures/pdf/'+x+'.pdf')
const a=fixture('pages'),b=fixture('versions')
for(const [i,v] of [a,b,Buffer.concat([a,Buffer.alloc(1048576,32)])].entries())writeFileSync(f(i),v)
const c=(await discoverPdfs(root)).sort((x,y)=>x.document.localeCompare(y.document))
const base=[]
for(const x of c)base.push((await read(root,x)).contentDigest)
async function probe(label,hits,expected){
 const t=performance.now(),seen=new Map()
 let bytes=0
 for(const i of hits){
 const id=c[i].documentId
 if(seen.has(id))continue
 try{
 const x=await read(root,c[i]);bytes+=x.bytes.length
 seen.set(id,x.contentDigest===base[i]?'ok':'changed')
 }catch(e){if(label!=='deleted')throw e;seen.set(id,'unreadable')}
 }
 const elapsed=(performance.now()-t).toFixed(2)
 assert.equal([...seen.values()].join(','),expected)
 console.log(label,hits.length,seen.size,bytes,elapsed,expected)
}
for(let j=0;j<3;j++)await probe('warm',[0,1,2,2,2,0],'ok,ok,ok')
writeFileSync(f(0),Buffer.concat([a,Buffer.from(' ')]))
await probe('growth',[0],'changed')
const same=Buffer.from(b);same[12]^=1;writeFileSync(f(1),same)
await probe('same-size',[1,1],'changed')
unlinkSync(f(2));await probe('deleted',[2,2],'unreadable')
```


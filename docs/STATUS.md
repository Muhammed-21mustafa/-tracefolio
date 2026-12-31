# Tracefolio status · 2026-12-31

## Semantic discovery · Local E5 preview

- Transformers.js 4.4.0 in desktop only. Quantized multilingual E5-small runs locally on demand. Exact and Flexible remain available without the optional model files. No persistent vector index, hybrid retrieval or answer generation.
- Six constructed PDF topics, five Turkish questions and one English question. First-ranked source, physical page and excerpt correct for 6/6. First query 3349 ms, subsequent queries 682–839 ms. Irrelevant lower-ranked suggestions observed. No personal documents used.
- Separate offline integration test passed including stale source and missing model cases. Desktop core 8/8, build and type checks passed. Native UI, large collections and cross-platform semantic inference remain unverified. The limits and setup are in desktop/README.md.

## Semantic discovery · Local source passages

- Find & Verify commit f1afcb3 passed all 25 jobs in Actions run 52966627718 after resolving the temporary desktop test directory. Production folder checks are unchanged.
- The subsequent local desktop work groups verified page text into passages of up to 600 UTF-16 units. Source can expand a long hit to show the matching passage and up to one neighbour on either side, on the same physical page. No embeddings, model downloads, generated answers or persistent passage index yet.
- Windows desktop core 8/8, search 43 passed and one POSIX skip. Type checks and build passed. Lint reported 32 informational diagnostics. Application Control blocked the Electron executable, so the new button still needs a native UI check. These changes have not run in CI.

## Find & Verify · Index refresh reliability

- Refresh reopens a source once when the reader reports source_changed. Both attempts use the same root and file checks. Persistent instability removes stale evidence. Search and viewer reads are unchanged.
- A local Windows refresh recovered all 36 previously failed PDFs on the first attempt. Reopening the index confirmed 155 complete documents and 3,932 physical pages. The original source of instability remains unknown. Two controlled tests exercised the retry and persistent failure.
- Desktop 6/6. Root 106 passed, two Windows symlink setup failures (EPERM), one skipped. Build and type checks passed. Lint reported 32 informational diagnostics.

## Find & Verify · Windows development build

- Library and search can open real PDF pages. The Node core checks the source digest before rendering with PDF.js. The PDF highlights matching text blocks in yellow for context. Search excerpts highlight just the query. The Source tab preserves exact UTF-16 evidence. The last selected folder can be restored with OS encryption and a folder identity check.
- Desktop offers exact and flexible matching, case-sensitive file and folder filters, and continuation across bounded batches. BM25 ranking is local to a candidate window. CLI behavior and schema are unchanged.
- Electron with controlled picker responses verified fixture navigation, highlighting and restart. The hash-matched Open Data Structures Java PDF (334 pages) opened at physical page 35 and scrolled to the table caption. Independent text scan for “the” found 304 pages. All 304 unique pages returned over 62 core requests, including intermediate budget warnings. No personal collection was tested.
- Library exposes indexing issues by document. A partial search can link back to these issues. Search separates coverage warnings from pagination.
- Windows local sample, five copies of the same 334-page Open Data Structures book, 1,670 pages total. Indexing took 7.27 s. Median first-batch core times over five runs including opening the index, excluding UI and rendering, were 304 ms for “the”, 452 ms for the table caption on page 35 and 374 ms for an absent token. Repeated content limits generalization.
- Added desktop build and core tests to the verify matrix. Native Electron UI checks remain separate.
- Desktop tests 6/6, builds and type checks passed. Root suite 104 passed, 2 Windows symlink setup EPERM failures and 1 skip. Windows Application Control blocked Biome. macOS/Linux desktop, packaged installation and broad accuracy are unverified. Semantic discovery has not started.

## Change impact · Local desktop preview

- In Library, select two indexed PDFs in version order. Compare possible sentence changes and inspect other documents retaining the exact normalized old wording. Evidence includes the physical page, excerpt, UTF-16 range and source hash. Review decisions are temporary. No automatic edits or semantic contradiction detection.
- Windows desktop tests passed 3/3. Electron with a controlled folder picker found the old policy wording in a third fixture on page 2. Reversing versions removed that hit. Empty pages limited coverage. No personal documents tested.
- Root tests passed 104/107 with two Windows symlink creation EPERM failures and one skip. Other platforms and real-world accuracy remain unverified.

## Phase 04.2 · Library · Windows verification

- Library lists the selected folder's last published documents, relative subfolders, page counts and status in batches of 50. Reselect the folder after restart. Refresh to incorporate filesystem changes.
- Desktop tests passed 2/2 including denied access before selection, restart, same-name PDFs and a failed document. A separate Electron UI exercise with a controlled picker response and isolated profile checked 50 valid fixture copies plus one invalid PDF, pagination and return to Search. No personal data used.
- Root tests passed 104/107, two Windows symlink creation EPERM failures, one skip. Desktop lint has warnings. No macOS or Linux desktop run. Next proposed work is scoped search (04.3).

## Phase 04.1 · Desktop foundation · Windows verification

- [Development desktop](../desktop/README.md) uses Electron 45.8.2 and an independent Node 22.22.1 process. The CLI backend, schema and prototypes are unchanged. No distribution build.
- Windows x64 native folder picker, two repository fixtures, five pages. Initial indexing completed both PDFs. The GUI and CLI returned identical timeoutMs excerpts for A/manual.pdf pages 2 and 3 and B/manual.pdf page 2. Lowercase timeoutms returned no matches. Restart and reselect reused the publication. Normal shutdown and the disconnected-core notification were observed.
- Desktop build, typecheck and two automated tests passed. The separate Windows GUI exercise used a temporary automation harness. Root tests passed 104 of 107 with two symlink creation EPERM failures and one POSIX-only skip. Desktop macOS/Linux, packaging and personal UAT remain unverified. No PDF rendering. Awaiting review before 04.2.

## Phase 03.3 · Product preparation

The CLI on `main` at `cd974e8` is the working baseline. UAT-A is functionally closed. [Desktop search](ROADMAP.md#phase-04-delivery-plan) is next, before the viewer and optional MCP. Desktop development began in 04.1 after this baseline. See the [feasibility checks](ARCHITECTURE.md#desktop-feasibility).

- **README check.** A temporary Windows copy of the required source files used the locked packages from the offline npm cache. Build and version passed. Two sample PDFs produced five pages and three verified `timeoutMs` results. Refresh reported two unchanged documents. The lowercase `timeoutms` returned no matches.
- **CI gap.** The [feature run](https://github.com/Muhammed-21mustafa/-tracefolio/actions/runs/50782752924) passed 25/25 jobs. The [main run](https://github.com/Muhammed-21mustafa/-tracefolio/actions/runs/50785092807) on the same commit concluded with failure. It passed 23/25 jobs (12 SQLite, 10 application, 1 package). GitHub cancelled the macOS ARM64 application jobs for [22.x](https://github.com/Muhammed-21mustafa/-tracefolio/actions/runs/50785092807/job/156721236963) and [24.x](https://github.com/Muhammed-21mustafa/-tracefolio/actions/runs/50785092807/job/156721236991) before any step ran. Annotations cite hosted runner capacity. No test failed in that run. The two main jobs remain unverified.

### UAT-A · CLI evidence at cd974e8

- Windows x64, Node 22.22.1, SQLite 3.51.2. A private collection of 44 PDFs and 1,890 physical pages was tested with isolated indexes. No personal PDFs, queries or indexes are included in this record.
- Before the fix, 23/24 positive queries returned a correct hit and 25/30 searches were incomplete. The revised retrieval and [filter regressions](../test/index-search.test.mjs) separate scan, matching and evidence budgets. Unrelated pages no longer consume filtered scope. Duplicate candidate rows in the 30-query measurement fell from 428 to zero.
- Final set: 24/24 positives, 6/6 negatives, 47/47 displayed results verified against source hashes, physical pages, excerpts and UTF-16 ranges. Zero incomplete responses across five rounds. The reference scan reused the exact matcher, so it checks retrieval coverage rather than independent grammar correctness.
- Five CLI rounds (150 searches) measured 695.08 ms median and 917.63 ms P95. Secure index opening dominated the separate timing sample. An earlier comparison series stopped during round four. No repeatable speedup is claimed.
- Local full suite: 104 passed, two Windows symlink setup failures (EPERM), one POSIX skip. With temporary links prepared separately, the discovery and security suites passed 15/15 as an ordinary user. Typecheck, lint, build and package checks passed.

## Earlier milestones

## Step 3.2 · Standalone PDF CLI · complete on main

- `tracefolio index` and `tracefolio search` reached `main` by fast-forward through `6f47230` and `5a736cd`. The CLI supplies the 64 MiB preparation budget and opens the published index read-only for search.
- [First CI attempt](https://github.com/Muhammed-21mustafa/-tracefolio/actions/runs/50169020330/attempts/1) on `6f47230` passed 23/25 jobs. All 12 application jobs passed, including CLI integration and shared tarball installation on Windows, Ubuntu and macOS. Packaging passed 1/1. Isolated SQLite checks passed 10/12. GitHub cancelled both macOS Node 22 jobs before execution due to runner capacity.
- [Second attempt](https://github.com/Muhammed-21mustafa/-tracefolio/actions/runs/50169020330/attempts/2) retried only those two SQLite jobs. Node 22.22.1 passed. GitHub cancelled [Node 22.x](https://github.com/Muhammed-21mustafa/-tracefolio/actions/runs/50169020330/job/154728406104) again before any steps ran because no hosted macOS ARM64 runner was available. Across both attempts, 24/25 targets passed. No test failed. The workflow concluded with `failure` and one target remains unverified.
- The research commit `5a736cd` carried `[skip ci]`, so the fast-forward did not start a new hosted run. That run left the macOS ARM64 Node 22.x isolated SQLite check open. Both later runs at `cd974e8` passed that SQLite target.
- On Windows x64 with Node 22.22.1, post-merge typecheck, lint, build and clean tarball checks passed. `npm test` passed 96 tests with zero failures and one POSIX-only skip. Symlink and junction checks passed. Two PDFs indexed five pages, both were unchanged on refresh and `timeoutMs` returned three verified excerpts.

## Step 3.1c · closed by owner approval

- [Decision D6](DECISIONS.md#d6--step-31c-closure--2026-12-18) retains the provisional 64 MiB preparation allowance per refresh and the 500-page limit per PDF. The caller must still pass the allowance. No runtime change. CLI indexing and search were still proposals at Step 3.1c closure.
- [Root cause](STEP_03_01C_TEXT_EXTRACTION_INVESTIGATION.md) and [controlled experiment](STEP_03_01C_EXTRACTION_ACCURACY_EXPERIMENT.md) confirm a known limitation. A visible `żółć` in code may appear as `ż ó ł ć` in a single PDF.js item. No automatic joining or threshold changes. Preserve display text and source offsets.
- Windows x64, Node 22.22.1 at closure: typecheck and build passed. Initial npm test had 89 passes, two EPERM failures creating links and one POSIX skip. With the [temporary fixture](TESTING.md), 91 passed, zero failed and one POSIX test skipped. The symlink and junction tests ran as the ordinary user.

- **Step 3.1c — [real PDF validation](STEP_03_01C_REAL_PDF_VALIDATION.md) recorded.** Three Windows rounds on 369 and 1,479 pages passed all six 64 MiB preparation probes. At 1,479 pages the initial median refresh was 17.39 s, unchanged 69 ms and a 35-page version replacement 846 ms. Reader open took 1.74 s and warm hits 22.52 ms. Nine of ten target pages were retrieved. A Polish code token was split into spaced letters. Seven of nine complete excerpts matched independent extraction after NFC and whitespace removal. A one-byte-short refresh preserved the published database and suppressed stale evidence.

- **Step 3.1c — synthetic measurements recorded.** [Windows benchmark](STEP_03_01C_PERFORMANCE.md) on `07e0b52`, Node 22.22.1 and SQLite 3.51.2, three rounds of four synthetic sets (20–1600 pages). At 1600 pages median refresh took 3473 ms initially, 120 ms unchanged and 367 ms with one changed PDF. Median initial Node peak was 249.73 MiB, SQLite 33.30 MiB. Reader open took 821 ms and a warm five-hit query 12.3 ms. The large set required 76.35 MiB of preparation and all three 64 MiB probes declined publication.

### Step 3.1b · closure record

- **Step 3.1b — closed by owner approval.** [Read-only opening](ARCHITECTURE.md#step-31b--internal-reader) retains private storage checks, validates existing rollback-format databases and exposes only retrieval methods. A second process searched physical pages 2 and 3 without publishing. [Regression tests](../test/index-readonly.test.mjs) cover engine-level write refusal, stale evidence, concurrent publication, invalid stores, sidecars and recovery by a separate writer after process termination. No CLI commands or Step 3.1c work.
- **Local Windows x64, Node 22.22.1, SQLite 3.51.2.** Location and reader tests passed 10/10. Initial full run had two EPERM failures creating symlinks (89 passed, 1 POSIX skip). With the documented temporary links, 91/92 passed, 0 failed and 1 POSIX test skipped. Links and junctions were exercised under the ordinary user. Typecheck, build and diff checks passed. Biome failed to launch locally (spawnSync UNKNOWN). GitHub Actions ran Biome successfully on all 12 application targets.
- **[Pre-merge CI at d935f9a](https://github.com/Muhammed-21mustafa/-tracefolio/actions/runs/49759815361).** All 25 jobs passed in one run. Application verification passed 12/12 (Windows 4/4, Linux 4/4, macOS 4/4), isolated SQLite checks passed 12/12 and packaging passed 1/1. Each OS ran Node 22.22.1, 22.x, 24.15.0 and 24.x.

### Step 3.1a · closure record

- **Step 3.1a — closed by owner approval.** Application verification passed on all 12 Windows, Linux and macOS targets. At this stage two processes with different working directories reused the same [private index](../src/index/location.ts) through write-capable connections.
- **Windows ACL defect closed.** [Diagnosis](https://github.com/Muhammed-21mustafa/-tracefolio/actions/runs/49346163995) confirmed Administrators ownership on new databases and test directories across all four Windows targets. [238a3b0](https://github.com/Muhammed-21mustafa/-tracefolio/commit/238a3b014bbaaee895d8fe124d3030138f8c9cb8) sets the current user as owner at exclusive creation. [Access checks](../src/index/security.ts) still reject group-owned private entries.
- **Local Windows x64, Node 22.22.1 after the fix.** Of 85 tests, 84 passed, 0 failed and 1 POSIX permission test was skipped. Typecheck, build, lint and diff checks passed. Ordinary symlink creation required elevation (EPERM). UAC prepared only the two [fixture links](TESTING.md). Symlink and junction tests ran as the ordinary user. In-memory .NET descriptors covered foreign ownership and unsupported callback grants.
- **[Final pre-merge CI at 547fe68](https://github.com/Muhammed-21mustafa/-tracefolio/actions/runs/49751743494).** 24/25 jobs passed, including 12/12 application checks, 11/12 isolated SQLite checks and 1/1 packaging check. There were zero test failures. GitHub marked the workflow failed because it cancelled the SQLite job on macos-latest with Node 22.x before tests started due to hosted arm64 runner capacity.
- **[Earlier CI at 238a3b0](https://github.com/Muhammed-21mustafa/-tracefolio/actions/runs/49347295459/attempts/2).** All 12 isolated SQLite jobs passed, including macos-latest with Node 22.x. The three macOS application jobs that could not start then passed in the final pre-merge run. [Only docs/STATUS.md changed](https://github.com/Muhammed-21mustafa/-tracefolio/compare/238a3b0...547fe68) between runs. Production code, tests, dependencies and CI configuration were identical. Every target passed across the two runs. Neither run passed all 25 jobs on its own.
- **Step 2 closed by owner review.** Steps 2.1a, 2.1b, 2.2a, 2.2b, 2.2 and 2.3 are accepted. Keep MVP matching rules frozen. Backlog includes repeatable regex performance measurements, long malformed version strings and complex version suffix decisions.

- **Step 2.2a — reviewed.** The version-boundary regression reproduced two extra pages for `2.4` before the matcher fix. After the fix, Windows targeted search and refresh suites passed 39 checks with one POSIX permission check skipped. [Regression test](../test/index-search.test.mjs)
- **Step 2.2b — accepted.** [Version precedence](PHASE_03_02_VALIDATION_PLAN.md#step-22b-version-precedence) fixed an extra hit for `2.4` and missed hits for `v2.4` and `v1.2.4` in the new PDF. Windows, Node 22.22.1: 49 targeted checks passed, one POSIX check skipped. Full suite: 72 passed, one skipped, one failure creating a symlink (EPERM). The junction check passed.

- **Phase 01** — Local CLI and discovery work complete. [MVP security boundary](SECURITY.md) approved. Hosted checks are recorded below.
- **Passed** — Windows x64, Node 22.22.1, npm 10.9.4. Strict typecheck, lint, build, 3 CLI tests, dry-run inventory and real prepack. Clean offline install without development tools passed via Windows shim and direct Node in a Unicode path with spaces.
- **Artifact** — Private localdoc-mcp 0.1.0-dev.0. SHA-256 `623e82e9c298cdb12032b11ea24ea1e7648ae17bc5746e821100e11f17f888d7`.
- **Hosted CI** — Packaging and all 12 verification jobs passed for the CLI foundation at f166e65. npm publication, final package name and license remain open. [GitHub Actions run](https://github.com/Muhammed-21mustafa/-tracefolio/actions/runs/47570595085)
- **Discovery follow-up** — Windows x64 passed 6/6 tests with zero skips, typecheck, lint and offline package checks. UAC created only the two temporary symlinks. The ordinary user ran the suite outside the sandbox after junction creation was blocked inside it. Prepared fixtures were removed. The retained artifact above predates this internal module.
- **Phase 02.1** — Internal guarded byte reader complete. Windows x64 with Node 22.22.1 passed typecheck, lint, build and all 10 tests with zero skips. [File reading task](../tasks/PHASE_02_01_SAFE_FILE_READING.md)
- **Phase 02.2** — PDF.js 6.5.438 feasibility verified on Windows x64 with Node 22.22.1. Typecheck, lint, build and all 15 tests passed. A separate cache-only clean install without optional dependencies passed all five PDF test results with zero observed fetch or socket connects. [Feasibility results](../tasks/PHASE_02_02_PDFJS_FEASIBILITY.md)
- **Phase 02.3** — Physical page evidence, NFC search text and UTF-16 source mapping implemented. Windows x64 with Node 22.22.1 passed typecheck, lint, build and all 18 test results with zero skips. [Correctness task](../tasks/PHASE_02_03_TEXT_CORRECTNESS.md)
- **Phase 02.4** — Sequential streaming extraction, document and page limits, cooperative timeout and explicit outcomes implemented. Windows x64 with Node 22.22.1 passed typecheck, lint, build and all 24 test results with zero skips. [Resource limits task](../tasks/PHASE_02_04_RESOURCE_LIMITS.md)
- **Phase 03.1 design** — Architectural direction accepted. [Index design proposal](PHASE_03_01_INDEX_DESIGN.md)
- **Phase 03.2 feasibility spike** — Owner approved preparation outside a single atomic publication transaction (B), same-page literal search, and a 64 MiB measurement candidate for staging. See decision D6 for the subsequent provisional policy. [Windows report](PHASE_03_02_TECHNICAL_SPIKE_REPORT.md) · [Validation plan](PHASE_03_02_VALIDATION_PLAN.md)
- **Phase 03.2 source verification** — The isolated same-read and traceability tests passed. Later internal integration tests cover publication, source ranges and rejection of stale evidence.
- **Production index and search** — Internal SQLite publication, guarded source verification and same-page literal search are implemented. Step 2.1 added a bounded literal scan when ranked candidates run out and explicit rejection of unsupported outer punctuation. The Windows targeted run passed 66 tests, including 9 search tests. [Search integration tests](../test/index-search.test.mjs)
- **Step 2.1a** — Search and refresh share guarded read error handling. FTS5 and literal fallback share a 128-unique-page budget. The Windows targeted run passed 72 tests, including 15 search tests. [Search integration tests](../test/index-search.test.mjs)
- **Step 2.1b** — Only the reader's own change error maps to `source_changed`. A filesystem code on a `TypeError` leaves the error intact. Windows targeted verification passed 77 checks. One POSIX permission check was skipped. [Search integration tests](../test/index-search.test.mjs) · [Refresh integration tests](../test/index-refresh.test.mjs)
- **Steps 2.2 and 2.3 · 2026-12-11** — The [exact-match rules](PHASE_03_02_VALIDATION_PLAN.md#step-22-exact-match-rules) have production integration coverage. The default test command includes both index suites. Windows x64, Node 22.22.1 targeted run: 38 passed, 0 failed, 1 POSIX permission check skipped. Full ordinary-user run: 61 passed, 1 failed, 1 skipped. Creating a file symlink failed with EPERM before discovery ran. The junction check passed outside the sandbox.
- **Phase 03.2 driver validation** — Windows x64, Node 22.22.1, SQLite 3.51.2 passed 18 isolated checks with zero skips. All 12 hosted SQLite cells passed 18 checks each with zero failures or skips. Driver qualification is complete. The owner selected `node:sqlite` for the MVP. [Decision D4](DECISIONS.md#mvp-sqlite-driver) · [Hosted results](PHASE_03_02_TECHNICAL_SPIKE_REPORT.md#hosted-driver-qualification)

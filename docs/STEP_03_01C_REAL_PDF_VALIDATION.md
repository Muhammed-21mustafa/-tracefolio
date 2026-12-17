# Step 3.1c · Real technical PDF validation

> Closed 2026-12-18 under [decision D6](DECISIONS.md#d6--step-31c-closure--2026-12-18). The findings and recommendations below reflect the study at the time it ran.

16 December 2026 · production baseline `07e0b52` · original measurement record

Both collections published in all three 64 MiB trials. On 1,479 pages the initial refresh took 17.39 s, an unchanged refresh 69 ms and a single replacement 846 ms (medians before opening costs). One visible code token was lost in extraction. The measurements support keeping the budget decision open.

## Sources

The [source manifest](../benchmarks/real-sources.json) records the exact download URLs, byte counts, filenames, permissions and full SHA-256 values. The driver rejects changed downloads. The upstream files can change, especially the R development manual. No PDFs or indexes are included. Local, noncommercial evaluation only.

| ID | Publication and download | Physical pages | Permission checked |
|---|---|---:|---|
| java | Pat Morin, [Open Data Structures, Java](https://opendatastructures.org/ods-java.pdf) | 334 | [Author's CC Attribution notice](https://opendatastructures.org/) |
| data | R Core Team, [R Data Import/Export 4.6.2](https://cran.r-project.org/doc/manuals/r-release/R-data.pdf) | 35 | Manual p. 2 permits copying with notices retained |
| cpp | Pat Morin, [Open Data Structures, C++](https://opendatastructures.org/ods-cpp.pdf) | 336 | [Author's CC Attribution notice](https://opendatastructures.org/) |
| core | Free Software Foundation, [GNU Coreutils 9.12](https://www.gnu.org/software/coreutils/manual/coreutils.pdf) | 326 | GNU FDL 1.3 or later, p. 2 |
| polish | Charles R. Severance, translated by Andrzej Wójtowicz, [Python dla wszystkich](https://py4e.pl/translations/PL/py4e-pl-a4-latest.pdf) | 202 | [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/), p. 2 |
| exts | R Core Team, [Writing R Extensions](https://cran.r-project.org/doc/manuals/r-release/R-exts.pdf) | 246 | Manual p. 2, same R permission |
| next | R Core Team, [R Data Import/Export 4.7.0 development build](https://cran.r-project.org/doc/manuals/r-devel/R-data.pdf) | 35 | Manual p. 2, same R permission |

Small uses java and data (369 pages, 1.73 MiB). Large adds cpp, core, polish and exts (1,479 pages, 9.07 MiB). Six files allowed a shared two-file subset, multilingual content and different layouts without padding. Java and C++ editions overlap in subject and prose. The collection includes Polish and English, including English code in Polish prose. No claim of five-language coverage. Each changed run replaces data with next at the same path. Neither set counts both versions at once.

## Measurement method

[Raw runs](../benchmarks/real-windows.jsonl) · [driver](../benchmarks/real.mjs) · [summary](../benchmarks/real-summary.mjs) · [evidence checks](../benchmarks/real-evidence.mjs) · [observed evidence](../benchmarks/real-evidence.json)

All rows share Windows NT 10.0.26300 x64, Intel Core i7-14700HX, 28 logical CPUs, 15.71 GiB visible RAM, 4.67 GiB initially free, Node 22.22.1 and SQLite 3.51.2. Three rounds, small then large, reversed in round two. Each of 30 operations uses a fresh Node worker and production storage checks. Each round and set starts with a new private store. Fixtures were prepared outside measured intervals. OS caches, power state and competing desktop work were uncontrolled. No disk-cold or cross-platform inference.

Each standard writer received an explicit 128 MiB experiment ceiling to match the synthetic comparison. Each 64 MiB probe started with original PDFs and a separate empty store. All 24 writer calls checked status, coverage, source hashes, physical counts and unchanged counts. Each reader opened the updated store in a separate process. The first query requested five verified `ArrayStack` hits. Five repeats alternated with five `absentSetting` misses on that connection. Warm figures summarize three within-process medians. All 36 positive calls returned five hits and all 30 misses produced zero hits with `incomplete / search_budget`. The literal fallback reached the 128-page allowance. These are partial searches, never proof of absence.

### Elapsed milliseconds

Cells show median [min–max] across three runs. Open includes security checks and SQLite. Refresh starts after opening. Writer total spans worker launch to exit including validation, closing and instrumentation. First search total spans worker launch through the first verified response, measured using aligned process time origins. No CLI rendering or PDF generation is included. Medians of components need not add to the median total.

| Pages | Operation | Open | Refresh or first query | Total wait |
|---:|---|---:|---:|---:|
| 369 | Initial | 1450 [1409–4196] | 1803 [1798–5329] | 3398 [3375–9908] |
| 369 | Unchanged | 723 [701–1651] | 22.5 [22.2–36.2] | 895 [864–1964] |
| 369 | Replace 35 pages | 732 [710–1683] | 330 [323–903] | 1210 [1178–2943] |
| 369 | Reader | 787 [759–1781] | 18.0 [17.2–41.1] | 945 [928–2184] |
| 369 | Initial, 64 MiB | 1443 [1413–3305] | 1868 [1764–5034] | 3463 [3331–8719] |
| 1479 | Initial | 3233 [3169–3324] | 17390 [17172–17877] | 20975 [20588–21584] |
| 1479 | Unchanged | 1631 [1548–1745] | 68.9 [66.9–104.8] | 2092 [1946–2204] |
| 1479 | Replace 35 pages | 1631 [1607–1663] | 846 [829–861] | 2864 [2774–2883] |
| 1479 | Reader | 1737 [1621–1761] | 52.5 [48.1–56.8] | 2130 [2017–2142] |
| 1479 | Initial, 64 MiB | 3148 [1520–3294] | 17122 [6382–17287] | 20809 [8097–20821] |

| Pages | Warm hit ms | Warm miss ms |
|---:|---:|---:|
| 369 | 6.04 [5.26–9.43] | 32.71 [31.17–52.21] |
| 1479 | 22.52 [20.05–24.20] | 249.53 [233.23–284.75] |

### Memory and storage

Peak Node resident memory is the worker high-water mark reported by `process.resourceUsage().maxRSS` after close, converted from KiB. It includes process initialization, JS, native allocations and SQLite. It excludes the parent, PowerShell child processes and system cache. Search peaks cover the whole sequence. Disk figures are median logical database lengths after close, excluding transient journals.

| Pages | Operation | Peak MiB median [min–max] | SQLite MiB | Preparation bytes |
|---:|---|---:|---:|---:|
| 369 | Initial | 167.55 [167.33–167.75] | 4.46 | 11,722,460 |
| 369 | Unchanged | 60.49 [60.37–60.62] | 4.46 | 1,440 |
| 369 | Replace | 95.70 [95.54–95.71] | 4.52 | 1,459,832 |
| 369 | Search | 71.09 [70.25–71.13] | 4.52 | — |
| 369 | Initial, 64 MiB | 167.46 [167.31–168.37] | 4.46 | 11,722,460 |
| 1479 | Initial | 294.27 [287.62–311.88] | 22.76 | 57,127,646 |
| 1479 | Unchanged | 66.31 [66.16–66.34] | 22.76 | 4,328 |
| 1479 | Replace | 99.09 [96.88–100.40] | 22.77 | 1,462,720 |
| 1479 | Search | 72.14 [71.66–72.48] | 22.77 | — |
| 1479 | Initial, 64 MiB | 269.14 [261.99–304.30] | 22.76 | 57,127,646 |

## Evidence fidelity

Independent Xpdf 4.00 layout output supplied reference pages. Poppler renders were visually inspected for Java pages 35, 44, 45 and Polish page 82. File-filtered searches used a ten-hit limit. The first eight targets were selected before searching. Page 81 was added as a positive control after the page 82 miss. Page 1 of the new release checks replacement. Ranges are zero-based, half-open UTF-16 units in the original extracted display text.

| Source and physical page | Target | Match | Excerpt | Entire excerpt found in Xpdf after NFC and whitespace removal |
|---|---|---|---|---|
| java 35 | Summary of List and USet implementations | 615–655 | 335–659 | No |
| java 44 | A sequence of add | 221–238 | 0–401 | No |
| java 45 | void resize | 560–571 | 266–866 | Yes |
| data 1 | 4.6.2 | 29–34 | 0–59 | Yes |
| cpp 1 | C++ | 25–28 | 0–53 | Yes |
| core 61 | sha256sum | 213–222 | 0–600 | Yes |
| polish 81 | żółć, decomposed query | 2601–2605 | 2303–2822 | Yes |
| polish 82 | żółć, decomposed query | missed | — | — |
| exts 139 | R_registerRoutines | 1169–1187 | 878–1478 | Yes |
| next 1 | 4.7.0 | 29–34 | 0–77 | Yes |

Nine of ten target pages were retrieved. All nine checked hits matched the intended file, document ID, SHA-256, physical page and original display slice from a separate guarded read and PDF.js extraction. The matched slice normalized to the requested phrase inside the excerpt. Seven entire excerpts also matched the independent text stream under the stated comparison. Reusing PDF.js verifies round-trip consistency but cannot establish visual fidelity. Several searches returned valid evidence with an incomplete warning, recorded in the raw checks. The sample is too small and targeted for a general accuracy estimate.

- On page 82 Xpdf and the render show a contiguous Polish word in code. PDF.js display text contains `ż ó ł ć` and search text lacks the contiguous token. Page 81 prose matched the same NFD query. The loss precedes exact matching. Do not globally remove internal spaces.
- Java page 35 retains the table caption and row text but loses visual cell boundaries and superscript positions. Page 44 retains the diagram caption and operation labels but joins a heading to a label and loses arrow relationships. Java page 45 preserves `void resize() {`. A physical page can differ from its printed label, e.g. page 45 displays 33.
- Across the original six sources, 808/1479 full page streams agreed with Xpdf after NFC and whitespace removal. This comparison tolerates spacing loss. Differences can reflect order, ligatures or symbols in either extractor. It is not a page accuracy score. PDF.js produced 23 pages without extractable text, including blank pages. No scan classification was inferred.
- No independently licensed original scan was included. A separate image-only control used the rendered Java page 44 (Pat Morin, CC BY, converted to an image PDF). Physical page 1 returned `no_extractable_text`. SHA-256 is recorded under `imageOnly`. This control is outside timings. No OCR.

## Why the preparation figures differ

[Refresh accounting](../src/index/refresh.ts) charges each metadata call 128 bytes plus two bytes per UTF-16 unit of supplied strings. It counts prior snapshot records, candidates, statuses, digests, reasons and removed IDs as applicable. Changed pages add display text, search text and 384 bytes per mapping span. Unchanged pages avoid that charge. PDF byte arrays, parser working sets, runtime overhead, database caches, actual JS object layouts and peak native memory have no direct charge.

| Initial accounting component | Synthetic 1600 | Real 1479 |
|---|---:|---:|
| Candidate and document records | 23,164 | 3,364 |
| Page record overhead and status strings | 217,600 | 201,834 |
| Display and search text | 21,454,012 | 12,406,096 |
| Mapping allowance | 58,368,000 | 44,516,352 |
| Total bytes | 80,062,776 | 57,127,646 |
| Total MiB | 76.35 | 54.48 |

The [synthetic generator](../benchmarks/index.mjs) produces 48 lines with 47 internal breaks per page. Reconstructing 95 spans per page yields 152,000 spans and 5,363,503 UTF-16 units per text representation. This reproduces the original successful run's total exactly. The real extraction counted 115,928 spans and 6,203,048 combined text units. The first independent calculation understated the total by 690 bytes because 23 empty pages each used a 15-unit longer status string. Counting actual statuses reproduced the production total.

The synthetic 64 MiB runs stopped when a metadata or span charge exceeded the remaining preparation allowance, before publication. Historical logs do not identify the exact failing charge. The 76.35 MiB figure comes from successful higher-ceiling runs. Real large probes had 9.52 MiB of accounting headroom despite peak Node memory exceeding 260 MiB. No fixed page threshold follows from either set.

**Atomicity check on a populated store.** With the real replacement pending, a 1,462,719-byte allowance returned `incomplete / preparation_budget` with no publication. Database SHA-256 and generation were unchanged. Searching for the old version suppressed its evidence with `unverified_source`. At exactly 1,462,720 bytes publication advanced once and the new version matched. This checks budget rejection, not power-loss recovery.

## Comparison and recommendation

Compared with the [synthetic results](STEP_03_01C_PERFORMANCE.md), 369 real pages took 1.80 s versus 0.92–1.08 s for 400 synthetic pages. At 1479 versus 1600 pages, first refresh rose from 3.47 to 17.39 s and peak median from 249.73 to 294.27 MiB. Warm hits rose from 12.3 to 22.5 ms and bounded misses from 147.7 to 249.5 ms. Unchanged refresh fell from 120 to 69 ms with six rather than forty files. The real index was smaller (22.76 versus 33.30 MiB). These are different workloads, queries and host conditions. The wide 64 MiB timing ranges preclude attributing differences to a single cause.

Keep both ceilings experimental. No schema, security or matching change is justified by these measurements alone. Opening dominated short operations. Profile validation and process startup separately before optimizing. Preserve incomplete warnings. Prioritize a focused extraction review of spaced code glyphs and compare additional layouts before any text reconstruction change. Define a target machine and collection before selecting a preparation default. Step 3.1c subsequently closed under decision D6.

## Reproduction

Use the manifest's file stems plus `.pdf` in a scratch directory outside the repository. Verify hashes and retain license notices. Run `npm run build`, then `node benchmarks/real.mjs <directory>` and capture only JSON object lines from stdout. The [summary](../benchmarks/real-summary.mjs) reads the recorded JSONL file and prints min/median/max. Each worker includes the experimental SQLite warning on stderr on this Node version.

For evidence generate same-stem text files with `pdftotext -enc UTF-8 -layout input.pdf output.txt`. Render Java physical page 44 with `pdftoppm -f 44 -l 44 -singlefile -scale-to 800 -png input.pdf java44`. The existing Pillow 12.3 installation saved the RGB rendering as raster.pdf at 96 dpi with creation and modification dates set to 2026-01-01. Renderer differences may change the derivative hash. Run `node benchmarks/real-evidence.mjs <directory>` against the recorded charge for the same baseline. Inspect the JSON for missed targets and independent differences even when assertions pass.

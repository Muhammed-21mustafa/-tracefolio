# Step 3.1c · Letter spacing in a Polish code listing

> Closed 2026-12-18 under [decision D6](DECISIONS.md#d6--step-31c-closure--2026-12-18). The findings and recommendations below reflect the study at the time it ran.

18 December 2026 · Windows x64 · Node 22.22.1 · pdfjs-dist 6.5.438 · production baseline 07e0b52 · investigation only

## Finding

PDF.js infers spaces from glyph positioning **inside one text item**. The four relevant glyphs decode correctly. Tracefolio preserves the spaces already present in that item. Changing the item join separator cannot recover the word.

The [source](https://py4e.pl/translations/PL/py4e-pl-a4-latest.pdf) is Charles R. Severance's *Python dla wszystkich*, translated by Andrzej Wójtowicz, CC BY-NC-SA 3.0. SHA-256 `6b498d09ba83ad24d9e0388b637e1b28211518f5981697e3bc1a860599ce3d48` matches the [previous manifest](../benchmarks/real-sources.json). The book has 202 physical pages. Physical page 82 carries printed label 72. All page references below are physical.

## Evidence chain

1. A Poppler render and Xpdf layout extraction both show the contiguous expression `fhand_pl1.write("żółć")`. Xpdf also loses some single quotes elsewhere on this page. It provides a comparison, not a universal reference.
2. Inspection of the decoded PDF content stream with the existing pypdf installation shows a Type 1 LMMono9-Regular font at 8.9664 units. The glyphs are drawn separately with numeric TJ adjustments. No literal space character occurs between those four letters. Although the font has no explicit ToUnicode map, PDF.js showText operators decode the sequence as `[-105,"ż"] [-105,"ó"] [-105,"ł"] [-105,"ć"]`. This excludes a wrong character mapping for this occurrence.
3. In the installed `node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs` inspect TRACKING_SPACE_FACTOR, SPACE_IN_FLOW_MIN_FACTOR, compare-as-you-go horizontal advance handling and addFakeSpaces (around lines 41862–41866, 42103–42123 and 42244). For this horizontal run, -105 advances by 0.105 em, about 0.9415 units. This exceeds the 0.102 em tracking threshold (about 0.9146) and falls inside the in-flow range ending at 0.6 em. The worker appends a space within the active item. The dot uses -147 and -140 around it, while most letters in the identifier use -94 or -95 and letters within write use -87 or -88. This explains the selective splitting.
4. The raw PDF.js item already contains `fhand_pl1 . write ( " ż ó ł ć " )`. The word stays spaced with disableNormalization both true and false. [Tracefolio extraction](../src/pdf/extract-text.ts) appends item.str and an optional newline. Concatenating PDF.js items with this rule reproduced every display unit on both pages. [Normalization](../src/pdf/normalize-text.ts) preserves single internal spaces. NFC cannot remove them. The contiguous literal is therefore absent before FTS5 and exact matching.
5. Controlled local copies of page 82 were generated with pypdf using the same page resources and replacing only the byte pattern `[-105(` in the decoded content stream before serialization. Production extractPdfText was run on each. Both write calls behaved alike. The unchanged one-page copy controlled for reserialization. Copies were temporary and excluded from the repository.

| Adjustment | Observed substring after write | Interpretation |
|---|---|---|
| -105, control | `( " ż ó ł ć " )` | Reproduces the original |
| -100 | `("żółć")` | Below tracking threshold |
| -110 | `( " ż ó ł ć " )` | Above threshold |

The experiment establishes the cause for this file. It cannot establish that every gap of this size is accidental. The spaces around the dot persisted even at -100 because those adjustments were unchanged.

## Reproduction and tests

Use the existing build and run `node benchmarks/text-extraction.mjs <path-to-original-pdf>`. The [isolated diagnostic](../benchmarks/text-extraction.mjs) pins the file digest before extraction. It characterizes the current failure, so its successful exit does not mean page 82 is searchable. The operator layout assertion is specific to this document and PDF.js version. The temporary variants and independent render were separate manual controls.

- All 13 matcher and normalization controls passed. Coverage includes NFD after an emoji (original UTF-16 range [3,10)), Turkish dotted I, French accents, a quoted literal, dotted identifiers, C++, separated plus signs, decimal punctuation, operators, HTTP 404, isolated letters and a line break. These string controls do not exercise PDF font handling. The two real pages exercise the production reader of PDF bytes at the extraction stage and independent PDF.js item and operator inspection.
- Physical page 81 matched the prose word at display [2601,2605). Page 82 missed the contiguous query. Its first spaced word occupies display [201,208). These are zero-based half-open UTF-16 offsets. The [previous production search](../benchmarks/real-evidence.json) returned only page 81. This diagnostic did not rerun SQLite search.
- A global whitespace deletion would create false positives such as `a b` → `ab`, `C + +` → `C++`, `2 . 4` → `2.4` and `data\nbase` → `database`. A monospaced font can also contain genuine spaces, including within string literals. Geometry alone cannot always distinguish intent.

## Options for review

| Approach | Benefit | Cost or risk |
|---|---|---|
| Preserve current behavior and document the miss | Keeps citations literal and stable | Some visible code will remain undiscoverable |
| Change item joining or toggle PDF.js normalization | Small surface | Experiment rules both out for this occurrence |
| Delete spaces or change global PDF.js thresholds | Recovers some words | False joins across words, operators, tables and string literals. Global thresholds also create maintenance risk |
| Evaluate a separate, conservative search representation using glyph runs and positioning | Can distinguish explicit spaces from some layout adjustments while retaining the original display | Requires operator alignment, negative controls and bounded processing. Positioned gaps can still be intentional |
| Replace the extractor | Independent Xpdf output recovers this word | Other punctuation losses observed. New distribution, security and offset risks |

**Original recommendation.** Keep the current production path. First run an offline comparison on additional unrelated books and fonts, with labeled positive and negative examples. Use the original display stream as immutable evidence. Evaluate a candidate search representation only when glyph order, font, baseline, spacing and original character ranges can be reconciled. Reject ambiguous reconstruction. Do not introduce a Polish-specific replacement, universal gap cutoff or matcher exception.

A future recovered four-unit term would need to project to the full seven-unit display interval [201,208), including internal gaps. Each retained letter needs its own source correspondence or an equivalent proven mapping. A start-plus-four slice would be wrong. Preserve page identity and digest, and quote the actual display slice. A recovered match should be distinguishable from a literal hit. Never merge across pages or lines. Changes to indexed search text or spans would require a consistent projection during refresh, candidate retrieval and search-time revalidation, an index rebuild/version decision, and new preparation and latency measurements. No such change was made.

Before considering production use, require recovery of both write calls alongside the unchanged prose control, accurate highlighting for NFC/NFD and surrogate pairs, and no false joins in the labeled negative set. Include genuine spaced strings, one-letter variables, punctuation, mixed fonts, columns, page boundaries and formulas. Compare against independent renderings, measure misses and false joins on held-out pages, then verify real FTS5 retrieval, exact matching, excerpt boundaries, digest checks and stale-source exclusion. A successful single-book experiment is insufficient for rollout.

Step 3.1c subsequently closed under decision D6.

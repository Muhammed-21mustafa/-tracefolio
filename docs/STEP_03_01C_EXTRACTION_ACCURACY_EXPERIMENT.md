# Step 3.1c · Can glyph spacing identify artificial spaces?

> Closed 2026-12-18 under [decision D6](DECISIONS.md#d6--step-31c-closure--2026-12-18). The findings and recommendations below reflect the study at the time it ran.

18 December 2026 · original experiment record · production baseline 07e0b52

**Decision accepted. Do not adopt this rule.** The candidate recovered both Polish write calls and 7 of 10 labeled real fragments overall. It also removed intentional spaces in 6 of 12 deliberately challenging negative controls. A correct source range cannot make an incorrectly reconstructed word valid evidence.

## Inputs and labeling

[Previous investigation](STEP_03_01C_TEXT_EXTRACTION_INVESTIGATION.md) · [Pinned sources and hashes](../benchmarks/real-sources.json) · [Experiment](../benchmarks/spacing-experiment.mjs) · [Raw cases and timings](../benchmarks/spacing-results.json)

The three original PDFs matched their previous SHA-256 values. Physical pages refer to PDF order. Poppler renders were reviewed alongside the original PDF.js output to label expected strings **before scoring the candidate**. This was a targeted sample, not a blind random draw. The labels and occurrence choice (first exact display occurrence per labeled fragment) are in the script.

| Source | Pages | Layout | Broken targets | Intentional-space controls |
|---|---|---|---:|---:|
| Charles Severance, Polish translation by Andrzej Wójtowicz, [Python dla wszystkich](https://py4e.pl/translations/PL/py4e-pl-a4-latest.pdf), CC BY-NC-SA 3.0 | 81–82 | Monospaced listings, traceback, Polish prose | 10 | 11 |
| Pat Morin, [Open Data Structures, Java](https://opendatastructures.org/ods-java.pdf), CC BY | 35, 44, 45 | Table, diagram labels, Java statements, proportional prose | 0 | 13 |
| Free Software Foundation, [GNU Coreutils](https://www.gnu.org/software/coreutils/manual/coreutils.pdf), GFDL 1.3+ | 12, 61 | Options, command syntax, punctuation and prose | 0 | 9 |
| In-memory PDF with ten fixed examples per font | 1 | Courier and Helvetica | 8 | 12 |

The Java and GNU pages test preservation. No visually confirmed split positives were labeled on them. Positive transfer across unrelated real books remains unproven. The constructed cases isolate font and spacing effects and intentionally overrepresent difficult gaps. Their failure rate is not an estimate of frequency in published manuals.

## Frozen experimental rule

1. Read the selected pages with the installed PDF.js 6.5.438 production options, preserving item strings and end-of-line markers. A separate extractPdfText run matched the display strings and physical numbers of all seven original pages.
2. Obtain the PDF.js operator list and align the sequence of non-whitespace Unicode glyphs with display characters by order. All eight pages aligned globally. A unique substring fallback exists in the experiment but was not exercised. This is a simplified model of horizontal TJ positioning, not a full replay of transformation matrices.
3. Consider single internal spaces only in left-to-right horizontal items with the same font on both sides. Reject explicit whitespace glyphs, item boundaries and discontinuities such as text moves. Use the accumulated negative TJ adjustment as a gap estimate. Remove a space in a separate buffer only at 102–160 thousandths of an em. The lower bound follows the prior worker inspection. The trial upper bound includes the known 105–147 adjustments with a small margin. It is a hypothesis, not a calibrated font metric.
4. Score the resulting fragment against the visually labeled target, including punctuation and spaces. Partial repair counts as failure. For negatives any deleted space counts as a damaged expression. Keep per-unit original UTF-16 positions in a parallel array. No alternate text enters storage, FTS5, production normalization or the matcher. Normalization executes for cost only. This measures text reconstruction rather than full search recall.

## Results

| Group | Fully recovered | Negative expressions damaged | Intended spaces removed |
|---|---:|---:|---:|
| Polish p. 81 | 2/4 | 0/4 | 0 |
| Polish p. 82 | 5/6 | 0/7 | 0 |
| Java | No positives | 0/13 | 0 |
| GNU | No positives | 0/9 | 0 |
| Real, pooled | 7/10 (70%) | 0/33 (0%) | 0/59 |
| Courier stress cases | 3/4 | 3/6 | 4/7 |
| Helvetica stress cases | 3/4 | 3/6 | 4/7 |
| Controlled, pooled | 6/8 (75%) | 6/12 (50%) | 8/14 (57.1%) |

Unchanged extraction recovered none of the deliberately split targets and removed no further spaces. Two separate scoring processes produced identical case records. This establishes repeatability on the selected inputs only.

- Recovered targets included both write calls, two dotted filenames, a read call, a close call and the cp1252.py filename. Two print calls retained a space before the opening parenthesis. The UTF-8 fragment remained split. Recovery was not uniform even in one listing.
- Across real pages the candidate deleted 205 spaces, all in the Polish book. **169 deletions fell outside the labeled fragments** (111 on p. 81 and 58 on p. 82). These were not counted as correct or incorrect. Zero errors on the labeled real negatives does not establish global safety.
- In both fonts a 120-unit gap could represent either a tracked token or two intentional one-letter labels. The two rows use identical glyphs and TJ adjustments with opposite intended boundaries. Geometry alone cannot choose correctly for both. At 140 units the candidate fused two words into one. At 150 it removed the spaces around a plus operator. Explicit HTTP spacing, wide columns and a 330-unit word gap survived. At 180, C++ remained split. Raising the threshold would still include the observed false joins.
- The same stress failures appeared with monospaced and proportional fonts. Font class alone cannot resolve these cases. The experiment provides no basis for changing global PDF.js spacing constants.

## Source mapping

All 13 fully recovered test fragments (seven real and six controlled) mapped to their original half-open display intervals. The diagnostic checked the retained UTF-16 sequence and both endpoints for each labeled occurrence. It did not infer a display end by adding the compact query length. The source of a recovered expression still contains its original spaces.

| Polish p. 82 | Original display interval | Retained offsets for żółć | Word interval |
|---|---|---|---|
| First write call | [179,212) | 201,203,205,207 | [201,208) |
| Second write call | [716,749) | 738,740,742,744 | [738,745) |

The word offsets were also inspected separately against the full production extraction. The candidate mapping covers deletion only. This does not validate composed mappings after NFC, arbitrary surrogate-pair cuts, reordered glyphs, multi-column reading order, excerpt generation or real retrieval. Mapping a false join accurately would still misrepresent user intent.

## Cost on the selected pages

Windows x64, Node 22.22.1, PDF.js 6.5.438. Six paired trials alternated baseline-first and candidate-first order. Each measurement used a fresh process for all eight pages across four PDFs, including the in-memory control. The timer starts after input loading and hash verification and includes document opening, extraction, ordinary normalization, cleanup and destruction. The candidate additionally builds operator lists, aligns glyphs, constructs the mapped projection and runs normalization on it. No collection indexing or query timings. Peak Node RSS includes process initialization and input bytes. File caches, system activity and garbage collection were uncontrolled.

| Metric | Baseline median [min–max] | Candidate median [min–max] | Difference of medians |
|---|---:|---:|---:|
| Elapsed ms | 312.1 [298.8–322.0] | 444.9 [430.0–474.5] | +132.8 ms (+42.6%) |
| Peak RSS MiB | 107.0 [103.5–107.7] | 128.9 [127.1–129.7] | +21.9 MiB (+20.4%) |

These figures include the cost of this prototype's repeated string searches and per-unit arrays. They do not establish a linear per-page cost, whole-library RAM requirement or production performance bound.

## Reproduction and recommendation

With the existing build, place the three hash-matched originals in an external directory as polish.pdf, java-full.pdf and core-full.pdf. Run `node benchmarks/spacing-experiment.mjs <directory>`. The last output object contains checks and timing pairs. A successful process exit represents completed measurements and reproducible checks, not a passing product gate. No test PDFs are committed.

Keep the current extraction and its known limitation. No automatic repair is recommended. If a future requirement warrants revisiting this, obtain independently labeled positives across unrelated layouts, audit every changed gap in held-out pages, require an explicit abstention path for ambiguous cases and test the composed evidence mapping end to end. Do not tune a threshold against these same examples. Step 3.1c subsequently closed under decision D6.

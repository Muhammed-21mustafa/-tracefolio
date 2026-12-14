# Phase 03.2 — Review decisions and validation plan

This addendum follows the [Windows spike](PHASE_03_02_TECHNICAL_SPIKE_REPORT.md). Its historical results stand. All checks below are proposed and unrun. Production implementation remains unauthorized.

**Approved B.** Prepare changes outside the publication transaction. Publish the entire refresh atomically. Preserve path identity, physical pages, complete display/search text and mappings, one FTS5 row per page, bounded page-local excerpts and per-query SHA-256 verification of each distinct evidence source. Keep the temporary 500-page processing budget. node:sqlite remains a candidate.

## 1. Size the preparation budget from measurements

The 32 MiB input and 4 million extracted UTF-16 units per PDF cannot bound a collection. Two strings of 4 million units each represent roughly 16 MB at two bytes per unit, before mapping and object overhead. Many tiny changes can cost more in metadata than in text. The blob experiment measured journal size, with no extraction or staging memory measurement.

Propose one preparation at a time with a deterministic retained-byte budget per refresh. Count changed page text in both forms, source spans, paths, digests, outcomes, deletions, discovery bookkeeping and allocated buffer capacity. For object-backed data charge two bytes per string unit plus calibrated overhead per object, span and collection entry. Count shared backing storage conservatively. Reserve before retaining each increment or copying, use checked arithmetic and release PDF bytes promptly. Separately reserve working room for one active PDF, normalization, temporary encodings, SQLite binding/cache and permitted concurrent reads. A check after extraction cannot cap allocations inside PDF.js. RSS is an observation, not an enforced ceiling.

**Calibration gate.** Agree on a minimum supported machine and process memory target M. In fresh processes measure worst baseline B, transient working set W above baseline and retained staging, and peak retained-memory amplification k per charged byte (at least 1). Reserve explicit headroom H for GC and variability. Trial budget ≤ (M − B − W − H) / k, using conservative maxima across runners. If headroom is exhausted, withhold a default. Validate against independent workloads before selecting a rounded-down value. Avoid deriving a default from installed RAM alone.

Measure peak RSS including native allocations, heap, external/buffer memory without double-counting, charged bytes, elapsed time, journal/disk usage and publication lock duration. Compare cold and repeated refreshes, full versus incremental, many tiny/empty pages, dense mappings, mixed scripts, near-limit PDFs and deletion-only changes. Include overlapping reader activity. Record hardware, repetitions, median and worst observations.

**Acceptance.** With small injected budgets test one byte below, exactly at and one above the cap, including overflow on the last record. Accept equality. On excess discard preparation, release resources and report a refresh budget failure. No partial commits or invalid-PDF classification. Preserve the previous snapshot, disclose incomplete freshness and suppress changed/deleted/unreadable evidence. Recheck base revision and root before publication. Test conflict, cancellation, injected commit failure and retry from a fresh snapshot. A first library larger than the cap may remain unindexed. Consider private disk staging only if measurements justify its privacy, disk and cleanup costs.

## 2. Search coverage and grammar

The spike used 26 synthetic rows and 11 fixed queries. Its gold lists were independent but the full scan and candidate filter shared a regex. Negative rows such as 2.4.1 and HTTP status 404 were never queried in reverse. Ranking was checked for one query. No real multilingual PDF-to-citation or bounded top-k path was exercised.

### Approved MVP rules and expected outcomes

These rules supersede the corresponding proposals in the design and spike. Match literally and case-sensitively in NFC search text. Preserve accents and original displayText. No numeric conversion, version aliases or approximate matching. Treat lowercase v and attached version suffixes as significant. Identifier continuations include Unicode letters, combining marks, digits, underscore and dollar on either side. HTTP expressions require uppercase HTTP, normalized whitespace and exactly three ASCII digits on one physical page.

Each cell lists separate page fixtures. Accept means a verified match. Reject means no match for that query, even if FTS returns the page. Escapes denote actual Unicode characters or whitespace. Run distinct spelling pairs in reverse as well.

| Query | Accept | Reject |
|---|---|---|
| `2.4` | `2.4` | `v2.4`, `2.40`, `2.4.1`, `1.2.4`, `02.4`, `2 4`, `2,4`, `2.4-beta`, `2.4+build` |
| `v2.4` | `v2.4` | `2.4`, `V2.4`, `v2.40`, `v2.4.1` |
| `2.4-beta` | `2.4-beta` | `2.4`, `2.4+build`, `2.4-Beta`, `2.4-beta2` |
| `2.4+build` | `2.4+build` | `2.4`, `2.4-beta`, `2.4 build`, `2.4+build2` |
| `connectionTimeoutMs` | `connectionTimeoutMs` | `connectiontimeoutms`, `ConnectionTimeoutMs`, `connectionTimeoutMsExtra`, `şconnectionTimeoutMs`, `connectionTimeoutMs9`, `_connectionTimeoutMs`, `connectionTimeoutMs$`, `connectionTimeoutMs\u0338` |
| `réseau` | `réseau`, `re\u0301seau` | `reseau`, `Réseau` |
| `Straße` | `Straße` | `Strasse` |
| `año` | `año` | `ano` |
| `HTTP 404` | `HTTP 404`, `HTTP\t404`, `HTTP\n404`, `HTTP\u00A0404` | `HTTP 500`, `HTTP status 404`, `HTTP-404`, `HTTP 4040`, `http 404`, `HTTP ４０４`, HTTP on page 1 and 404 on page 2 |

### Step 2.2 exact-match rules

The production integration suite checks the extracted pages of `search-terms.pdf` against expected physical page numbers and original UTF-16 ranges.

- `C`, `C++`, `C#` and `.NET` are distinct, case-sensitive terms. After an attached `++` or `#`, consecutive plus and hash characters and a following identifier continuation belong to the same token. Thus `C++` excludes `C+++` and `C++17`, and `C#` excludes `C##`. A leading dot is part of `.NET` at a word boundary. `.NET` excludes `ASP.NET` and `.NETCore`.
- An attached version suffix starts with a sign followed by a letter or digit. A trailing hyphen alone terminates the version, so `2.4` matches the first three characters of `2.4-`. It excludes `2.4-beta`, `2.4+build`, `2.40` and `2.4.1`. The full query `2.4.1` excludes `2.4.10`.
- `timeoutMs` matches a whole identifier, including the member in `obj.timeoutMs`. `HTTP status` matches successive terms separated by normalized whitespace on the same page. Case, punctuation and intervening words remain significant. NFC-equivalent queries return the literal display span, including combining marks.

### Step 2.2b version precedence

When a complete version begins immediately after a dot, that dot separates the version from preceding text. Check the same version grammar before accepting a dotted name. In `...v1.2.4` only the complete version matches a version query. In `...v2.4` the query `v2.4` matches display range [3, 7). The lowercase prefix remains significant. The ten pages of `version-prefixes.pdf` also cover unprefixed versions, suffixes, `.NET`, `C++` and `foo.bar`.

### Open decisions and fixture pairs

Step 2.2 resolves the examples specified above. For remaining pairs, record match, no match or unsupported query before extending the grammar.

| Decision | Query → page text to test |
|---|---|
| Suffix alphabet, chaining and termination | Test whole `2.4-beta.1+build.7` against itself and query `2.4-beta` against that text. Test `2.4+build` → `2.4+build.`, `2.4` → `2.4-` and `2.4+`. Decide where punctuation ends a token and which malformed forms to reject. |
| Other version forms | Test `V2.4`, `v 2.4` and `２.４` against themselves. Decide recognition without aliasing them to `v2.4`. |
| Symbol-bearing names | Test `C++`, `C#` and `.NET` against themselves, then `C` → `C++` or `C#`, `NET` → `.NET`, `C++` → `C++17` and `.NET` → `ASP.NET`. Decide atomic names and member boundaries. |
| Apostrophes | Test `accès` → `l’accès` and `l'accès`, `l'accès` → `l’accès`, `Ankara` → `Ankara’da`. Decide word boundaries and whole-expression parsing. NFC preserves the two apostrophes. |
| Hyphens | Test `retry-count` → itself and `retry count`, `count` → `retry-count`, `porte` → `porte-monnaie`, `retry-count` → `retry‑count` (U+2011). Decide compound boundaries and distinguish soft hyphens from visible separators. |
| Paragraphs and composition | Test `HTTP 404` → `HTTP\n\n404`. Normalization collapses the gap, so a paragraph exception would require checking displayText. Same-page AND for independent terms, duplicates, operator-like input and length units at 512/600 remain open. |

For every supported query hand-label document, page and exact source ranges. Compare a full scan against those labels, require raw FTS candidates to contain every gold page, then require verified results to equal gold. Verification cannot recover missing candidates. Include punctuation-heavy tokens and newer Unicode characters that may disagree with unicode61. Investigate encoding only on demonstrated recall loss.

Test stable BM25 ties, basename collisions and ID filters, limits 1/5/10, many higher-ranked false positives and stale sources before a valid hit. Continue until enough verified hits or exhaustion. Distinguish budget exhaustion and unverifiable coverage from no matches. Check one digest read per distinct document, including same-size edits.

## 3. One collection, five languages

**Approved requirement.** Turkish, English, German, French and Spanish PDFs must coexist in one collection without mandatory language selection. Preserve Unicode, technical identifiers, physical page numbers and source mappings. Cross-language semantic search, translation and stemming are outside the MVP.

Plan small text-layer PDFs with known Unicode mappings, one per language plus a multilingual page, an empty middle page and identical basenames in different subfolders. Combine every language with the same technical tokens and conflicting HTTP codes and versions. Query across the entire root and with document filters. No language detection, translation or stemming required.

| Language | Controls under approved literal rules and open punctuation probes |
|---|---|
| Turkish | ışık, İzin, çağrı, görüş, Türkçe. Distinguish İ/i/I/ı inside words. Decomposed dotted I matches İ. |
| English | timeout and connectionTimeoutMs. Exclude timeouts, connectiontimeoutms and longer identifiers for exact queries. |
| German | Größe, Änderung, für, Straße. Distinguish Straße/Strasse and für/fur. |
| French | réseau, élève, cœur, l’accès. Distinguish réseau/reseau and cœur/coeur. Test straight and curly apostrophes. |
| Spanish | año, acción, pingüino, ¿conexión? Distinguish año/ano and acción/accion. |

Run composed and decomposed forms in both directions in direct text fixtures and verify what PDF.js actually emits in PDF fixtures. Include supplementary characters before matches, combining marks, ligatures, NBSP, line breaks and soft hyphens. Assert unchanged displayText, expected NFC searchText and exact half-open UTF-16 display ranges including complete transformed spans. Never split a surrogate pair or cross pages. Check filename, ID and physical page after the blank page. Keep extraction errors visible separately from retrieval errors. A successful fixture does not guarantee arbitrary font mappings or visual reading order.

## 4. Driver qualification

Reuse the existing CI matrix after separate authorization. Run windows-latest, macos-latest and ubuntu-latest each with 22.22.1, 22.x, 24.15.0 and 24.x. These 12 jobs cover declared floors and current patches. Record resolved versions even when two jobs coincide. Existing workflow configuration alone supplies no SQLite validation.

Each actual runner should record OS image, architecture, filesystem, exact Node and SQLite versions, compile options, warnings and test outcomes. Use fresh private directories and a clean packed install. Probe built-in import, warning routing to stderr, prepared Unicode round trips, FK enforcement, FTS5/BM25 and the same gold corpus. Check extension loading disabled, read-only rejection of writes, DELETE/FULL settings, reopen and integrity.

Use independent processes with explicit readiness barriers for competing readers/writers, lock release, busy errors, injected rollback and termination after journal spill. Verify all old or all new records, including FTS consistency, and successful retry. Measure actual waits without asserting a strict busy deadline. Test non-ASCII paths, link rejection, Windows junctions and inherited ACLs, POSIX restrictive umask, directory and DB/journal permissions. Check sidecars while present. Record inaccessible privilege-dependent checks as unverified.

Require all critical checks on every target, with failures or skips blocking qualification for that target. Track synchronous blocking and runtime warnings. No extrapolation to other architectures or network filesystems. No driver switch or dependency addition without review.

## Approval gates

1. Minimum machine, memory target, headroom and overflow policy. Numeric budget follows calibration.
2. Resolve only the open examples in section 2. The approved literal rules and mixed-language requirement stand.
3. Permission to implement and run the isolated validation matrix and multilingual fixtures. Final driver selection follows recorded results.
4. Separate authorization for production implementation. Smallest next step is to settle the query examples and expected exclusions before writing fixtures.

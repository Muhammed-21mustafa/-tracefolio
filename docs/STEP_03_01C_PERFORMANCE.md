# Step 3.1c · Windows indexing and retrieval measurements

> Closed 2026-12-18 under [decision D6](DECISIONS.md#d6--step-31c-closure--2026-12-18). The findings and recommendations below reflect the study at the time it ran.

Original measurement record. Production baseline `07e0b52`. No default budget selected.

## Reproduction and scope

Run from the repository root with installed project dependencies. Redirect to a new file to preserve the [recorded observations](../benchmarks/windows.jsonl).

```sh
npm run build
node benchmarks/index.mjs > trial.jsonl
node benchmarks/summary.mjs trial.jsonl
```

The [driver](../benchmarks/index.mjs) builds original text PDFs in disposable directories. No personal data, network downloads, third-party manuals or additional packages. Each page has 48 lines of uncompressed Helvetica text covering API endpoints, HTTP errors and configuration. Identifiers vary by document, page and line. A same-length revision change affects only the first file. All files stay below the existing 500-page processing limit.

Environment for every row: Windows NT 10.0.26300 x64, Intel Core i7-14700HX, 28 logical CPUs, 15.71 GiB visible RAM, 2.69 GiB free at startup, Node 22.22.1, SQLite 3.51.2. One operation at a time on a shared desktop. CPU frequency, background load, disk caching and antivirus were uncontrolled. No cache flushing, CPU pinning or memory cap. Results describe this machine and these PDFs only. Dense tables, embedded fonts, images, multilingual normalization, concurrent clients and other operating systems remain unmeasured.

Three rounds rotate collection order. Each collection starts with a fresh private index. Each operation runs in a new Node process using the production root openers and security checks. Source generation and mutation precede the timers. A fresh process has cold application state but may benefit from warm OS caches. An unchanged refresh reopens a persisted index in a new process. Only repeated queries use a warm connection.

- Initial, unchanged and changed runs use a 128 MiB experiment ceiling to measure the largest successful publication. An independent 64 MiB trial restores revision 1 and starts from an empty store. Neither setting changes production defaults.
- The driver asserts publication, coverage, physical page counts and unchanged counts. A rejected probe must report `preparation_budget` and preserve the empty snapshot. This probe does not test recovery over a previously populated index.
- Read-only searches run after the change. A common identifier (`connectionTimeoutMs`) must return five verified hits. Five further calls alternate with five absent queries (`absentSetting`). A final `revision2` lookup checks the changed content. Each reported warm figure is the median of three per-process medians.
- `openMs` includes root resolution, storage security checks and database opening. `refreshMs` measures only the public refresh call. Writer wall time includes process startup, imports, opening, refresh, validation, closing and process exit. Search wall time in the raw file covers the entire query sequence. No CLI latency was measured.
- Peak RAM uses Node's process high-water mark (`process.resourceUsage().maxRSS`, KiB) after closing each connection. It includes runtime and native allocations within that worker, excluding the parent, concurrent PowerShell processes and system cache. SQLite sizes are logical database file lengths after close, excluding transient journals. MiB uses 1,048,576 bytes.

## Observations

All times below are medians in milliseconds unless marked otherwise. Each row identifies files × pages per file. The two medium sets hold total pages constant with slightly different text lengths. All 36 regular refreshes published complete coverage. All 12 reader processes passed their checks.

| Set | Pages | PDF MiB | Writer open, new | Initial refresh (min–max) | Unchanged refresh | One file changed | Writer wall time, initial / unchanged / changed |
|---|---:|---:|---:|---:|---:|---:|---:|
| 2 × 10 | 20 | 0.08 | 1481.3 | 170.7 (168.5–427.6) | 18.6 | 146.9 | 1805 / 870 / 998 |
| 10 × 40 | 400 | 1.51 | 1611.9 | 921.6 (857.5–2339.4) | 40.8 | 253.7 | 2694 / 999 / 1197 |
| 40 × 10 | 400 | 1.54 | 1552.8 | 1075.5 (943.6–2774.1) | 88.7 | 267.8 | 2794 / 1053 / 1191 |
| 40 × 40 | 1600 | 6.11 | 1726.5 | 3473.2 (2980.0–8078.0) | 120.1 | 367.2 | 5385 / 1118 / 1348 |

| Set | Reader open | First hit query | Warm hit query | Warm absent query | Absent result |
|---|---:|---:|---:|---:|---|
| 2 × 10 | 774.6 | 14.7 | 4.6 | 3.6 | no_matches |
| 10 × 40 | 884.8 | 17.8 | 6.8 | 64.6 | incomplete |
| 40 × 10 | 820.7 | 17.0 | 7.5 | 54.3 | incomplete |
| 40 × 40 | 820.7 | 22.9 | 12.3 | 147.7 | incomplete |

| Set | Node peak MiB, initial / unchanged / changed / search | Highest initial peak MiB | SQLite MiB, initial → changed | Initial preparation MiB | 64 MiB publications |
|---|---|---:|---|---:|---:|
| 2 × 10 | 87.89 / 59.26 / 80.95 / 66.06 | 87.93 | 0.46 → 0.48 | 0.95 | 3/3 |
| 10 × 40 | 147.15 / 61.58 / 91.55 / 69.95 | 147.61 | 8.35 → 8.64 | 19.01 | 3/3 |
| 40 × 10 | 152.94 / 62.65 / 88.92 / 70.62 | 154.52 | 8.35 → 8.80 | 19.10 | 3/3 |
| 40 × 40 | 249.73 / 65.97 / 96.78 / 69.81 | 250.38 | 33.30 → 33.36 | 76.35 | 0/3 |

## Interpretation and decisions for review

1. **Startup matters for standalone use.** Opening the existing reader took 775–885 ms across medians. A warm query time alone would materially understate user wait. New writers perform Windows directory and database security checks in separate PowerShell calls. No per-call profiler was used, so the fraction attributable to PowerShell is unknown. Retain the checks.
2. **File count matters even for unchanged content.** At 400 pages the unchanged median rose from 40.8 to 88.7 ms with four times the files. Refresh still reads and hashes every file. With 40 files, increasing the pages fourfold raised initial preparation from 19.10 to 76.35 MiB. The first round was slower across sets. Three trials do not establish a latency guarantee or isolate the cause of variability.
3. **Absence can be expensive and uncertain.** At 1600 pages a warm miss cost about 12 times a warm five-hit query. All three larger sets stopped with `search_budget` after the 128-candidate allowance. These are bounded partial searches. The page allowance does not bound SQLite execution time. Preserve the warning when presenting results. A query plan study would be appropriate if representative workloads show unacceptable latency.
4. **Keep the preparation policy open.** The [accounting](../src/index/refresh.ts) charges text, metadata and 384 bytes per mapping span. Frequent line breaks increase that charge. Even the smallest set exceeded 64 MiB in Node peak memory. With a 64 MiB preparation ceiling all three large probes returned `incomplete` with no publication after a median 2480.9 ms of refresh, with 214.33 MiB median peak RSS. The same input succeeded with a 128 MiB experimental ceiling. Neither value is a RAM cap. A 64 MiB default would exclude this 6.11 MiB set on first use. A successful large run on one desktop does not justify adopting 128 MiB either.
5. **No production redesign demonstrated.** Keep atomic publication, SHA checks and read-only retrieval. Before setting a user-facing default, agree on the minimum collection that must succeed and a target machine. Repeat with licensed, diverse manuals and constrained memory, including a large refresh over an existing index. Compare staging options only if the target cannot be met within the agreed memory envelope. CLI work remains pending approval.

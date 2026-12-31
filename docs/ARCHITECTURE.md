# Tracefolio architecture

## Execution and boundaries

The [CLI](../src/cli/main.ts) accepts `index <folder>` and `search <folder> <query>`. The first command owns refresh and publication. The second opens a read-only connection. Both resolve one explicit root and close the connection after use. Name, document ID and result limit are internal search options. There is no CLI server command.

### Step 3.1a · internal writer

[`indexLocation`](../src/index/location.ts) checks the authorized PDF root without creating directories. It uses the full lowercase SHA-256 hex digest of the canonical root's UTF-8 bytes as a directory key. The database path is `<application directory>/indexes/<key>/index.sqlite`.

| Platform | Application directory |
|---|---|
| Windows | `%LOCALAPPDATA%\Tracefolio` |
| macOS | `~/Library/Application Support/Tracefolio` |
| Linux | `$XDG_DATA_HOME/tracefolio` or `~/.local/share/tracefolio` for unset, empty or relative XDG values |

[`openRootIndex`](../src/index/storage.ts) prepares the private tree and opens the writer. The internal explicit-path opener uses the same checks for an existing private directory. Both retain the stored root comparison. A path key locates a store, the guarded reader verifies each source digest, and document IDs still bind the root and relative path. Moving a root selects a new store. Two processes must share the same user data base and canonical root to reuse an index. [Access policy](SECURITY.md#private-index-storage)

### Step 3.1b · internal reader

[`openRootIndexReadOnly`](../src/index/storage.ts) resolves the same authorized root and checks the existing private store without creating it. It accepts rollback-format databases without sidecars. [SQLite WAL mode](https://sqlite.org/wal.html#read_only_databases) can require writable shared state even on a read-only connection. The reader checks the [header format bytes](https://sqlite.org/fileformat.html#file_format_version_numbers) before SQLite access. A short-lived Node process reads 20 bytes so closing a raw descriptor cannot release [POSIX locks](https://sqlite.org/howtocorrupt.html#posix_advisory_locks) held by the caller. This adds a process launch per open.

The connection uses [DatabaseSync readOnly](https://nodejs.org/download/release/v22.22.1/docs/api/sqlite.html), disabled extension loading, query-only mode and a bounded busy wait. A read transaction validates identity, table kinds and publication metadata. The returned reader exposes metadata, candidate iteration, evidence lookup, generation checks and close. It has no publish or initialization operation. Search still verifies PDF hashes outside SQLite transactions.

| Open outcome | Meaning |
|---|---|
| `INDEX_MISSING` | The index tree or database is absent. Index the folder first. |
| `INDEX_UNPUBLISHED` | The writer initialized a database but has not published a generation. |
| `INDEX_CORRUPT` | Detected invalid header, missing structures, invalid publication metadata or SQLite corruption. This check does not scan every page. |
| `INDEX_INCOMPATIBLE` / `INDEX_ROOT_MISMATCH` | Refuse a different application, schema, projection or root. |
| `INDEX_UNAVAILABLE` | Retry after contention, sidecar removal by SQLite, writer recovery or a failed header probe. WAL requires separate maintenance. |

Permission and link failures remain security errors. The reader never falls back to a writer.

## Desktop feasibility

Phase 04.1 should test a desktop client against the existing [refresh](../src/index/refresh.ts) and [search](../src/search/search.ts) functions. Electron with React and TypeScript is a candidate. No desktop dependency or runtime has been selected.

- Keep filesystem authority outside the UI. Use a native folder picker, validate the caller and operation, and bind subsequent requests to the authorized root. Render filenames and excerpts as untrusted text. A remembered path requires revalidation.
- Run synchronous SQLite and PDF work off the UI thread. Test the embedded Node version, FTS5, PDF.js assets, private storage checks and the header probe. The probe uses `process.execPath` to launch Node. Verify this explicitly under the desktop runtime before using it. Never bypass the check to make a build work.
- Pass typed results to the UI. Keep terminal formatting in the CLI. A library list requires a bounded read-only metadata operation. The writer's `snapshot()` is not part of the current read-only interface. Share the existing refresh policy and surface progress only when measured.
- Prove that closing and reopening the application resolves the same store and that changing the active root discards late results. Compare the sample manuals and a stale-source case with the CLI.
- For Phase 05, revalidate the file and digest before rendering the same verified bytes. UTF-16 ranges identify text in a page, not rectangles in the PDF. Visual highlighting needs separate mapping tests.

## Index lifecycle

Phase 02.2 adds an internal PDF.js feasibility adapter. It consumes the fresh byte buffer from the guarded reader, returns physical page records and cleans up each page and loading task. The adapter resolves font and other assets from the installed dependency. Step 3.2 moved PDF.js into the runtime dependencies for CLI indexing. [Feasibility results](../tasks/PHASE_02_02_PDFJS_FEASIBILITY.md)

Phase 02.3 preserves PDF.js text items in emitted order and inserts LF for each reported end of line. PDF.js normalization is disabled. The resulting `displayText` preserves the extraction, including leading and trailing whitespace. PDF.js can infer spacing and order from page geometry. Its output does not guarantee visual reading order.

`searchText` applies NFC, collapses each internal Unicode whitespace run to one ASCII space, and drops whitespace at the edges. This gives LF, CRLF and CR the same search representation while keeping neighboring words separated. Case, punctuation, hyphens and decimal digits are preserved. The physical page remains 1-based and empty pages retain their place.

`searchSpans` map nonempty, zero-based, half-open UTF-16 ranges in `searchText` back to `displayText`. Ranges that split a surrogate pair are invalid. Unchanged spans preserve offsets exactly. A matched part of a transformed grapheme or a collapsed whitespace run maps to its entire source span. Trimmed edge whitespace has no search span. Use the mapped range on the same page's display text. [Correctness tests and limits](../tasks/PHASE_02_03_TEXT_CORRECTNESS.md)

Phase 02.4 returns `complete` when all pages were processed, including pages with no extractable text. `partial` preserves the physical positions and explicit failure codes of failed pages. A document-level `failed` result has a reason and an empty page list. Every extraction call produces a fresh result from the supplied bytes. Snapshot writers replace previous page records for changed documents, omit pages absent from the new result and persist the new coverage state. [Limits and result policy](../tasks/PHASE_02_04_RESOURCE_LIMITS.md)

Phase 01 implements internal metadata discovery only. The ID is SHA-256 over a JSON pair of canonical root and slash-separated relative path. Editing a file preserves the ID. Moving the root or renaming a path changes it. The scan skips links and multi-link files, accepts regular files with a case-insensitive PDF extension and aborts beyond depth 64 or 100,000 entries. These are initial internal limits. Path checks do not protect against every concurrent replacement. The guarded reader independently validates the open file handle.

[Refresh](../src/index/refresh.ts) reads each candidate once for its SHA-256 and, when required, extraction. It reuses unchanged complete records. Preparation occurs outside the write transaction. The CLI supplies a 64 MiB staging allowance. Incomplete enumeration or budget exhaustion prevents publication. A stale generation cannot overwrite a concurrent refresh.

A single transaction publishes document state, page text, source spans, FTS5 rows, removals and generation metadata. Failed replacements lose their old evidence. Partial publications retain usable pages with a coverage warning.

## Retrieval contract

The [search service](../src/search/search.ts) accepts a case-sensitive same-page phrase of up to 512 UTF-16 units before normalization. A partial basename and an exact document ID can narrow the scope. The default display limit is five, with internal limits from one to ten.

- Unfiltered search ranks FTS5 candidates first. If more results are needed, the literal scan excludes all page IDs returned by FTS5, including case mismatches. Filtered search selects documents in SQL before charging page work and checks literal candidates in one pass. BM25 scores sort before unranked literal matches, with relative path and physical page breaking ties.
- The literal check precedes the [exact matcher](../src/search/exact-match.ts). Scan budgets are 8,192 rows per pass plus one overflow probe and 32 MiB of UTF-8 search text across passes. The matcher has a separate 4,000,000 UTF-16 unit allowance. These policies do not guarantee a SQLite execution deadline or memory ceiling.
- Evaluate up to 128 exact pages for evidence and verify up to 32 distinct sources per query. Check the digest outside SQL transactions, verify the stored mapping and return a page-local display excerpt of at most 600 UTF-16 units. Recheck root identity and generation before returning.
- `ok` can include `limitReached`. The display cap does not establish a total. `no_matches` requires a complete miss. `incomplete` can retain verified hits alongside coverage, source, scan or excerpt warnings. Invalid input and inaccessible indexes are errors.

## Future MCP adapter

Phase 06 can expose the same result through a proposed `search_documents` tool bound to an explicitly shared root. Keep indexing under owner control. Validate inputs, bound serialized responses, separate protocol output from diagnostics and test shutdown. See [D2](DECISIONS.md#d2--mcp-surface) for earlier SDK research.

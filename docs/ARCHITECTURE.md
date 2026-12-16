# Architecture proposal

[Decisions](DECISIONS.md) tracks alternatives and verification gates. Commands, schemas and limits below are review drafts.

## Execution and boundaries

One npm package with a compiled JavaScript executable. Proposed commands are `index --root <absolute-directory>`, `search --root <absolute-directory> --query <terms>` and `serve --root <absolute-directory>`. Search accepts optional document name, ID and limit flags. The owner supplies the root in process arguments. No current-directory fallback, environment override or root selection by a tool.

The planned `index` command builds or refreshes a snapshot. The planned `search` command and stdio server will share the internal read-only retrieval path. CLI integration is pending.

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

The connection uses [DatabaseSync readOnly](https://nodejs.org/download/release/v22.22.1/docs/api/sqlite.html), disabled extension loading, query-only mode and a bounded busy wait. A read transaction validates identity, table kinds and publication metadata. The returned reader exposes metadata, candidate batches, generation checks and close. It has no publish or initialization operation. Search still verifies PDF hashes outside SQLite transactions.

| Open outcome | Meaning |
|---|---|
| `INDEX_MISSING` | The index tree or database is absent. Index the folder first. |
| `INDEX_UNPUBLISHED` | The writer initialized a database but has not published a generation. |
| `INDEX_CORRUPT` | Detected invalid header, missing structures, invalid publication metadata or SQLite corruption. This check does not scan every page. |
| `INDEX_INCOMPATIBLE` / `INDEX_ROOT_MISMATCH` | Refuse a different application, schema, projection or root. |
| `INDEX_UNAVAILABLE` | Retry after contention, sidecar removal by SQLite, writer recovery or a failed header probe. WAL requires separate maintenance. |

Permission and link failures remain security errors. The reader never falls back to a writer.

```mermaid
flowchart LR
    Owner --> Index
    Index --> RootPolicy --> Parser --> Pages --> Snapshot
    Assistant --> MCP --> Search
    CLI --> Search
    Search --> Snapshot
    Search --> Evidence
```

## Proposed repository

| Location | Responsibility |
|---|---|
| `src/cli` and `src/mcp` | Argument parsing, process lifecycle and protocol adaptation |
| `src/application` | Index and search operations, common results and error types |
| `src/files` and `src/pdf` | Root policy, bounded reads and page extraction |
| `src/index` and `src/search` | Private store resolution, snapshot transactions, query construction, ranking and excerpts |
| `test/fixtures`, `test/integration`, `test/evaluation` | Synthetic manuals, installed-process tests and gold labels |
| `.github/workflows`, `dist` | OS matrix and generated package entry point |

## Index lifecycle

Phase 02.2 adds an internal PDF.js feasibility adapter. It consumes the fresh byte buffer from the guarded reader, returns physical page records and cleans up each page and loading task. The adapter resolves font and other assets from the installed dependency. This feasibility work uses a dev-only pin and leaves the standalone package entry point independent of it. [Feasibility results](../tasks/PHASE_02_02_PDFJS_FEASIBILITY.md)

Phase 02.3 preserves PDF.js text items in emitted order and inserts LF for each reported end of line. PDF.js normalization is disabled. The resulting `displayText` preserves the extraction, including leading and trailing whitespace. PDF.js can infer spacing and order from page geometry. Its output does not guarantee visual reading order.

`searchText` applies NFC, collapses each internal Unicode whitespace run to one ASCII space, and drops whitespace at the edges. This gives LF, CRLF and CR the same search representation while keeping neighboring words separated. Case, punctuation, hyphens and decimal digits are preserved. The physical page remains 1-based and empty pages retain their place.

`searchSpans` map nonempty, zero-based, half-open UTF-16 ranges in `searchText` back to `displayText`. Ranges that split a surrogate pair are invalid. Unchanged spans preserve offsets exactly. A matched part of a transformed grapheme or a collapsed whitespace run maps to its entire source span. Trimmed edge whitespace has no search span. Use the mapped range on the same page's display text. [Correctness tests and limits](../tasks/PHASE_02_03_TEXT_CORRECTNESS.md)

Phase 02.4 returns `complete` when all pages were processed, including pages with no extractable text. `partial` preserves the physical positions and explicit failure codes of failed pages. A document-level `failed` result has a reason and an empty page list. Every extraction call produces a fresh result from the supplied bytes. Future snapshot writers must replace previous page records for changed documents, omit pages absent from the new result and persist the new coverage state. [Limits and result policy](../tasks/PHASE_02_04_RESOURCE_LIMITS.md)

Phase 01 implements internal metadata discovery only. The ID is SHA-256 over a JSON pair of canonical root and slash-separated relative path. Editing a file preserves the ID. Moving the root or renaming a path changes it. The scan skips links and multi-link files, accepts regular files with a case-insensitive PDF extension and aborts beyond depth 64 or 100,000 entries. These are initial internal limits. Path checks do not protect against every concurrent replacement. Future content reads require independent handle validation.

Identify a document by root and exact root-relative path. Assign a unique opaque ID persisted across refreshes for that path. Propose a new ID on rename. Traverse nested directories without following links. Record a content digest, extraction revision, page count and coverage. Store each page with its 1-based physical ordinal, extracted display text and normalized search text. Preserve blank-page positions. Printed page labels can differ. Keep offset mappings when joining line breaks or normalizing Unicode so quotations remain traceable to display text.

Build the next generation from a bounded scan. Reuse verified unchanged documents. Commit metadata, pages, full-text rows, skips and generation together. Exclude removed files and failed replacements. Serialize writers, bound lock waits and roll back on incomplete enumeration, cancellation or storage failure. Readers see one committed generation. Reject incompatible index revisions with rebuild guidance.

Before returning a hit, recheck access and content identity through the same guarded read policy. Suppress changed or missing sources and signal refresh. New files become searchable after refresh. Surface snapshot time and skipped counts even with zero hits. Measure digest verification cost.

## Retrieval contract

Propose one MCP tool, `search_documents`. Indexing stays under owner control. Additional tools require a demonstrated need.

- Require `query` of 1–512 characters after trimming. Accept optional `name` as a nonempty literal basename substring or `documentId` as an opaque exact selector and `limit` as an integer from 1 to 10, default 5. Reject unknown fields, path syntax and queries without searchable tokens.
- Bind the document filter before ranking. Compare `2.4` and `2.40` as distinct identifiers in tests. A name filter may match several editions. Expose distinct IDs and root-relative locations for disambiguation. A filter scopes the search but cannot certify an edition. Never silently relax a filter or infer a version from rank.
- Start with literal terms, all required on the same page. Test punctuation and identifier matching before fixing tokenization. Sort by ascending FTS5 BM25, then stable root-relative path and page order. Return ordinal rank starting at 1. Rank measures ordering, not confidence.
- Return `status`, `hits`, snapshot time and coverage warnings. Each hit contains `documentId`, `relativePath`, `document`, `page`, `excerpt` and `rank`. Bound excerpts to 600 characters on one page and the serialized response to a tested byte budget.
- Use `ok` for hits, `no_matches` with an explicit message for a complete zero-hit search, and `incomplete` for partial coverage with zero or more hits. Preserve warning counts and report truncation. An unknown document ID, unavailable index, denied access or invalid request is an error.

Return one validated result as `structuredContent` with a matching readable `content` representation. Use SDK validation for malformed calls and `isError` for execution failures. Keep diagnostics on stderr. Standalone search uses the same result and exits nonzero on errors. Close database and transport on shutdown.

# Phase 03.1 · Local index and search design

**Status** — Proposal for review, 2026-12-05. Phase 02 PDF processing is the input to this design.

## Evidence and scope

Reviewed the approved product scope, architecture, roadmap, decisions, security policy and Phase 02.1–02.4 records against the source. Discovery derives identity from the canonical root and exact relative path. The guarded reader returns a SHA-256 digest of the actual PDF bytes. Extraction returns 1-based physical pages, separate display and search text, UTF-16 source spans and explicit complete, partial or failed outcomes. The 500-page setting is a temporary MVP processing budget. Preserve it and the other Phase 02 limits. A budget outcome, including `page_count_limit`, gets a processing-budget message distinct from `invalid_pdf`. Revisit the policy with measured performance and memory or a concrete product requirement.

`git status --short --branch` reported that this workspace is outside a Git repository. The filesystem inspection found the source, tests, manifests and Actions workflow. Git history and a tracked diff are unavailable. Windows typecheck, lint and 17 existing CLI/PDF test results passed during this review. The CLI/PDF tests ran against the existing build. Prior Windows verification of the full suite is recorded in [status](STATUS.md). macOS and Linux remain open. [Product scope](PRODUCT_SPEC.md) · [Architecture](ARCHITECTURE.md) · [Security](SECURITY.md)

## 1. Recommended architecture

Use one private SQLite database per authorized root. Keep extracted pages as the source of truth. FTS5 derives one sortable row per searchable page and BM25 ranks candidates. Apply exact technical-token rules before returning any hit. Compute excerpt chunks from the matching page at request time. Local indexing and search share the Phase 02 reader and an application service that CLI and MCP can call later.

| Layer | Responsibility |
|---|---|
| Files and PDF | Reuse discovery, guarded read, hashing, extraction and source mapping. |
| Application | Coordinate root authorization, refresh, candidate verification, coverage and error translation. |
| Storage | Open root-bound SQLite, apply schema version rules, manage transactions, expose snapshot metadata and page candidates. |
| Search | Parse bounded literal queries, produce safe FTS expressions, verify technical matches and derive source excerpts. |
| Adapters | Translate commands or MCP tool calls to typed application inputs and results. Bind the root before requests. |

Keep package, parser and protocol interfaces separate. The index format is private and rebuildable. The CLI flags, MCP schemas and exported package APIs remain decisions for their respective milestones.

## 2. Proposed schema and versioning

One live committed generation per database. No full copy of unchanged pages in a second generation.

| Table | Keys and fields | Rules |
|---|---|---|
| `index_meta` | Singleton key, canonical root identity, active generation, completed timestamp, extraction/normalization/tokenization revision, coverage counts | Read when opening the database and within each search snapshot. Root comparison uses the same canonical identity as discovery. |
| `documents` | `document_id` primary key, unique exact `relative_path`, basename, nullable content digest, outcome, bounded reason code, physical page count if known | Complete and partial rows describe the bytes read. Absent, denied or otherwise unverified bytes cannot be marked current. A failed row records an observed file and issue with no page text. |
| `pages` | Integer `page_id` primary key, document foreign key, unique `(document_id, physical_page)`, status, nullable reason, display/search text, encoded source spans | Physical page is positive and 1-based. Empty and failed pages keep their ordinal. Failed pages have no text. Page IDs are internal FTS row identifiers. |
| `page_fts` | FTS5 rowid equals `pages.page_id`, normalized page body and technical-token column | Searchable rows only. Updates and deletes use explicit SQL in the same transaction as page writes. Keep the derivation rebuildable from `pages`. |

Use foreign keys, range and enum checks, and a product-specific `application_id` with `user_version`. Validate the expected schema before any query or write. Store extraction, normalization and tokenizer revisions separately because any of them can change the meaning of indexed text. For v1, an incompatible or unrecognized version requires an explicit rebuild path. Never silently overwrite an unknown database. A future supported migration must commit schema, FTS rebuild and version together.

Prefer a regular FTS5 table initially. Duplicating searchable text costs disk space, but direct inserts/deletes avoid external-content synchronization and trigger pitfalls. Measure the overhead before adopting a more complex layout. [FTS5 table modes](https://www.sqlite.org/fts5.html)

### Identity, pages and chunks

Use the existing path-based document ID. An edit retains the ID and changes its content digest. A move or rename within the root is a delete plus add and gets a new ID. The digest identifies file bytes. Two copies at different paths remain separate sources. A digest match alone cannot prove a move. Cross-path extraction reuse can be considered separately after measurement.

Store Phase 02's untrimmed `displayText`, NFC `searchText` and source spans. Proposed source-map format is bounded, validated versioned JSON associated with the page row. Reject invalid, unsorted or out-of-range spans. All offsets are zero-based and half-open UTF-16 ranges. No byte offsets or printed page labels. Reuse `mapSearchRange` to project a match onto display text. A transformed grapheme or collapsed whitespace run can expand back to its complete source span.

For MVP, the **page is the ranking unit**. An excerpt chunk is a derived window from one matching page. Choose a bounded context around a verified match, at most 600 UTF-16 units as an initial interpretation of the architecture's excerpt limit. Avoid breaking surrogate pairs or cutting a transformed source span. Return basename, relative path, document ID, physical page, excerpt, source range and ordinal rank. For distant matches on one page, the excerpt cites one verified anchor and may omit other matching terms. If a later requirement needs persisted chunks, give each chunk a page foreign key, content/projection revision and page-local range. Sentence-based splitting, overlap and a separate chunks table would complicate same-page matching and are deferred.

## 3. Interfaces and data flow

Design signatures for internal services. These are proposals, not published API names.

| Operation | Input | Output |
|---|---|---|
| `openRootIndex` | Owner-authorized absolute root and an internal store locator | Bound index service or actionable root, schema or backend error |
| `refresh` | Bound service and optional cancellation | Committed generation, success/partial/failure/deletion counts and bounded issue summary |
| `search` | Query text and optional partial basename or exact document ID and result limit | `ok`, `no_matches` or `incomplete`, with snapshot time, coverage warnings and bounded evidence |
| Storage transaction | One writer and current revision | DAOs over documents, pages and FTS with commit/rollback |
| Candidate cursor | Parsed query, root-bound document filter and bounded rank window | Projections for verification and evidence, in stable candidate order |

`Discover → guarded bytes and digest → reuse or extract → write page records and FTS → atomic commit`.

`Validate query → snapshot and filtered FTS candidates → exact-match check → verify source digest → map display excerpt → return evidence and coverage`.

Errors such as root mismatch, bad query, unknown explicit document ID, unavailable index, lock timeout and corruption produce actionable typed failures. CLI and MCP translate these at their own boundaries. Text and paths remain local to the service until a client explicitly requests evidence.

## 4. Incremental refresh algorithm

1. Authorize the root, validate security and schema, and start a single `BEGIN IMMEDIATE` writer transaction. Keep the root scan and source validation in that attempt. A competing refresh waits for a bounded interval or receives a retryable busy result.
2. Enumerate candidates with Phase 02 directory rules. A failed or interrupted enumeration aborts the refresh. Never infer deletions from an incomplete scan. Track seen IDs in a bounded temporary table or via a generation marker.
3. Process one candidate at a time. Use the guarded reader and compare the actual digest and revisions to the committed record. A clean match can reuse current pages. Retry partial and failed outcomes on explicit refresh. Filesystem timestamps are diagnostic hints rather than proof, including on same-size, same-mtime edits.
4. For a new or changed PDF, extract once from verified bytes. Replace the document's existing pages and FTS rows within the transaction. Save complete/partial coverage. Keep only successfully extracted pages searchable. Preserve physical ordinals for missing text or failed pages. On a document-level failure, remove all prior text for that path and record the outcome, including a distinct processing-budget reason.
5. Remove unseen rows and their FTS entries after a complete scan. A file that vanishes after discovery cannot keep old content. Record transient read failures and commit fresh coverage, unless the failure signals a root-policy or collection-wide failure that aborts the attempt.
6. Commit documents, pages, postings, coverage and generation together. Roll back on cancellation, write failure, disk exhaustion, lost root authorization or incompatible state. Close the transaction on every exit.

The filesystem can change during refresh. The committed generation represents verified source observations during that attempt. Search must revalidate before delivery. Atomic database commit does not make the directory an atomic snapshot.

## 5. Search and exact matching

- Use bounded literal input and bound SQL parameters. Generate `MATCH` expressions from parsed terms with safe FTS quoting. Binding protects SQL syntax, and controlled expression construction protects FTS query semantics. Exclude user-supplied FTS operators, wildcards and column selectors. Start from the architecture's 512-character query limit and 1–10 result range.
- Propose `unicode61 remove_diacritics 0` for the body. Treat ordinary terms as same-page AND clauses. Recognize HTTP plus a status number as an adjacent pair. Verify against page text with token boundaries and normalized whitespace. Preserve numeric and identifier spelling. Use a deterministic tokenizer shared by indexing and search to recognize full dotted version tokens and technical identifiers. Specify its grammar and Unicode treatment through fixtures before implementation.
- Propose a literal technical-token column with collision-free ASCII encodings of the recognized NFC tokens. Encoding keeps `2.4` and `2.40` distinct and lets technical identifiers retain case despite FTS's case folding. Verify exact matches in `searchText` to locate their ranges. Supported forms include `HTTP 404`, `HTTP 500`, `2.4`, `2.40` and `connectionTimeoutMs`. Punctuation-only input is an explicit query error. Locale-aware Turkish case matching and additional version syntax require test-defined semantics.
- Apply basename substring or document ID filtering before candidate ranking. Use BM25 ascending and stable relative path and physical page tie-breaks. A small weight for the technical column is a tuning choice. Rank is ordinal and does not imply confidence. Use a bounded overfetch to replace false matches or stale candidates. If work limits prevent determining the result within the window, report incomplete coverage. Validate results against a simple reference scan to detect candidate false negatives.
- Before exposing a candidate's excerpt, reopen the source under the same authorized root using the guarded reader and compare SHA-256. Deduplicate the check per document and indexed digest within the request. Failure, deletion, new link, or digest mismatch suppresses all hits for that document and adds a refresh warning. The verification point is when the source was read. Later edits and hostile concurrent swaps remain subject to the documented filesystem boundary.
- Report snapshot scope on every response. A zero-hit query can describe the index generation, not whether an unindexed file or unmatched changed source now contains the answer. Detecting every change before any query would require collection-wide verification. Use `incomplete` for known missing coverage or stale candidates, including zero surviving hits.

The local in-memory probe on Node 22.22.1 confirmed FTS5 and BM25. Quoted `HTTP 404` excluded `HTTP 500`. Quoted `2.4` also matched `2 4`, and quoted `connectionTimeoutMs` matched a different-case identifier. This probe supports the exact-verification requirement, not the proposed tokenizer's correctness. [FTS5 query syntax and tokenization](https://www.sqlite.org/fts5.html)

## 6. Atomicity, recovery and security

Start with SQLite rollback journal mode on a local filesystem. A single transaction gives either the previous or the new committed generation after interruption. Concurrent readers may get the last committed snapshot or report busy during exclusive lock periods. Long refreshes hold the writer reservation, and journal size, commit latency and exclusive lock time must be measured. Copy bounded candidate batches out of a read snapshot and release the DB connection before guarded hashing. Fetch additional windows only against the same generation or retry after a commit. Treat a failed commit as failure and preserve the last durable index where SQLite recovery permits. Never serve earlier excerpts without the same source checks.

Let SQLite recover a hot journal using an authorized writable maintenance path in the private store. A read-only search that cannot recover reports a retryable unavailable index. Never manually delete journals or sidecars as routine recovery. Refuse unexpected schema, corruption and disk errors with explicit guidance. Refresh must not silently rebuild or drop an unknown database. Interruption tests should terminate an isolated writer during replacement, reopen with a separate process and verify relational and FTS consistency. [SQLite atomic commit](https://www.sqlite.org/atomiccommit.html) · [SQLite transactions](https://www.sqlite.org/lang_transaction.html)

The owner grants one canonical local root. Resolve a database directory under a per-user application data directory outside that root, keyed by the canonical root hash. Use platform conventions for the base location and verify ownership and permissions. On POSIX use private directory and file permissions. On Windows validate the effective ACL and link/reparse state. Never accept a database path or root override from a search tool, a document or stored metadata. Validate path components for the database and sidecar directory, reject symlinks/junctions and reject a store path inside the document tree. If the selected root contains the default store location, report the conflict and require a narrower root or an owner-approved private store elsewhere. Store directories need to prevent other accounts from replacing entries. The design inherits the existing limit for hostile concurrent modification by the same user.

Keep extension loading disabled. Use fixed schema SQL, safe prepared statements, a restrictive SQLite configuration subject to runtime verification, and size/work bounds for queries and stored fields. Treat database content, paths and excerpts as untrusted. Never print absolute paths or text in routine logs. The database and journal can contain plaintext from PDFs. User-facing removal instructions should include sidecars and explain ordinary deletion and backups. [Project threat model](SECURITY.md)

## 7. Dependency evaluation and release gate

| Option | Fit | Cost and validation |
|---|---|---|
| **Node built-in `node:sqlite`** | First choice for a feasibility spike. Synchronous SQLite and FTS5 without an npm add-on or build toolchain. Local Windows x64 Node 22.22.1 created an FTS5 table, reported SQLite 3.51.2 and emitted the experimental-feature warning. | Verify both supported Node lines, minimum and maintained patches, Windows/macOS/Linux clean installs, FTS5, read-only modes, busy behavior, security options and asset packaging. Track upstream SQLite fixes with the runtime. Do not claim equivalent availability from a single Windows result. |
| **`better-sqlite3`** | Fallback with synchronous APIs and its own SQLite build. | Verify the selected version's Node engines, downloadable prebuilds for each target ABI/OS/architecture and bundled SQLite/FTS5. A missing binary may require a compiler and native tooling. Clean offline install is materially harder unless matching artifacts are available. Requires dependency approval. |
| **WASM SQLite, such as `sql.js`** | Portable JS/WASM option without a Node-native add-on. | Verify FTS5 and durable filesystem integration for the chosen build. The standard sql.js workflow keeps the database in memory and exports it, so durability, disk-backed operation and concurrency need separate evidence. WASM packaging and memory copies add cost. |
| **System `sqlite3` executable** | Useful as an independent comparison in developer tests. | Availability, build options and version vary by machine. External process calls and installation would complicate reliable npm distribution. |

Current local SQLite 3.51.2 is in the upstream WAL-reset bug version range for concurrent WAL writes/checkpoints. Start with rollback journal mode and revisit WAL only on proven fixed SQLite builds if measured reader/writer contention warrants it. The issue is mode-specific, so it does not by itself disqualify the observed runtime from the proposed rollback-journal design. Runtime and advisory review still apply before release. [Node 22 SQLite API](https://nodejs.org/download/release/v22.22.1/docs/api/sqlite.html) · [Node 24 SQLite API](https://nodejs.org/download/release/v24.15.0/docs/api/sqlite.html) · [better-sqlite3 installation](https://github.com/WiseLibs/better-sqlite3) · [sql.js](https://github.com/sql-js/sql.js) · [SQLite WAL-reset advisory](https://www.sqlite.org/wal.html#the_wal_reset_bug)

## 8. Testing and performance

| Area | Proposed evidence |
|---|---|
| Identity and refresh | New, unchanged, changed, same-size/same-mtime, rename, copy, delete and duplicate basename. Verify parser reuse only for current digest and revisions. Verify old FTS terms disappear on failed replacements and deletions. |
| Evidence and retrieval | Gold fixtures for 404/500, 2.4/2.40/2 4, case and substring decoys for connectionTimeoutMs, Turkish text, adjacent phrases and punctuation. Include more decoys than requested top K. Check filters, tie order, snippets, source ranges, physical page ordinals and surrogate boundaries. Compare candidate recall with a literal reference scan. |
| Freshness | Edit/delete after indexing and while a query is being assembled. Replaced links, same-size edits and hash I/O failures suppress evidence. Verify zero-hit snapshot wording and separate incomplete coverage from no matches. |
| Transaction and recovery | Forced exception and process interruption before commit, disk-full or injected write failure, busy writer, competing reader, retry, corruption and unknown version. Verify generation and pages/FTS alignment after reopening. |
| Platform and package | Clean packed npm install on real Windows/macOS/Linux at each supported lower-bound and maintained patch. Exercise file permissions and reparse/symlink behavior, no runtime network, root mismatch, journal recovery and FTS feasibility. Review the existing dev-only PDF.js pin and CLI package allowlist before distributing indexing. |

Expect refresh to be limited by reading and hashing byte volume, with extraction dominant for changed documents. Expect ranking and exact checks to be cheap on small candidate windows. Source revalidation can dominate search when results reference several large PDFs. Benchmark cold and warm indexing, unchanged refresh, mixed replacement, FTS query and candidate hash time separately. Report p50/p95, source bytes and pages processed, DB and journal sizes, peak RSS and heap, and time inside busy/commit paths. Start with reproducible small, medium and mixed-size collections and expand only as measurements justify. Keep multi-document extraction sequential and isolate blocking SQLite work before MCP if measured latency demands it. No production targets are claimed from the in-memory smoke test.

## 9. Decisions for review and proposed implementation gates

1. **Backend and durability** — Approve the `node:sqlite` spike and rollback journal default, subject to runtime capability and clean install checks. Review a fallback or runtime support change only with evidence.
2. **Evidence granularity** — Approve one FTS row per physical page, transient page-local excerpts and use of the existing path ID, with a new ID on rename/move.
3. **Exact semantics** — Approve case-sensitive technical identifiers, exact dotted versions and adjacent HTTP status phrases, plus candidate verification and a reference scan. Clarify expected Turkish case behavior and allowed dotted-version forms before freezing the lexer.
4. **Freshness and publication** — Approve verify-before-return using guarded digest reads, a whole-refresh transaction and explicit snapshot/coverage wording. Check its performance before considering an alternative. Review private store path and ACL behavior per platform.
5. **Scope ordering** — After approval, run a tiny SQLite schema and recovery spike, then build the refresh transaction, then standalone search and measured correctness. MCP follows its existing milestone. No reopening of Phase 02 resource limits is required for these steps.

### Documentation alignment

[ROADMAP](ROADMAP.md) labels Phase 02 “Local indexing”, including root-bound snapshot and refresh tests. The completed Phase 02.1–02.4 records describe PDF foundation work. This draft treats persistence as part of the next index subsystem. The older Phase 02 exit criteria remain unverified and should be reconciled after milestone ordering is approved.

The existing architecture proposes page-based FTS, source validation and atomic generations, which this proposal follows. It refers to a 600-character excerpt without an exact unit. This draft proposes UTF-16 units for consistency with Phase 02. `DECISIONS` describes the CLI as dependency-free at runtime and PDF.js currently remains dev-only. That holds for the existing help/version CLI. Packaging a future indexing command will need an explicit parser and asset distribution decision.

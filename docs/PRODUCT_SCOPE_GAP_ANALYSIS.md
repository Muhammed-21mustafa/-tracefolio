# LocalDoc product scope and architecture gap review

**Recommendation.** Continue Phase 03.2. The completed PDF foundation supports Find and provides evidence for later review. A team product adds responsibility for document ownership, recoverable writes and authorization. None of those responsibilities requires replacing the reader today.

This is a review only. Find, Open, Change, Track and Collaborate describe the owner's long-term direction. The sequence and controls below are proposals. No implementation, tests, dependencies, public APIs, schema or existing documentation were modified. No experiments or tests were run for this review.

## Current position and reuse

[Status](STATUS.md) and the [validation plan](PHASE_03_02_VALIDATION_PLAN.md) describe the active work. The [roadmap](ROADMAP.md) still calls Phase 02 “Local indexing” and Phase 03 “Standalone search”. The completed Phase 02 work is PDF processing. Production indexing and retrieval have not started. This review leaves that naming discrepancy untouched.

| Status | Keep for the local MVP | Boundary for future work |
|---|---|---|
| Implemented | CLI foundation, recursive discovery under one permitted root, link exclusions, guarded read-only handle, SHA-256 over bytes read | Reuse unchanged for local PDF reads. Root permission supplies no team identity or write authority. A concurrent same-user path swap remains a documented risk. |
| Implemented | PDF.js extraction, physical pages, displayText, NFC searchText, UTF-16 source mappings, explicit partial/failure outcomes and resource budgets | Reuse unchanged for text evidence. The 500-page default is a processing budget. Text offsets provide neither page geometry nor editable source addresses. |
| Approved direction | One FTS5 row per physical page, complete page text, bounded excerpts, literal technical matching, five-language collection, digest verification, preparation outside one atomic index publication | Keep retrieval model-independent. Publication protects the index snapshot only. A snapshot can be rebuilt. It cannot recover original source bytes. |
| Pending | Driver qualification, staging budget, search edge cases, prefix defaults, grouping and ranking refinements | The Windows spike does not establish cross-platform support. No new search decisions follow from this review. |

The [product specification](PRODUCT_SPEC.md), [architecture](ARCHITECTURE.md), [security policy](SECURITY.md), [decision record](DECISIONS.md), [index proposal](PHASE_03_01_INDEX_DESIGN.md) and [spike report](PHASE_03_02_TECHNICAL_SPIKE_REPORT.md) remain in force. The private per-user index, read-only retrieval and writes outside the PDF root fit the MVP. Shared history and direct editing would require a separately approved authority and storage boundary. Keep local CLI and MCP retrieval read-only.

## Find and Open

A literal clause number may occur in a contents page, cross-reference and actual clause. Show distinct occurrences with surrounding text. Do not infer a unique clause or an editable target from a search hit. Clauses spanning pages eventually need multiple page-local anchors. A clause number can change between versions.

Bind evidence to source digest, extraction revision, physical page and half-open display range. For Open, resolve a trusted document reference, recheck permission and digest, and display the verified revision. Opening a mutable path later can show different bytes. A controlled viewer can use a verified snapshot. An external viewer may support only page navigation.

Exact highlighting requires mapping text ranges to rendered text runs or rectangles, accounting for rotation, columns, ligatures and repeated passages. Test on real pages. If alignment is uncertain, show the page and excerpt without a guessed highlight. To edit a DOCX or Markdown original behind a PDF, require an explicit source-version-to-render association and a validated source anchor. A PDF page number cannot locate an editable paragraph by itself.

## Identity, history and rollback

Keep the current root-and-relative-path document ID for the MVP. A move creates a new local identity. For managed history introduce a workspace-scoped, opaque stable ID when enrollment is needed. Map authorized locations and existing local IDs to it explicitly. A confirmed move preserves history. A copy gets a new identity. Equal hashes, filename reuse and ambiguous moves must never silently transfer history or permissions.

| Concept | Proposed responsibility |
|---|---|
| Document | Stable identity, workspace, permissions, authorized location and current version pointer |
| Version | Immutable ID, parent, exact original bytes, SHA-256, format, creator and time. A rendered PDF has its own digest and source-version association. |
| Change request | Exact base version, target anchor, expected old content, proposed diff, candidate digest, rationale, proposer and approval state |
| Audit event | Actor, action, time, document/version, request and operation IDs, outcome and reason. Append-only access with independently protected integrity records. Minimize sensitive text. |
| Rollback | New authorized change restoring verified historical bytes as a new current version, linked to the restored version. Preserve intervening history. |

A digest identifies byte content. Two versions may have identical bytes but different histories. A hash alone supplies neither authorship nor a backup. Keep immutable originals and audit records independent of the rebuildable index. Approval binds the exact base and candidate. Any change to either invalidates approval.

## Safe direct updates

Start only with managed sources whose writes can be coordinated. Prefer one authoritative version store with conditional publication. If the original is a filesystem file, replacing that file is a distinct operation requiring the following safeguards.

1. Authorize the actor and target. Acquire exclusive write control and compare the current version and actual bytes with the approved base. Reject stale requests, unsafe links, ambiguous anchors and unsupported storage. A last-second hash check followed by rename leaves a race with external writers. If exclusion or conditional replacement cannot be enforced, offer a proposed diff or export only.
2. Persist and verify the exact previous version in protected storage. Stage the candidate privately on the target filesystem. Preserve required permissions and metadata. Validate structure, expected edits, unaffected content and a readable preview. Refuse publication if backup, validation, approval or storage capacity checks fail.
3. Durably record an operation ID, intent, base and candidate digests and recovery references. Recheck access, approval and base under write control. Flush staged content and use a platform-qualified atomic replacement. Never truncate the original in place or fall back to deleting it first.
4. Verify the installed bytes and required durability steps. Finalize the current-version pointer and audit event idempotently. Invalidate old retrieval evidence and schedule index refresh. A successful write followed by failed indexing must be reported separately.
5. Recover unfinished operations before allowing further writes. Under exclusive control, compare installed bytes and recorded state. Base unchanged permits abort. Installed candidate permits finalization. Unknown bytes require preservation and manual reconciliation. Never overwrite a third party's later edit during recovery.

Filesystem replacement and database commit are separate failure points. Atomic visibility alone gives no power-loss guarantee. Qualify supported filesystems and OS behavior through interruption, disk-full, locked file, competing writer and restore tests. Exclude unqualified network and sync folders.

**No irreversible loss is a release requirement.** Block writes until the old bytes are durably recoverable. Keep protected versions, independent backups and tested restoration, including encryption-key recovery. Define retention, deletion authority and disaster recovery before launch. No absolute guarantee survives loss of every copy or key. Silent pruning would undermine the stated requirement.

## Format choices

| Format | Recommendation | Validation needed |
|---|---|---|
| Markdown | First editing candidate, restricted to a documented encoding and syntax subset | Preserve untouched bytes, line endings, front matter and links. Check exact diff and duplicate anchors. Render untrusted markup safely. |
| DOCX | Later, explicitly supported structures only | Validate package relationships, styles, tables, fields, comments and tracked changes. Reject unsupported or signed structures. Compare rendered output for unexpected changes. Pagination depends on rendering. |
| PDF | Keep read-only for the foreseeable MVP. Prefer editing a verified source and regenerating a separately versioned PDF. | Text extraction loses layout information. Fonts, reflow, signatures and scanned pages make direct rewriting risky. An annotation is distinct from a source edit. Consider narrow form updates only with demonstrated demand. |

## Team security and concurrency

- Authenticate individuals and service accounts. Enforce workspace and document permissions separately for reading, proposing, approving, applying, restoring and administering. Recheck at execution and on revocation. Require independent approval for sensitive changes.
- Filter access before ranking, counts and excerpts. Apply the same rules to history, previews, exports, caches, backups and audit access. Isolate tenants and protect plaintext index files, journals and staged copies. Do not expose a shared database file as the collaboration interface.
- Treat documents, embedded instructions and assistant output as untrusted. An assistant may draft a proposal under policy. It cannot grant permissions or approve its own change. Isolate parsers and viewers before accepting untrusted team uploads.
- Start with optimistic base-version checks and one serialized publication per document. Concurrent proposals are allowed. A stale proposal requires review against the new base. Defer real-time co-editing and automatic merging. Protect audit records against alteration by ordinary editors and test cross-workspace denial, revoked access and concurrent rollback.

## Suggested sequence and owner gates

| Stage | Scope and gate |
|---|---|
| Current MVP | Continue Phase 03.2 qualification, then separately approved Find implementation, standalone npm distribution, real MCP client and OS validation. No editing, history, accounts or server. |
| Optional Open | Verify page navigation and reliable highlighting before promising passage-level navigation. |
| Optional Track | Choose managed ownership, stable identity, retention and backup policy. Demonstrate restoration before enabling writes. |
| Optional Change | Pilot controlled Markdown updates after approval, authorization, conflict and crash-recovery tests pass. |
| Optional Collaborate | Add team deployment only with concrete demand. Enforce multi-user isolation, roles and approval policy before any shared pilot. Evaluate DOCX separately. |

Owner decisions remain open on target team workflow, managed versus externally writable originals, first editable format, viewer choice, retention and deletion policy, approver separation and deployment model. Arbitrary PDF rewriting, live co-editing, autonomous edits and cloud infrastructure remain outside the current scope.

## Smallest next step

During the existing Phase 03.2 review, check that each proposed citation can be traced internally to the verified source digest, physical page and original text range. This requires no new public field, schema or identity migration.

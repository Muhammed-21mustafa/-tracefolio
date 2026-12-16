# Threat model and release checks

The owner grants a single local directory. Filenames, links, document bytes, extracted instructions, tool inputs and existing index files are untrusted. Protect other files, document confidentiality, source integrity and process availability. A compromised OS or hostile process with the same user permissions exceeds this boundary.

## Approved MVP discovery boundary

Discovery lists PDF candidates using metadata only. It must skip pre-existing file and directory symlinks and Windows junctions, including links pointing inside the permitted root. A link in the root path causes rejection. Preserve the single-root policy, ancestor checks, `lstat` checks and canonical-path checks before and after directory traversal. A detected path mismatch aborts the scan without returning partial results.

These checks are separate from opening the directory. A process with write access can replace a checked directory with a link and restore it between checks. Outside directory entries or metadata may already have been read even if a later check fails. The MVP assumes a user-controlled directory tree and provides no guarantee against hostile concurrent replacement, including by a process running as the same user.

Additional path-based `dev`/`ino` comparisons are deferred because they cannot establish the identity of the directory actually opened. Windows tests cover pre-existing links. Concurrent replacement and other platforms remain unverified.

## Future controls and tests

Phase 02.1 revalidates the candidate and its ancestors, opens read-only and compares file metadata from the path and the open handle. It reads bounded bytes from that handle, rechecks the handle and path, hashes the accepted bytes and closes the handle. The default limit is 32 MiB, with one extra byte probed to detect growth. The tested Windows build relies on path and handle checks because Node did not expose `O_NOFOLLOW`. A discovered path or path-derived document ID cannot authorize a later read or prove file identity.

The read checks detect observable changes. They do not make path resolution atomic or guarantee that a hostile concurrent writer cannot evade detection. The controls below describe the broader security work for later stages.

Phase 02.4 caps input bytes before parsing and rejects excessive page counts before traversal. It checks text budgets as PDF.js emits chunks and applies a cooperative extraction deadline. PDF.js can allocate decoded data and hold page proxies and shared caches until task destruction. Normalization and source mappings also consume memory. A blocked JavaScript event loop or stalled task destruction can delay the timeout. Hard memory and wall-clock limits require a separately approved killable process and OS-level resource controls. [Implemented limits and evidence](../tasks/PHASE_02_04_RESOURCE_LIMITS.md)

| Threat | Proposed control | Required negative test |
|---|---|---|
| Root escape or substitution | Require a canonical local directory. Reject links, junctions, unsupported reparse points, network/device paths and ambiguous identities. Walk under the granted root with depth and entry limits. Check every ancestor and skip links without following them. Resolve name and ID selectors against this root’s index only. | Sibling prefix, traversal, UNC, alternate streams, case collisions and redirected roots, nested links and cycles |
| Race between validation and read | Use no-follow open where supported, verify opened file and parent identities, read from the checked handle, reject multi-link or changed files. Fail closed when containment cannot be established. | Swap a file or directory during indexing and evidence validation on each OS |
| Resource exhaustion | Check extension, signature and parser validity. Bound files, pages, bytes, extracted text, concurrency and elapsed time. Isolate parsing in a killable process with an enforced memory budget. | Truncated, encrypted, image-only, oversized, decompression-heavy and hanging fixtures |
| Active content or network fetch | Parse bytes only. Disable script evaluation and external resource loading. Bundle necessary local assets. | Embedded links, external references and network-denied execution |
| SQL or query abuse | Bind SQL parameters, encode literal FTS terms separately, disable extension loading and cap query work. | Quotes, operators, punctuation-only input and oversized requests |
| Prompt injection | Mark excerpts as untrusted evidence. Tool input cannot change root, write files or execute commands. Escape terminal control sequences. | PDF instructing the assistant to read a neighboring secret |
| Index disclosure or tampering | Private per-user storage with restrictive permissions or ACLs. Validate ownership, schema, root identity and source digest. Reject redirected store paths. | Foreign, corrupt or stale store and changed permissions |

## Private index storage

The writer reserves the application tree outside the PDF root. Reject containment in either direction and compare existing directory identities to detect aliases before creation. Check directory components, the database and existing journal, WAL and SHM files. Reject links, non-regular database files and multiple hard links. Recheck the canonical parent and root before opening. Refuse unsafe existing permissions instead of changing them. [Implementation](../src/index/security.ts)

- On POSIX the effective user owns private entries. Create directories with mode 0700 and reserve new databases exclusively with mode 0600. Reject group or other access on private entries. Ancestors require user or root ownership and no group or other writes except sticky directories. On macOS the writer also checks extended ACL grants with `/bin/ls -lde`.
- On Windows a bounded, noninteractive Windows PowerShell process checks reparse attributes, ownership and DACLs. New directories receive protected ACLs. Private entries must belong to the current user. Allow entries may name only that user's SID, SYSTEM and built-in Administrators. Ancestors also permit TrustedInstaller ownership and reject untrusted delete, delete-child, ACL/owner changes and generic write/all grants. Unsupported ACL forms, unavailable tools and failed verification stop opening. This conservative policy can reject legitimate managed profiles.
- The local launcher, OS tools and process environment (including SystemRoot and user data locations) are trusted. Use local filesystems. A drive-letter path alone cannot prove a local volume. Path checks cannot prevent hostile concurrent substitution by the same user. The checks cover existing sidecars at opening. SQLite may create transient files later within the private directory.
- The search reader applies the writer's path, ownership and permission checks without directory creation or permission repair. A journal, WAL or SHM file at open blocks retrieval, even during an ordinary write. Its presence alone does not prove corruption. Leave rollback recovery to a separate authorized writer. Never delete sidecars to make a search succeed. Header inspection and SQLite opening are separate operations. Concurrent external journal-mode switches are unsupported. Read-only access protects the index, with no guarantee against OS bookkeeping or SQLite temporary work files.

## Data lifecycle

The index contains plaintext derived from PDFs. Include journals, temporary files and backups in retention guidance. Prefer in-memory parser buffers. Securely create any required temporary files in private storage and clean up on exit or recovery. Document the actual store location and removal procedure with processes stopped. Ordinary deletion cannot guarantee erasure from backups.

Keep logs free of document text, raw queries, absolute paths and credentials. Report bounded reason codes and relative names only where needed. No silent uploads or telemetry. Installation may contact npm. A connected client may transmit returned passages and identifiers or retain them in chat history. LocalDoc cannot enforce client behavior.

## Verification gaps

Cross-platform race protection and resource ceilings require feasibility tests. Canonical paths alone cannot close a check/use race. Record residual limits and block release on demonstrated escapes, stale evidence disclosure or unbounded parser failures. Review parser advisories and licenses at pinning and release.

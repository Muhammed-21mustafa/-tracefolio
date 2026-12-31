# Tracefolio delivery roadmap

The first desktop milestone is a local library people can search without a terminal, account or assistant. The CLI remains the reference for matching and evidence. [Status](STATUS.md) records what has actually run. [Product requirements](PRODUCT_SPEC.md) define the acceptance criteria.

## Foundation on main

| Phase | Delivered capability |
|---|---|
| 00–01 · Planning and foundation | Scope, TypeScript build, CLI entry point and packaging checks |
| 02 · PDF processing | Guarded reads, PDF.js extraction, physical pages, Unicode mappings and resource budgets |
| 03 · Local indexing and standalone search | Atomic refresh, read-only SQLite search, verified excerpts and UAT-A |
| 03.3 · Product preparation | Document the working CLI, record the UAT evidence and put desktop use before MCP |

## Next user outcomes

| Phase | What the user can do | Evidence needed before closure |
|---|---|---|
| 04 · Desktop library | Select a folder, refresh it, inspect document status and search without a terminal | Restart and reuse the same index. Demonstrate CLI parity, visible incomplete results and responsive indexing on Windows, macOS and Linux. |
| 05 · PDF viewer | Open the cited physical page and identify the passage | Recheck source identity on open. Test blank pages, duplicate names, changed files and difficult layouts. Omit uncertain highlights. Run a desktop usability trial. |
| 06 · Optional MCP | Search an explicitly shared collection from an assistant | Protocol tests and a recorded walkthrough in at least one named client, including denied access and insufficient evidence. |
| 07 · Grounded questions | Ask questions in natural language and inspect supporting sources | Evaluate semantic retrieval and page-linked chunks against the lexical baseline. Measure citation accuracy and abstention. Require explicit choices about external processing. |
| 08 · Distribution and team needs | Install a reviewed build and evaluate shared workflows | Decide release channels separately. Check clean installs, licensing, package contents, security and changelog. Assess permissions, versioning and recovery before authorizing collaboration or edits. |

## Phase 04 delivery plan

1. **04.1 · Desktop feasibility.** Open a window, select a test folder and return a verified hit through the existing backend. Validate the runtime and security checks in [architecture](ARCHITECTURE.md#desktop-feasibility). A framework choice is still open.
2. **04.2 · Library.** Show the active root, document list and last published coverage. Distinguish a running refresh, a partial publication and an unsuccessful attempt. Revalidate the selected folder on restart.
3. **04.3 · Search.** Expose name and ID selection, physical page and excerpt. Distinguish no matches, incomplete coverage and display limits. Discard responses from an old folder or superseded query.
4. **04.4 · Acceptance.** Compare results with the CLI on the same snapshot. Test Unicode paths, stale sources, permission failures, offline use and responsiveness on actual desktop runners. Record user feedback and unresolved failures.

One authorized root per operation remains the boundary. Cross-library search, watchers, OCR and source editing are outside Phase 04. No publication or distribution channel has been approved.

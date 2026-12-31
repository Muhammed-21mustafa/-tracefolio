# Tracefolio product specification

Tracefolio helps people locate and verify passages in their own documents. A developer comparing technical manuals and a student checking lecture notes should both be able to use the library locally without an assistant.

## Reference workflow

1. Select one permitted folder. Index its text PDFs, including nested folders, and inspect which documents were processed.
2. Search for a complete expression such as `timeoutMs`. Use relative paths to distinguish two copies of `manual.pdf`. A rank alone cannot identify the intended edition.
3. Check the physical page and excerpt. Today the user opens the file in a separate viewer. Phase 05 brings navigation into Tracefolio.
4. Refresh explicitly after edits. A changed source must never be cited as current using its old text.
5. Optionally share a selected library with an assistant in Phase 06. Local search must still work with the assistant disconnected.

## Requirements and delivery

P1–P7 retain their original identifiers. The desktop milestone moves ahead of P5. Earlier references to an assistant-first workflow describe the previous sequence.

| ID | Requirement | Evidence and scope |
|---|---|---|
| P1 | Recursively index one authorized root and skip links | Exclude a neighboring folder and reject redirected roots. |
| P2 | Disambiguate documents and preserve evidence | The search service accepts a partial basename and an exact document ID. The CLI prints rank, relative path, physical page and excerpt. Expose selection in the desktop UI. |
| P3 | Detect wrong-version retrieval | Use conflicting settings and labeled queries. Preserve literal version distinctions and ask for clarification when the edition is ambiguous. |
| P4 | Communicate missing or incomplete evidence | Test a complete miss, an invalid request, budget exhaustion, partial coverage and changed sources separately. |
| P5 | Optional MCP integration, Phase 06 | Verify a real client can search an explicitly authorized folder and cite the correct manual and physical page. |
| P6 | Standalone executable in an npm-installable package | Install a local tarball in a clean consumer and run index, refresh and search. Public publication needs separate approval. |
| P7 | Windows, macOS and Linux | Verify the CLI and the future desktop application separately on each OS. |

## Desktop acceptance

- **Phase 04:** A user can select a folder, inspect the library, refresh, restart and search without a terminal. Start with one active root. Remembering additional folders is optional. Removing a library reference must never delete source files.
- Use the same evidence and matching rules as the CLI. Show the last successful publication separately from a failed attempt. Give progress counts only when the backend can substantiate them.
- **Phase 05:** Open the exact verified PDF at its 1-based physical page. Highlight only a reliable visual match. If the source changed, request a refresh. If placement is uncertain, show the page and excerpt without a highlight.

## Trust and future scope

The local index contains document text. A future assistant may send filenames and passages to a model provider. Selecting a local folder does not grant permission to share its content externally. Explain data flow before enabling an integration.

[Later milestones](ROADMAP.md) cover semantic retrieval and grounded answers. Source editing, history, rollback, roles and approvals remain long-term product questions. No source mutation is part of the desktop search workflow.

# Product specification

## Approved MVP

The first user is a developer consulting local technical manuals. Success means finding a checkable passage in the intended version while working inside an assistant.

| ID | Requirement | Evidence required |
|---|---|---|
| P1 | Index and search text PDFs recursively under one authorized root, skipping links | Local run with a neighboring folder excluded |
| P2 | Support partial name filtering and unique IDs. Return ID, document name, PDF page, excerpt and rank | Compare each hit with the original page |
| P3 | Detect wrong-version retrieval in evaluation | Nearly identical manuals with conflicting settings and labeled questions |
| P4 | Explicitly report no evidence found | Empty-match case plus separate error and incomplete-coverage cases |
| P5 | Real assistant integration over MCP | At least one recorded client walkthrough |
| P6 | npm-installable package with an independent executable | Clean tarball install and standalone index/search without an assistant |
| P7 | Windows, macOS and Linux support | Actual package execution on each OS |

## Reference flow

1. The developer grants one directory containing two editions of a manual. LocalDoc reports indexed and skipped documents and pages.
2. The developer connects the assistant to that same folder and asks which timeout setting applies in version 2.4.
3. The assistant searches for technical terms and narrows to the named manual when necessary. LocalDoc returns ranked passages and coverage information.
4. The assistant cites the manual, physical page and supporting quote. If the edition is ambiguous it asks for clarification. If no passage supports the claim it reports insufficient evidence.
5. The developer checks the quote in a PDF viewer and explicitly refreshes after edits.

LocalDoc controls returned evidence. The client controls wording, tool use and model behavior. A lexical hit can be irrelevant. A zero-hit search says only that the indexed text yielded no match for that request.

## Proposed boundaries

Approved scope includes nested directories, skips symbolic links and forbids root escape. Users can filter by part of a document name and select a unique document ID when names collide. Automatic version parsing and advanced filters are deferred. Manual refresh and document-language keyword search remain proposals.

## Deferred

Ollama and other server-side generation, OCR, semantic or hybrid search, GUI, additional formats, multi-root search, watchers, summary and comparison tools. Revisit against measured failures and user demand.

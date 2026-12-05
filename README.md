# Tracefolio

Tracefolio is a document intelligence and change management project for teams. It starts with a practical question: **Which document says this, and where can I check it?**

The first release will focus on local search across technical PDFs. Over time, the aim is to help teams review changes, compare versions and give AI assistants access to passages people can verify.

**Current status · Early development.** The PDF processing code works in the source tree. The command-line interface currently offers `--help` and `--version`. Indexing, search and assistant integration are still in development.

## What a search should look like

Suppose two manuals give different values for `timeoutMs`. A search should show both passages and make their sources easy to distinguish.

| Source | PDF page | Passage |
|---|---:|---|
| `A/manual.pdf` | 2 | `Ayar: timeoutMs = 30.` |
| `B/manual.pdf` | 2 | `Ayar: timeoutMs = 90.` |

This example uses the repository’s test PDFs to illustrate the planned search experience. If a file changes, disappears or can no longer be read, Tracefolio should withhold its old passages and tell you that the results are incomplete.

## What works today

- Discover PDFs in one permitted folder and its subfolders, skipping symbolic links and Windows junctions.
- Read a PDF without modifying it and compute a SHA-256 fingerprint from the bytes read.
- Extract text with PDF.js, keeping physical page numbers even when a page is blank.
- Preserve the extracted text and map positions in normalized text back to the original passage.

The reader targets PDFs with a text layer. Scanned pages require OCR, which is outside the first release. Current processing budgets include 32 MiB and 500 pages per document.

## Try it from source

Use npm and Node.js 22.22.1 or later in the 22.x series, or 24.15.0 or later in the 24.x series.

```sh
git clone https://github.com/Muhammed-21mustafa/-tracefolio.git tracefolio
cd tracefolio
npm ci --ignore-scripts
npm run build
node dist/cli/main.js --help
node dist/cli/main.js --version
```

The CLI and older design notes still use the working name **LocalDoc**. The npm package is private and unpublished.

To see how the project checks the two manuals above, run the isolated tests after building.

```sh
node --test test/traceability.test.mjs test/same-read.test.mjs
```

These tests check source passages and simulate a file changing between reading and text extraction. For the main test suite, run `npm test`. The SQLite driver evaluation runs separately with `node --test test/sqlite-driver.test.mjs`.

## Where the project is headed

The first milestone is standalone search with page references, followed by access through the Model Context Protocol (MCP). Search should work without an AI model. A connected assistant may send retrieved passages and filenames to its model provider.

Longer-term goals include opening a document at the matching passage, tracking versions and letting authorized teammates propose, approve and roll back changes to supported source files.

## Project resources

- [Development status](docs/STATUS.md) and [product direction](docs/PRODUCT_SCOPE_GAP_ANALYSIS.md)
- [Architecture](docs/ARCHITECTURE.md) and [security boundaries](docs/SECURITY.md)
- [Testing](docs/TESTING.md) and [contributing](docs/CONTRIBUTING.md)

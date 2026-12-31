# Tracefolio

Search a folder of local PDFs and see **which file, which physical page, and which passage** supports each result. Tracefolio works without an AI account or a running assistant.

**Available today:** a command-line tool for text PDFs on Windows, macOS and Linux. The desktop library and PDF viewer are [next on the roadmap](docs/ROADMAP.md). The npm package is private and unpublished.

## Try two manuals with the same filename

Use Git, npm and Node.js **22.22.1 or later in 22.x** or **24.15.0 or later in 24.x**. Run these commands in a local directory where you can create a new checkout.

```sh
git clone https://github.com/Muhammed-21mustafa/-tracefolio.git tracefolio
cd tracefolio
npm ci --ignore-scripts
npm run build
node dist/cli/main.js index "./test/fixtures/trace"
node dist/cli/main.js search "./test/fixtures/trace" "timeoutMs"
```

The two sample PDFs contain five pages. The search returns three passages:

```text
Verified results shown: 3

[1] A/manual.pdf | PDF page 2
    😀 Ayar: timeoutMs = 30.

[2] A/manual.pdf | PDF page 3
    😀 Ayar: timeoutMs = 60.

[3] B/manual.pdf | PDF page 2
    😀 Ayar: timeoutMs = 90.
```

The relative paths distinguish the manuals. Open [manual A](test/fixtures/trace/A/manual.pdf) and [manual B](test/fixtures/trace/B/manual.pdf) at page 2 to compare the values. Printed page labels can differ from the physical PDF page.

## Search your own folder

Replace the example path with a folder you trust. Keep quotes around paths and phrases containing spaces.

```sh
node dist/cli/main.js index "./Technical Documents"
node dist/cli/main.js search "./Technical Documents" "HTTP 404"
```

- **Refresh manually.** Run `index` again after adding, editing, moving or deleting PDFs. Tracefolio scans subfolders, skips links and reuses unchanged complete records after checking the file contents.
- **Search exact expressions.** Case and accents matter. `timeoutMs` differs from `timeoutms`, and `2.4` differs from `2.40`. Whitespace is normalized within a page. Try a shorter complete term if a phrase spans pages.
- **Check the status.** Search reads the last published index and verifies source hashes before showing passages. New files and new text require a refresh. Up to five verified page results are shown. Reaching five does not establish the total.

| Exit | Meaning | What to do |
|---|---|---|
| 0 | Completed, possibly with no verified matches | Check spelling, case and the last refresh. |
| 1 | Operation failed | Read the diagnostic. Check the folder, index and permissions. |
| 2 | Invalid input | Run `node dist/cli/main.js --help`. |
| 3 | Incomplete indexing or search | Review the warning. Valid hits may still appear. A partial publication and an unpublished refresh are different outcomes. |

## Privacy and limits

Indexing and search run locally. Installation may contact npm. The per-user [SQLite index](docs/ARCHITECTURE.md#step-31a--internal-writer) contains extracted text in plaintext. Treat it as sensitive as the PDFs. Removing a PDF does not immediately remove its indexed text. See [security and retention](docs/SECURITY.md).

Image-only pages need OCR, which Tracefolio does not provide. PDF layout can split visible words or change reading order. A completed search describes the indexed text, not every mark visible on a page.

Current processing budgets include 32 MiB and 500 pages per PDF. If a refresh exceeds its 64 MiB preparation allowance, the previous publication is preserved. Try indexing a smaller subfolder as a separate collection.

## Project resources

- [Status and validation](docs/STATUS.md) · [Product scope](docs/PRODUCT_SPEC.md) · [Roadmap](docs/ROADMAP.md)
- [Architecture](docs/ARCHITECTURE.md) · [Testing](docs/TESTING.md) · [Contributing](docs/CONTRIBUTING.md)

The executable is called `tracefolio`. The private package manifest and historical records still use the working name `localdoc-mcp`.

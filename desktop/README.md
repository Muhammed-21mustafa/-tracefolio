# Tracefolio desktop · Find & Verify

Development build for one explicitly selected folder. Open a document in Library or select a search result to see the physical PDF page. The core renders verified bytes and returns a page image. Use Source for the exact excerpt. The viewer highlights the matching text block in yellow. For the exact words, see the highlighted excerpt. Use Review issues in Library to inspect incomplete indexing.

## Run from the repository root

Use a supported Node 22 (22.22.1 or newer) or Node 24 (24.15.0 or newer) and npm. On a fresh checkout run `npm ci`, then `cd desktop`, `npm ci`, and `npm start`. For an installed workspace run `npm start --prefix desktop` from the root.

The launcher uses the absolute executable of the Node process that invoked it. Use a trusted checkout, runtime and environment. The development launcher is not a packaged application. The root CLI and the desktop app share the same per-user index for the same canonical folder. Refresh publishes real changes to it. The last selected folder is restored after an identity check when OS encryption is available. The × beside the active folder forgets the selection without deleting the index. Choosing an existing library opens it read-only. A new library needs **Index folder**.

## Semantic search preview

Select Semantic in Search and describe a topic in Turkish or English. Narrow the folder or file for large collections. Up to five distinct pages are ranked by cosine similarity. The digest check verifies the source file only. Even unrelated passages may rank. This mode does not generate answers.

Install the four files from [Xenova multilingual-e5-small](https://huggingface.co/Xenova/multilingual-e5-small/tree/761b726dd34fb83930e26aab4e9ac3899aa1fa78) under `TracefolioModels/e5-small-761b726` beneath `%LOCALAPPDATA%` on Windows or your home directory elsewhere. Preserve `config.json`, `tokenizer.json`, `tokenizer_config.json` and `onnx/model_quantized.onnx`. The core checks file hashes and loads the model offline. Run `npm run test:semantic --prefix desktop` from the repository root to test it with temporary PDFs.

A query compares at most 32 matching documents, 512 text pages and 256 passages in index order. An incomplete search can miss later matches. Passage vectors are cached only in memory and cleared on refresh or folder selection.

## Acceptance

- Run `npm test` in this directory for the IPC contract and independent Node core tests. They use a temporary copy of the public fixtures. Run the existing suite separately in the repository root.
- In a clean test profile choose the repository's `test/fixtures/trace` folder with the system picker. Index it and check for two complete PDFs. Enter `timeoutMs` and press Enter. Expect A/manual.pdf pages 2 and 3, then B/manual.pdf page 2. Select each and compare the excerpt and physical page with `node dist/cli/main.js search "<absolute fixture folder>" timeoutMs` run at the repository root in the same profile.
- Check Details for the SHA-256 and half-open UTF-16 offsets. Search for lowercase `timeoutms` in Exact mode and expect no verified matches. Flexible mode should return three pages. Test the folder filter with `A` and the file name filter with `manual`. Filters are case-sensitive. Restart and check the folder is restored on Windows. Search again without refreshing. The last publication time should not change.
- Use Ctrl/Cmd K to focus search and arrow keys to select results. Use the separator to resize the results pane.
- An incomplete search may still have verified hits. A result limit does not establish the total. SHA verification applies at search time. If the source may have changed, rerun the search or refresh.

## Architecture and release boundary

The window uses a sandboxed preload, a local allowlist of three assets and a single in-flight request. The main process grants one folder from the native dialog. The core uses the CLI backend modules, with its own copy of the same 64 MiB preparation policy. Keep that constant aligned with the CLI. The worker uses the repository's installed pdfjs-dist package and its resources. It has local user privileges and is not an OS sandbox. On shutdown IPC disconnects and the core has five seconds to finish before forced termination.

Before distribution, select a patched, pinned Node runtime per OS and architecture, verify signed releases and checksums, retain license notices, and sign the application including its helper. Put the runtime, core and PDF.js modules and assets outside ASAR in a trusted resources location. Resolve them independently of PATH and developer environment variables. Test upgrades, offline restart, child shutdown and index protection on each target. Packaged execution remains disabled until that work is approved.

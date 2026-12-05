# Phase 02.4 · Resource limits, reliability and failure handling

## Implemented limits

Internal overrides accept positive safe integers up to the defaults. Operators can lower the limits for tighter budgets and tests.

| Limit | Default | Reason and observed boundary |
|---|---:|---|
| PDF input | 32 MiB | Keep the guarded reader's established cap and independently check the input view before starting PDF.js. Equality and one byte over were tested with a lower configured cap on a valid PDF. |
| Pages | 500 | Accommodate long manuals while limiting page traversal and cached proxies. A compact valid 500-page PDF passed and a valid 501-page PDF was rejected. |
| Text per page | 250,000 UTF-16 units | Allow dense manual pages while limiting the input to page normalization. Reject the page on excess, preserve its ordinal and continue if the document stays within its budget. Equality and overrun were tested with a lower configured cap. |
| Text per document | 4,000,000 UTF-16 units | Limit the output retained across pages. Count raw emitted text including synthesized line feeds and discarded page tails. Independently limit normalized output. Overrun discards the whole result. Equality and overrun were tested with a lower configured cap. |
| Processing deadline | 30 seconds | A starting budget for local parsing, checked with a monotonic clock and an abort timer. A controlled hung asynchronous page read was tested with a 1-second override. File I/O before extraction is outside this deadline. |

These are operational defaults rather than workload-derived thresholds. Text limits count string units and do not bound total heap or resident memory.

## Handling failures and cleanup

The adapter streams one page at a time and checks incoming units before appending. For an oversized page it drains the rest without accumulating its text, still charging the document budget. Direct stream cancellation during a limit failure produced an upstream CLOSED-controller rejection during testing. Releasing the reader and destroying the document transport on document failure avoids that path. Each opened page is cleaned and the loading task is destroyed in finally blocks. Tests observe real cleanup and destruction on success and error, reader lock release on timeout, and rejection of output when page cleanup fails.

Document failures carry a reason and no page text. PDF.js password requests are classified as encrypted documents. A document with empty or raster-only pages can be processed completely and still have no extractable text. Page errors produce explicit failure records alongside the pages that succeeded. Each attempt uses only current bytes. A later index refresh must remove old pages for failed replacements. Persisted snapshot behavior remains future work.

PDF.js 6.5.438 retains its page cache and page promises after per-page cleanup. The transport clears these during destruction along with common objects and font resources. Single-page streaming limits the adapter's accumulation. PDF.js can still buffer chunks and allocate decoded objects before passing data to the adapter. [Pinned upstream implementation](https://github.com/mozilla/pdf.js/blob/v6.5.438/src/display/api.js)

## Verification and follow-up

On Windows x64 and Node 22.22.1, typecheck, lint, build and all 24 test results passed with zero skips. Tests include malformed, truncated and password-protected inputs, an injected page failure followed by valid pages, an injected async stall, injected cleanup failure and no reuse of previous page text on document failure. The 500/501-page test took about 0.52 seconds including fixture generation and assertions in the final full run. Peak memory was not measured. macOS and Linux were not tested.

The in-process deadline can interrupt awaits while the event loop is responsive. Synchronous parsing, decompression or normalization can delay it. Task destruction is awaited, so stalled destruction can delay completion. A supervised child process is necessary for a reliably enforceable wall-clock cutoff against a stuck parser. A hard total-memory limit also requires OS-level controls in addition to a child process. Evaluate cross-platform enforcement before promising either guarantee. Isolation requires separate approval.

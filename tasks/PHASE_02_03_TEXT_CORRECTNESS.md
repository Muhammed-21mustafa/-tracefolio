# Phase 02.3 · Text extraction correctness and normalization

Completed on Windows x64 with Node 22.22.1. See the [page text contract](../docs/ARCHITECTURE.md#index-lifecycle).

- Preserve PDF.js item strings and reported line endings as display evidence. Generate search text separately with NFC and one space per internal Unicode whitespace run.
- Map searches back to source spans using UTF-16 offsets. Identity spans are coalesced. Changed graphemes and collapsed whitespace retain their full source boundaries. Reject empty, out-of-range and surrogate-splitting requests.
- Verify actual output for Turkish letters, decomposed text, reordered combining marks, supplementary characters, whitespace, paragraph breaks, HTTP status codes and identifiers. The test PDF `versions.pdf` contains `2.4` on page 1, a blank page 2 and `2.40` on page 3. Generated with ReportLab and visually verified with Poppler. These tools are outside the npm dependency graph.
- Verify physical numbers and source slicing across line breaks. The earlier raster-only and malformed/password fixtures remain in the suite.

## Verification

`npm run typecheck`, `npm run lint` and `npm run build` passed. `npm test` built the project and passed 18 results with zero failures or skips, including real Windows symlinks and a junction. The PDF regression tests blocked and observed zero fetch or TCP connection calls.

## Follow-up decisions

PDF.js can infer spacing and emit text in an order that differs from the page's visual layout. Physical page numbering and offsets refer to extracted text. They do not provide PDF glyph coordinates. Complex layout accuracy, future query tokenization, index serialization of source spans and upper memory bounds remain open. Review before starting Phase 02.4.

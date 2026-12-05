# Phase 02.2 · PDF.js feasibility

Windows x64, Node 22.22.1, npm 10.9.4. PDF.js 6.5.438 is pinned as a development dependency for the internal feasibility adapter. The upstream engine range includes the tested version. Apache-2.0 applies to PDF.js itself. Keep bundled asset notices with the upstream package and review redistribution terms before shipping the parser. The test PDF embeds Bitstream Vera with its license included in the fixture directory. [Upstream manifest](https://registry.npmjs.org/pdfjs-dist/6.5.438) · [Mozilla Node example](https://github.com/mozilla/pdf.js/blob/master/examples/node/getinfo.mjs)

The adapter passes only the reader's fresh byte buffer to the document loader. It processes pages by one-based physical position and calls page cleanup and loading task destruction in finally blocks. The legacy build resolves its worker from the package. Standard fonts, CMaps, WASM and ICC assets resolve under local package directories. PDF.js requires a trailing forward slash on these paths, including on Windows. The fixture covers standard Helvetica and embedded Bitstream Vera. It does not exercise every asset.

## Results

| Scenario | Observed result |
|---|---|
| Physical page 1 | `HTTP 404 \| HTTP 500` |
| Physical page 2 | Blank, recorded with no extractable text |
| Physical page 3 | `İstanbul, ışık, güç, öğren` followed by `connectionTimeoutMs \| 2.40` on a new line |
| Physical page 4 | Raster-only page, recorded with no extractable text |
| Truncated document | Rejected with `InvalidPDFException` |
| Password-protected document | Rejected with `PasswordException` |
| Valid file after both failures | Four pages again |

Typecheck, lint, build and 15 test results passed without skips. A fresh temporary directory containing only the manifest, lockfile, compiled output and tests used `npm ci --offline --omit=optional --ignore-scripts --no-audit --no-fund` from a populated npm cache. The PDF test passed in the network-restricted sandbox. Test interceptors recorded zero global fetch calls and TCP socket connects. With Canvas omitted, upstream printed missing-polyfill warnings and text extraction still passed. The first run exposed the Windows asset path separator requirement. A second run caught a typo in the Turkish example, corrected at the fixture.

The fixture PDFs are synthetic, generated locally with ReportLab and Pillow. The composite includes a standard PDF font, a blank page, an embedded Turkish font sample and an image-only page. The second fixture requires a password. Poppler renders of both fixtures were visually reviewed. Neither tool is a project dependency.

## Open items

macOS, Linux, other Node versions, arbitrary PDF encodings, complex reading order, page labeling and enforced parser resource ceilings remain unverified. The adapter groups blank and raster-only pages under the same status. Parser failures reject the extraction attempt. The adapter is internal and outside the shipped CLI file allowlist. The network assertions cover these fixtures and API calls. The next phase requires separate approval.

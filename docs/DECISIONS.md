# Decision record

Reviewed 2026-12-05. Product requirements P1–P7 are approved. Phase 01 selections below supersede the original runtime proposal for the CLI. Later integrations remain proposals. Upstream documentation, development manifests and registry snapshots can describe different builds. Record exact tested versions and evidence before accepting a proposal.

## Phase 01 selections

The owner approved recursive root containment, no symlink traversal, partial document names and unique IDs. Edition parsing is deferred.

The private CLI targets Node 22.22.1+ within 22 and 24.15.0+ within 24 as defined by the package manifest. The CLI uses ESM, NodeNext, a manifest-based version and an npm bin. Phase 01 required no runtime dependencies. Step 3.2 packages PDF.js for indexing.

Registry checks selected TypeScript 7.0.2, Node 22 types 22.20.7 and Biome 2.6.10 as exact development pins. Biome supplies basic lint with one tool. Node’s built-in test runner avoids a separate framework. Platform binaries in development require real runner checks. [TypeScript](https://www.typescriptlang.org/docs/handbook/modules/reference.html) · [Node types](https://www.npmjs.com/package/@types/node) · [Biome](https://biomejs.dev/guides/getting-started/) · [Node tests](https://nodejs.org/api/test.html)

## D1 · Original runtime and compiler proposal

Propose a maintained Node 24 LTS patch for the first matrix, with 24.15.0 as a candidate lower bound. Check security updates before setting the floor. Test the lowest advertised and latest supported patch. Node 22 widens reach but adds a compatibility lane. Node 26 is another candidate after the baseline passes. Set an explicit supported range in `engines` and a friendly startup check because npm may only warn. [Node releases](https://nodejs.org/en/about/previous-releases) · [npm manifest](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/)

Propose strict TypeScript, ESM, `NodeNext` and emitted relative `.js` imports. Pin a compatible compiler and Node types for development. The SDK workspace lists TypeScript `^5.9.3`, a useful starting point rather than a consumer minimum. Test declarations from the selected SDK, validator and parser together. End users run compiled JS. Dual CommonJS/ESM output expands compatibility at the cost of two resolution paths. [SDK workspace](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/pnpm-workspace.yaml) · [TypeScript modules](https://www.typescriptlang.org/docs/handbook/modules/reference.html)

## D2 · MCP surface

The official stable v2 line splits server and client packages. The reviewed server development manifest declares Node `>=20`. Use `McpServer` from `@modelcontextprotocol/server` and `registerTool(name, config, handler)` with object input and output schemas. Zod 4 is one Standard Schema option. Keep `@modelcontextprotocol/client` test-only if needed. [SDK](https://github.com/modelcontextprotocol/typescript-sdk) · [Server manifest](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/packages/server/package.json) · [Tool results](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)

Prefer `serveStdio(factory)` from `@modelcontextprotocol/server/stdio` and close the returned handle. The serving guide describes legacy client support by default. The repository overview also shows `StdioServerTransport` and `server.connect(transport)`. Verify factory exports, protocol negotiation and shutdown in the pinned release. Registry version remains unconfirmed. HTTP adds remote access and authentication concerns. [Official stdio guide](https://ts.sdk.modelcontextprotocol.io/v2/serving/stdio)

## D3 · PDF extraction

Try `pdfjs-dist` with bounded bytes. Iterate `getPage(i)` from 1 to `numPages` and collect `getTextContent()` per page. Test reading order, breaks, Unicode and cleanup. The registry snapshot for 6.5.438 declares `>=22.13.0 || >=24` and optional native canvas. The development manifest has different patch floors. Verify the published Node entry point, assets and text-only startup with optional packages present and omitted. [Mozilla Node example](https://github.com/mozilla/pdf.js/blob/master/examples/node/getinfo.mjs) · [Package snapshot](https://registry.npmjs.org/pdfjs-dist/6.5.438) · [Development manifest](https://github.com/mozilla/pdf.js/blob/master/package.json)

A wrapper reduces glue but must expose page boundaries and parser controls. Poppler offers an independent extraction baseline but adds OS executable distribution and licensing work. Choose against the same fixtures, resource limits and clean installs. Avoid splitting a flattened document into guessed pages.

## D4 · Storage and ranking

**Phase 03.2 owner decision.** The [approved search rules and examples](PHASE_03_02_VALIDATION_PLAN.md#approved-mvp-rules-and-expected-outcomes) govern literal versions, identifiers, ordinary words and HTTP pairs across one five-language collection. Open punctuation and compound forms are listed separately. Step 3.2 exposes the implemented exact search through the CLI.

Try SQLite FTS5 with page rows and BM25. Its lower scores sort first. Literal query construction and identifier checks are needed because punctuation can split tokens. Compare against a plain page scan for correctness. A scan is simple but lacks relevance ranking. Embeddings add model downloads and evaluation cost. [FTS5 and BM25](https://www.sqlite.org/fts5.html#the_bm25_function)

### MVP SQLite driver

**Accepted by the owner on 2026-12-06.** Use Node's built-in `node:sqlite` for the MVP. It needs no additional native npm package. Across Windows, macOS and Ubuntu, four Node targets per OS passed 18 isolated checks each (216 passes, zero failures or skips). [Hosted driver qualification](PHASE_03_02_TECHNICAL_SPIKE_REPORT.md#hosted-driver-qualification)

Keep SQLite connections, statements and transactions behind a replaceable internal storage layer. Keep driver-specific types out of application and public interfaces. `DatabaseSync` blocks the calling thread, including during lock waits. Bound database work and measure event-loop delays under representative workloads.

Performance on large collections and under high concurrency remains unproven. Step 3.2 verified the packaged CLI end to end on all 12 application targets. The separate [driver check on macOS ARM64 and Node 22.x](STATUS.md#step-32--standalone-pdf-cli--complete-on-main) remains unverified for this change after a runner capacity cancellation. Revisit the driver if measured latency, concurrency or runtime support warrants a change.

Alternatives considered include `better-sqlite3` with prebuilt binaries and possible local compilation where unavailable. WASM avoids platform binaries but adds asset and persistence complexity. [Node SQLite](https://github.com/nodejs/node/blob/v24.x/doc/api/sqlite.md) · [better-sqlite3](https://github.com/WiseLibs/better-sqlite3)

## D5 · Distribution and configuration

Step 3.2 ships a single npm `bin`, `tracefolio`, pointing to compiled JS with a Node shebang. Allowlist runtime files and necessary assets. Build before packing. A pinned local install offers repeatability. Global installation simplifies terminal use but depends on PATH. On-demand `npm exec` can fetch packages and prompt during startup. Prefer a preinstalled executable for MCP.

Client configuration should use a command and separate argument strings. Test direct Node plus absolute installed entry path where a Windows client cannot launch a `.cmd` shim. A root argument is explicit and portable but visible in process listings. Config files simplify reuse while adding discovery and precedence rules. [npm bin and files](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/) · [npm pack](https://docs.npmjs.com/cli/v11/commands/npm-pack/)

The private package is `localdoc-mcp`. Public package naming, licensing and first client selection remain open. Check registry availability, namespace rights and dependency licenses before final naming and release. A successful tarball install demonstrates packaging. Public registry installation requires a separately approved publication.

## D6 · Step 3.1c closure · 2026-12-18

**Accepted.** Keep the existing PDF.js spacing thresholds, original `displayText`, normalized `searchText` and UTF-16 source mapping. Do not ship geometric space removal. In the [investigation](STEP_03_01C_TEXT_EXTRACTION_INVESTIGATION.md), PDF.js inferred spaces within one text item. On physical page 82 of *Python dla wszystkich*, a visible `żółć` is extracted as `ż ó ł ć` and can be missed even when the index is complete. Page 81 prose matches. This is a known extraction limitation. Exact evidence must continue to quote the stored display slice.

The [experiment](STEP_03_01C_EXTRACTION_ACCURACY_EXPERIMENT.md) recovered 7/10 broken real expressions but damaged 6/12 designed negative controls. Identical gap geometry can represent opposite author intent. Keep the prototype isolated. Revisit only with new evidence across unrelated books and reliable source alignment.

Retain **64 MiB (67,108,864 bytes) per refresh** as the provisional MVP preparation policy. The caller still supplies `preparationBytes` explicitly. No default was added to storage or refresh. The [real sets](STEP_03_01C_REAL_PDF_VALIDATION.md) passed 6/6 probes. The [synthetic 1,600-page set](STEP_03_01C_PERFORMANCE.md) needed 76.35 MiB and exceeded the allowance 3/3 times. 128 MiB was experimental only. The allowance measures staged records, strings and mapping spans. It cannot cap process memory or guarantee a collection size. Preserve the previous publication on overflow and report the unsuccessful refresh. Keep 500 physical pages per PDF as a separate processing budget. Neither budget determines PDF validity.

## D7 · Desktop before assistant integration · 2026-12-21

**Product direction.** Make the local library useful without a terminal or AI account. Phase 04 covers the desktop library and search. Phase 05 adds verified page navigation and highlighting where reliable. Phase 06 retains P5 as an optional integration. The [roadmap](ROADMAP.md) supersedes the earlier assistant-first sequence.

Keep one active root per operation and share the existing indexing, evidence and read-only search behavior across clients. An authorized local folder is not an automatic grant to an external assistant. Electron, React and TypeScript are candidates for a feasibility check. Framework selection, dependency changes, package naming, publication and team access remain separate decisions.

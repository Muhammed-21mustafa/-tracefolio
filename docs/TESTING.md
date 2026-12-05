# Verification plan

## Discovery suite

Run `npm test` with permission to create symlinks. Permission failures fail the suite. On restricted Windows accounts, prepare a temporary fixture with ordinary files `root/nested/normal.pdf` and `root-other/secret.pdf`. Create a file symlink `root/nested/alias.pdf` to the secret and a directory symlink `root/nested/escape` to `root-other` using absolute targets. Set `LOCALDOC_LINK_FIXTURE` to the fixture base for the test process. The tests validate the links and targets before scanning and create the Windows junction independently. Remove the prepared fixture after the run. Empty files suffice for metadata-only discovery.

See [status](STATUS.md) for executed CLI checks. Retrieval and integration checks below are planned. Store reproducible commands, fixture revision, package digest, OS, architecture, exact runtime and outcomes with each run.

## Version and citation evaluation

Create redistributable synthetic PDFs and an independently authored answer key. In the fictional Atlas 2.3 manual the timeout key is `connectTimeoutMs` on physical page 3. In 2.4 it is `connectionTimeoutMs` on page 5. Repeat the same heading in both. Add a 2.40 distractor, a blank page, an offset printed page label and a matching table of contents entry. Include Turkish characters, wrapped identifiers, missing topics and ambiguous editions.

For each question record query terms, optional partial name or unique ID filter, expected document/page pairs, literal supporting span, forbidden edition and whether a supported answer exists. Label directly from the rendered originals. Separate development examples from held-out questions and report filtered and unfiltered runs separately.

| Measure | Calculation or check |
|---|---|
| Hit@3 | Fraction of answerable questions with any gold pair in the first three |
| MRR | Mean reciprocal rank of the first gold pair across answerable questions, zero for misses |
| Wrong edition at rank 1 | Fraction of version-specific questions whose first hit belongs to a forbidden edition. Report misses separately. |
| Citation accuracy | Fraction of returned excerpts verified on the named physical page under documented whitespace normalization |
| Unsupported answers | Count client claims without supporting evidence on negative and ambiguous questions |

Proposed gate for the small reference suite: every explicit ID filter excludes other editions, the canonical answer ranks first, every returned citation checks out and all literal misses are explicit. A keyword overlap without an answer tests client abstention separately. Publish sample counts and failures. Set broader quality and speed targets after baseline measurements.

## Automated checks

- Verify nested duplicate basenames have distinct IDs, substring filters return both, ID selection isolates one and nested links never expose external content.
- Unit checks cover normalization offsets, stable tie order, limits, filename validation, punctuation, schema rejection and error mapping.
- Integration checks cover edit, delete, rename, identical timestamps with changed bytes, interrupted refresh, concurrent readers/writers, corrupt stores, partial extraction and root changes. Apply every negative case in [security](SECURITY.md).
- Spawn the installed stdio process. Verify discovery, tool call, output schema, matching text and structured data, clean stdout, failure signaling, EOF and shutdown. Compare with standalone results.
- On actual Windows, macOS and Linux runners, install the same packed artifact in a fresh project outside the checkout with development dependencies omitted. Run help, index, search and MCP tests on the advertised minimum and current supported patch. Include spaces and Unicode in paths, Windows shims and junctions, POSIX permissions and links, case and Unicode normalization differences. Record CPU architecture and untested combinations.
- Run without model credentials or network after installation. Inspect package contents for private files and missing assets. Pending or skipped platform checks remain open.

## Real client and performance

Record client/model versions, OS, launch arguments with private paths redacted, tool inputs, returned hits and final answer using synthetic data. Ask the 2.4, absent-topic and ambiguous-edition questions. Verify quotes against originals and log retrieval and generation failures separately. A protocol harness alone leaves P5 open.

Compare ranked retrieval with a literal page scan on the same fixed corpus. Record corpus size, extraction failures, cold indexing and refresh time, peak memory and search p50/p95 including freshness checks. Separate cold and warm runs, record repetitions and machine details, and exclude model latency from retrieval timings.

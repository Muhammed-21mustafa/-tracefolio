# Working on LocalDoc MCP

1. Start every session here, then read [status](docs/STATUS.md). Open the active task and only relevant sections of linked documents.
2. Follow the approved [product scope](docs/PRODUCT_SPEC.md). Implementation requires owner approval. Ask before material changes to scope, dependencies, security or public contracts. Never push or publish without explicit approval.
3. Keep retrieval local and independent of models. Share application behavior across CLI and MCP. Use strict TypeScript, validated boundaries and bounded outputs.
4. Enforce one explicitly permitted root. Treat PDFs, paths, indexes and queries as untrusted. Preserve source locations. Reserve server stdout for MCP.
5. Work one milestone at a time. Run relevant [checks](docs/TESTING.md), review the diff and distinguish observed results from targets.
6. Update status and the active task at handoff. Record changed decisions and behavior in their owning docs. Report changes, reasoning, checks, limitations and the smallest next step.

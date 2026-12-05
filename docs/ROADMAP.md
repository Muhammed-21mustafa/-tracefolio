# Delivery roadmap

Each milestone depends on the previous gate. Effort is relative. Security and cross-platform installation have the largest uncertainty.

| Phase | Scope | Exit evidence |
|---|---|---|
| 00 · Planning | Product and technical review | Scope approved |
| 01 · Project Foundation & CLI | Strict build, lint, CLI and distribution | Local installed executable passes. Three-OS CI matrix prepared. Track actual runs separately. |
| 02 · Local indexing | P1, P7 and source lifecycle | Root-bound snapshot, safe failure cases, page preservation and refresh tests pass on real runners. |
| 03 · Standalone search | P2–P4, P6 | Installed command passes the version, citation, coverage and no-match reference suite. Record baseline measurements. |
| 04 · Assistant workflow | P5 | Installed stdio tool passes protocol tests and one named real client completes the reference walkthrough. |
| 05 · Release candidate | P1–P7 | Same tarball passes the full OS matrix. Independent README walkthrough, license review, security checks, changelog and package inventory complete. |
| Release | Public npm distribution | Obtain explicit publication approval, then verify registry installation and startup on all three OS families. |

A failing gate stays open. Record the smallest corrective task in [status](STATUS.md). Reassess deferred features only after the MVP evidence is available. [First phase](../tasks/PHASE_00_FOUNDATION.md)

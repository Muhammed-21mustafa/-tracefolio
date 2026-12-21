# Tracefolio desktop design prototype

Phase 04 design review. This private package is independent of the CLI. From this directory run `npm ci`, then `npm run build` and open `dist/index.html` locally. Type checking runs during build. No web server is needed.

## Review path

- Start with **binary search**. The sample list shows five results. Filter by Reference to see the sixth page. Open the first unfiltered result and navigate between the two sample pages.
- Try **C++**, **timeoutMs** and **timeoutms**. The demo uses a case-sensitive substring check on short fictional excerpts. Relevance is the curated sample order. These examples make no claims about production ranking, boundaries, completeness or verification.
- In Library add Web Development, wait for the simulated refresh and search for **JavaScript**.
- In Settings try Partial, Index error and Empty. Partial excludes Network Protocols. Refresh restores a ready sample index. Reload resets all state.
- Use Ctrl or Command + K, arrow keys, Enter, Escape and the question mark shortcut.

## Handoff

All folders represent sample subfolders of one library. No file picker, PDF parser, real thumbnails, SQLite connection, network requests or persisted preferences are used. Review the difference between partial coverage and the five-result display cap before desktop integration. Keep folder authorization, source verification and bounded search in the existing backend. Design the Electron bridge and background work separately. The page concept only illustrates navigation between available excerpts.

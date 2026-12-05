# Phase 02.1 · Safe file opening and reading

Complete on Windows x64 with Node 22.22.1. The standalone typecheck and lint passed. The build and all 10 tests passed through `npm test` with zero skips.

- [x] Reuse Phase 01 root validation and document ID construction. Revalidate the relative path, directory components and file before opening.
- [x] Open read-only and include `O_NOFOLLOW` when exposed by Node. The tested Windows build did not expose it.
- [x] Compare file type, link count, size, device, inode and modification and change timestamps around the read. Read and hash bytes from one handle and close it in `finally`.
- [x] Default to 32 MiB and support lower limits. Probe one extra byte to detect growth. Reject the read when the limit is exceeded or changes are detected.
- [x] Test duplicate filenames, Unicode and spaces, real symlinks and a Windows junction, outside paths, missing and nonregular files, excessive size, growth and a detectable same-size edit. The mutation tests inject changes at the first read and verify closure after rejection.

The reader returns PDF candidate bytes for a later parser. Tests verify byte transfer and digest integrity. macOS and Linux, including the `O_NOFOLLOW` path, remain unverified. The approved concurrent-replacement boundary still applies. Phase 02.2 awaits owner approval.

// Keep each field on one terminal line. Never mutate the stored display text.
export function terminalText(text: string): string {
  return text.replace(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu,
    char => char === "\n" || char === "\t" ? " " : "\uFFFD");
}

const errors = new Map([
  ["INDEX_MISSING", "No index found. Run tracefolio index <folder> first."],
  ["INDEX_UNPUBLISHED", "No published index. Run tracefolio index <folder> first."],
  ["INDEX_UNAVAILABLE", "Index unavailable. Retry after the writer finishes."],
  ["INDEX_CORRUPT", "Index is damaged. Preserve it and restore a valid backup."],
  ["INDEX_INCOMPATIBLE", "Incompatible index. Use a compatible Tracefolio version."],
  ["INDEX_ROOT_MISMATCH", "Index belongs to another folder. Check the PDF folder."],
  ["ENOENT", "Folder or file not found. Check the path and retry."],
  ["EACCES", "Permission denied. Check folder and index permissions."],
  ["EPERM", "Access denied. Check folder and index permissions."],
]);

export function reportError(error: unknown): number {
  const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "";
  const message = errors.get(code);
  if (message) console.error(message);
  else if (code.startsWith("INDEX_")) console.error("Index security checks failed. Check ownership and permissions.");
  else if (error instanceof Error && "errcode" in error && error.errcode === 26) console.error("Invalid SQLite index. Check the index file.");
  else console.error("Operation failed. Check the local folder and private index, then retry.");
  return 1;
}

import { createHash } from "node:crypto";
import { lstat, opendir, realpath } from "node:fs/promises";
import { extname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";

export interface PdfCandidate {
  documentId: string;
  document: string;
  relativePath: string;
}

export async function checkedRoot(input: string): Promise<string> {
  const windows = process.platform === "win32";
  if (!isAbsolute(input) || (windows && !/^[a-z]:[\\/]/i.test(input))) {
    throw new Error("An absolute local root is required");
  }
  const parts = input.split(windows ? /[\\/]/ : "/");
  if (parts.includes("..") || (windows && input.slice(2).includes(":"))) {
    throw new Error("Invalid root path");
  }
  const root = resolve(input);
  let current = parse(root).root;
  for (const part of root.slice(current.length).split(sep)) {
    current = join(current, part);
    const info = await lstat(current);
    if (info.isSymbolicLink() || !info.isDirectory()) {
      throw new Error("Root must consist of ordinary directories");
    }
  }
  const canonical = await realpath(root);
  if (relative(root, canonical) !== "") throw new Error("Redirected root");
  return canonical;
}

export function documentIdFor(root: string, relativePath: string): string {
  return createHash("sha256").update(JSON.stringify([root, relativePath])).digest("hex");
}

// Metadata discovery only. A later reader must independently revalidate access.
export async function discoverPdfs(allowedRoot: string): Promise<PdfCandidate[]> {
  const root = await checkedRoot(allowedRoot);
  const documents: PdfCandidate[] = [];
  let entries = 0;

  async function visit(directory: string, depth: number): Promise<void> {
    if (depth > 64) throw new Error("Directory depth limit exceeded");
    if (await realpath(directory) !== directory) throw new Error("Directory changed");
    for await (const entry of await opendir(directory)) {
      if (++entries > 100_000) throw new Error("Scan entry limit exceeded");
      const path = join(directory, entry.name);
      const info = await lstat(path);
      // Windows junctions also report as symbolic links. Do not resolve targets.
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory()) {
        await visit(path, depth + 1);
      } else if (info.isFile() && info.nlink === 1 && extname(entry.name).toLowerCase() === ".pdf") {
        if (await realpath(path) !== path) throw new Error("Document path changed");
        const relativePath = relative(root, path).split(sep).join("/");
        const documentId = documentIdFor(root, relativePath);
        documents.push({ documentId, document: entry.name, relativePath });
      }
    }
    if (await realpath(directory) !== directory) throw new Error("Directory changed");
  }

  await visit(root, 0);
  return documents;
}

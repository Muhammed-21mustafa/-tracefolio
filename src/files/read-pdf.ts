import { createHash } from "node:crypto";
import { type BigIntStats, constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import { checkedRoot, documentIdFor, type PdfCandidate } from "./discovery.js";

class SourceChangedError extends Error {}

export const MAX_PDF_BYTES = 32 * 1024 * 1024;

function sameSnapshot(left: BigIntStats, right: BigIntStats): boolean {
  return left.dev === right.dev && left.ino === right.ino && left.size === right.size
    && left.mtimeNs === right.mtimeNs && left.ctimeNs === right.ctimeNs
    && left.nlink === right.nlink && right.isFile();
}

async function checkPath(root: string, directories: string[], name: string) {
  let directory = root;
  for (const segment of directories) {
    directory = join(directory, segment);
    if (!(await lstat(directory)).isDirectory()) throw new Error("Invalid PDF directory");
  }
  const path = join(directory, name);
  const info = await lstat(path, { bigint: true });
  if (!info.isFile() || info.nlink !== 1n || await realpath(path) !== path) {
    throw new Error("Invalid PDF path");
  }
  return { path, info };
}

export async function readPdfCandidate(
  allowedRoot: string,
  candidate: PdfCandidate,
  maxBytes = MAX_PDF_BYTES,
): Promise<{ bytes: Uint8Array; contentDigest: string }> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_PDF_BYTES) {
    throw new RangeError("Invalid PDF size limit");
  }
  const { relativePath, documentId, document } = candidate;
  const segments = relativePath.split("/");
  const name = segments.pop();
  const windows = process.platform === "win32";
  if (!name || name !== document || extname(name).toLowerCase() !== ".pdf"
    || segments.length > 64 || [...segments, name].some(part =>
      !part || part === "." || part === ".." || part.includes("\0")
      || (windows && (/[\\:]/.test(part) || /[. ]$/.test(part)))
    )) {
    throw new Error("Invalid PDF candidate");
  }

  const root = await checkedRoot(allowedRoot);
  if (documentId !== documentIdFor(root, relativePath)) throw new Error("Invalid PDF candidate ID");
  const { path, info } = await checkPath(root, segments, name);
  if (info.size > BigInt(maxBytes)) throw new Error("PDF exceeds size limit");

  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const file = await open(path, flags);
  try {
    const opened = await file.stat({ bigint: true });
    if (!sameSnapshot(info, opened)) throw new SourceChangedError("PDF changed before reading");
    const size = Number(opened.size);
    const buffer = new Uint8Array(size + 1);
    let offset = 0;
    // Read one extra byte to detect growth without allocating beyond the original size plus one.
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset > maxBytes) throw new Error("PDF exceeds size limit");
    if (offset !== size || !sameSnapshot(opened, await file.stat({ bigint: true }))) {
      throw new SourceChangedError("PDF changed while reading");
    }
    if (await checkedRoot(allowedRoot) !== root) throw new Error("PDF root changed while reading");
    if (!sameSnapshot(opened, (await checkPath(root, segments, name)).info)) {
      throw new SourceChangedError("PDF path changed while reading");
    }
    const bytes = buffer.subarray(0, size);
    return { bytes, contentDigest: createHash("sha256").update(bytes).digest("hex") };
  } finally {
    await file.close();
  }
}

function errorCode(error: unknown) {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

export async function rootIdentity(root: string) {
  if (await checkedRoot(root) !== root) throw new Error("Index root changed");
  const { dev, ino } = await lstat(root, { bigint: true });
  return { dev, ino };
}

export async function verifyRoot(root: string, expected: Awaited<ReturnType<typeof rootIdentity>>) {
  const current = await rootIdentity(root);
  if (current.dev !== expected.dev || current.ino !== expected.ino) throw new Error("Index root changed");
}

// Only known file-local failures with an independently checked candidate
// can become document failures. Ambiguous errors propagate to the caller.
async function candidateFailure(
  root: string, candidate: PdfCandidate, error: Error, code: "ENOENT" | "EACCES" | "EPERM" | "source_changed",
) {
  const parts = candidate.relativePath.split("/");
  const name = parts.at(-1);
  if (!name || parts.length > 65 || name !== candidate.document || extname(name).toLowerCase() !== ".pdf"
    || candidate.documentId !== documentIdFor(root, candidate.relativePath)
    || parts.some(part => !part || part === "." || part === ".." || part.includes("\0")
      || (process.platform === "win32" && (/[\\:]/.test(part) || /[. ]$/.test(part))))) {
    throw error;
  }
  const target = join(root, ...parts);
  let path = root;
  for (const [i, part] of parts.entries()) {
    path = join(path, part);
    const info = await lstat(path).catch((cause: unknown) => {
      if (code === "ENOENT" && errorCode(cause) === "ENOENT") return null;
      throw cause;
    });
    if (!info) {
      if ("path" in error && (typeof error.path !== "string"
        || (relative(path, error.path) !== "" && relative(target, error.path) !== ""))) throw error;
      return "source_missing" as const;
    }
    const ordinary = i === parts.length - 1 ? info.isFile() && info.nlink === 1 : info.isDirectory();
    if (!ordinary || await realpath(path) !== path) throw error;
  }
  if (code === "ENOENT") throw error;
  if ("path" in error && (typeof error.path !== "string" || relative(target, error.path) !== "")) throw error;
  return code === "source_changed" ? code : "read_failed" as const;
}

export async function readSource(
  read: typeof readPdfCandidate, root: string, identity: Awaited<ReturnType<typeof rootIdentity>>,
  candidate: PdfCandidate,
) {
  try {
    return await read(root, candidate);
  } catch (error) {
    if (!(error instanceof Error) || error instanceof TypeError) throw error;

    let code: "ENOENT" | "EACCES" | "EPERM" | "source_changed";
    if (error instanceof SourceChangedError) {
      code = "source_changed";
    } else {
      const fsCode = errorCode(error);
      if (fsCode !== "ENOENT" && fsCode !== "EACCES" && fsCode !== "EPERM") throw error;
      code = fsCode;
    }
    await verifyRoot(root, identity);
    return { reason: await candidateFailure(root, candidate, error, code) };
  }
}

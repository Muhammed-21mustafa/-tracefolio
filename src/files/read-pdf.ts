import { createHash } from "node:crypto";
import { type BigIntStats, constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { extname, join } from "node:path";
import { checkedRoot, documentIdFor, type PdfCandidate } from "./discovery.js";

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
    if (!sameSnapshot(info, opened)) throw new Error("PDF changed before reading");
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
      throw new Error("PDF changed while reading");
    }
    if (await checkedRoot(allowedRoot) !== root
      || !sameSnapshot(opened, (await checkPath(root, segments, name)).info)) {
      throw new Error("PDF path changed while reading");
    }
    const bytes = buffer.subarray(0, size);
    return { bytes, contentDigest: createHash("sha256").update(bytes).digest("hex") };
  } finally {
    await file.close();
  }
}

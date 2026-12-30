import { discoverPdfs } from "../files/discovery.js";
import { readPdfCandidate, readSource, rootIdentity, verifyRoot } from "../files/read-pdf.js";
import { extractPdfText } from "../pdf/extract-text.js";
import type { IndexStorage, PreparedDocument } from "./storage.js";

interface RefreshOptions {
  preparationBytes: number;
  // Narrow I/O seams for deterministic fault and concurrency tests.
  discover?: typeof discoverPdfs;
  read?: typeof readPdfCandidate;
}

class PreparationBudgetExceeded extends Error {}

class PreparationBudget {
  used = 0;

  constructor(private readonly limit: number) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError("Invalid preparation budget");
  }

  charge(bytes: number) {
    if (bytes > this.limit - this.used) throw new PreparationBudgetExceeded();
    this.used += bytes;
  }

  metadata(...values: (string | null)[]) {
    // Charge string slots, record overhead and maximum UTF-16 storage.
    this.charge(128 + values.reduce((total, value) => total + (value?.length ?? 0) * 2, 0));
  }
}

export async function refreshIndex(index: IndexStorage, options: RefreshOptions) {
  const budget = new PreparationBudget(options.preparationBytes);
  const discover = options.discover ?? discoverPdfs;
  const read = options.read ?? readPdfCandidate;
  const root = index.root;
  const identity = await rootIdentity(root);
  const base = index.snapshot();
  const prepared: PreparedDocument[] = [];
  const removed: string[] = [];
  let unchanged = 0;

  try {
    // Discovery has its own entry limit and returns only after a complete scan.
    const candidates = await discover(root);
    const previous = new Map<string, (typeof base.documents)[number]>();
    for (const doc of base.documents) {
      budget.metadata(doc.documentId, doc.relativePath, doc.document, doc.digest, doc.reason, doc.status);
      previous.set(doc.documentId, doc);
    }
    for (const candidate of candidates) {
      budget.metadata(candidate.documentId, candidate.relativePath, candidate.document);
    }

    for (const candidate of candidates) {
      const old = previous.get(candidate.documentId);
      previous.delete(candidate.documentId);
      let source = await readSource(read, root, identity, candidate);
      // Discard the unstable read. Reopen and verify from scratch once, only during indexing.
      if ("reason" in source && source.reason === "source_changed") {
        source = await readSource(read, root, identity, candidate);
      }
      if ("reason" in source) {
        budget.metadata("failed", source.reason);
        prepared.push({ ...candidate, digest: null, status: "failed", reason: source.reason, pageCount: null, pages: [] });
        continue;
      }
      if (old?.status === "complete" && old.relativePath === candidate.relativePath
        && old.digest === source.contentDigest) {
        unchanged++;
        continue;
      }

      // The reader computes the digest over this exact byte array.
      const result = await extractPdfText(source.bytes);
      const reason = result.status === "failed" ? result.reason : null;
      budget.metadata(source.contentDigest, result.status, reason);
      for (const page of result.pages) {
        if (page.status === "failed") {
          budget.metadata(page.status, page.reason);
        } else {
          // Two UTF-16 bytes per unit, plus conservative span/serialization allowance.
          budget.metadata(page.status, page.displayText, page.searchText);
          budget.charge(page.searchSpans.length * 384);
        }
      }
      prepared.push({ ...candidate, digest: source.contentDigest, status: result.status, reason,
        pageCount: result.status === "failed" ? null : result.pageCount, pages: result.pages });
    }

    for (const id of previous.keys()) {
      budget.metadata(id);
      removed.push(id);
    }
  } catch (error) {
    if (error instanceof PreparationBudgetExceeded) {
      return { status: "incomplete", reason: "preparation_budget", published: false } as const;
    }
    throw error;
  }

  await verifyRoot(root, identity);
  const publication = index.publish(base.generation, prepared, removed);
  if (publication === null) return { status: "conflict", published: false } as const;
  const status = publication.coverage.partial || publication.coverage.failed ? "incomplete" : "ok";
  return { status, published: true, ...publication, unchanged, removed: removed.length,
    preparationBytes: budget.used } as const;
}

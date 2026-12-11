import { readPdfCandidate, readSource, rootIdentity, verifyRoot } from "../files/read-pdf.js";
import type { IndexStorage } from "../index/storage.js";
import { mapSearchRange, normalizeText } from "../pdf/normalize-text.js";
import { exactMatch, type TextRange } from "./exact-match.js";

const EXCERPT_UNITS = 600;
const BATCH_SIZE = 8;
const CANDIDATE_LIMIT = 128;
const SOURCE_LIMIT = 32;

export interface SearchRequest {
  query: string;
  name?: string;
  documentId?: string;
  limit?: number;
}

interface Hit {
  documentId: string;
  document: string;
  relativePath: string;
  digest: string;
  page: number;
  match: TextRange;
  context: TextRange;
  excerpt: string;
  rank: number;
}

function validate(input: SearchRequest) {
  const { query, name, documentId, limit = 5 } = input;
  if (Object.keys(input).some(key => !["query", "name", "documentId", "limit"].includes(key))
    || typeof query !== "string" || query.includes("\0") || query.length > 512) {
    throw new Error("Invalid search query");
  }
  const { searchText } = normalizeText(query);
  if (!/[\p{L}\p{N}]/u.test(searchText)) throw new Error("Query needs a searchable word or number");
  if (!exactMatch(searchText, searchText)) {
    throw new Error("Invalid search query. Start and end with a complete word or technical term.");
  }
  if (name !== undefined && (typeof name !== "string" || !name.trim()
    || name.length > 255 || /[\\/\0]/.test(name))) throw new Error("Invalid document name filter");
  if (documentId !== undefined && (typeof documentId !== "string" || !/^[a-f0-9]{64}$/.test(documentId))) {
    throw new Error("Invalid document ID");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw new Error("Invalid result limit");
  return { searchText, name: name ?? null, documentId: documentId ?? null, limit };
}

function excerptRange(text: string, match: TextRange): TextRange | undefined {
  if (match.end - match.start > EXCERPT_UNITS) return undefined;
  const before = Math.floor((EXCERPT_UNITS - (match.end - match.start)) / 2);
  let start = Math.max(0, match.start - before);
  let end = Math.min(text.length, start + EXCERPT_UNITS);
  // Adjust the context limits inward if either cuts a surrogate pair.
  const splits = (offset: number) => {
    const a = text.charCodeAt(offset - 1);
    const b = text.charCodeAt(offset);
    return a >= 0xd800 && a <= 0xdbff && b >= 0xdc00 && b <= 0xdfff;
  };
  if (splits(start)) start++;
  if (splits(end)) end--;
  return start <= match.start && end >= match.end ? { start, end } : undefined;
}

export async function searchIndex(
  index: IndexStorage,
  input: SearchRequest,
  read: typeof readPdfCandidate = readPdfCandidate,
) {
  const query = validate(input);
  const identity = await rootIdentity(index.root);
  const { generation, completedAt, coverage } = index.searchMetadata(input.documentId);
  if (completedAt === null) throw new Error("Index has not been published. Refresh it first.");

  const phrase = `"${query.searchText.replaceAll('"', '""')}"`;
  const hits: Hit[] = [];
  const verified = new Map<string, boolean>();
  const warnings = new Set<"partial_index" | "unverified_source" | "search_budget" | "excerpt_budget">();
  if (coverage.partial || coverage.failed) warnings.add("partial_index");

  // When the ranked candidates run out, check remaining pages using the same
  // literal matcher. SQLite and JavaScript can classify Unicode differently.
  const seen = new Set<number>();
  for (const candidatePhrase of [phrase, null]) {
    for (let offset = 0; hits.length < query.limit; offset += BATCH_SIZE) {
      const rows = index.candidateBatch(generation, candidatePhrase, query.name, query.documentId, BATCH_SIZE, offset);
      for (const row of rows) {
        if (seen.has(row.pageId)) continue;
        if (seen.size === CANDIDATE_LIMIT) {
          warnings.add("search_budget");
          break;
        }
        seen.add(row.pageId);
        const range = exactMatch(row.searchText, query.searchText);
        if (!range) continue;
        if (!verified.has(row.documentId)) {
          if (verified.size === SOURCE_LIMIT) {
            warnings.add("search_budget");
            break;
          }
          const source = await readSource(read, index.root, identity, row);
          verified.set(row.documentId, "contentDigest" in source && source.contentDigest === row.digest);
        }
        if (!verified.get(row.documentId)) {
          warnings.add("unverified_source");
          continue;
        }
        const normalized = normalizeText(row.displayText);
        if (normalized.searchText !== row.searchText || JSON.stringify(normalized.searchSpans) !== row.sourceSpans) {
          throw new Error("Invalid indexed source mapping");
        }
        const match = mapSearchRange(normalized, range.start, range.end);
        const context = excerptRange(row.displayText, match);
        if (!context) {
          warnings.add("excerpt_budget");
          continue;
        }
        hits.push({
          documentId: row.documentId, document: row.document, relativePath: row.relativePath,
          digest: row.digest, page: row.page, rank: hits.length + 1, match, context,
          excerpt: row.displayText.slice(context.start, context.end),
        });
        if (hits.length === query.limit) break;
      }
      if (rows.length < BATCH_SIZE || warnings.has("search_budget")) break;
    }
    if (hits.length >= query.limit || warnings.has("search_budget")) break;
  }
  // No SQLite transaction is held while source hashes are computed.
  await verifyRoot(index.root, identity);
  index.verifyGeneration(generation);
  const status = warnings.size ? "incomplete" : hits.length ? "ok" : "no_matches";
  return { status, generation, completedAt, coverage, warnings: [...warnings], hits } as const;
}

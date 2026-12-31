import { readPdfCandidate, readSource, rootIdentity, verifyRoot } from "../files/read-pdf.js";
import type { IndexReader } from "../index/storage.js";
import { mapSearchRange, normalizeText } from "../pdf/normalize-text.js";
import { exactMatch, type TextRange } from "./exact-match.js";
import { type Passage, surroundingPassages } from "./passages.js";

const EXCERPT_UNITS = 600;
// Per-pass SQLite row ceiling. Charge both passes for UTF-8 bytes scanned,
// but only unique literal pages for regex work (one PDF text allowance).
const SCAN_ROWS = 8192;
const SCAN_BYTES = 32 * 1024 * 1024;
const EXACT_UNITS = 4_000_000;
const EVIDENCE_LIMIT = 128;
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
  passages?: Passage[];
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

type Candidate = { pageId: number; score: number; path: Buffer; page: number; range: TextRange };
/** Core-owned, single-query continuation. Never populated from renderer data. */
export class SearchWindow {
  after = 0;
  generation = 0;
  pending: Candidate[] = [];
  exhausted = false;
  constructor(readonly folder: string, readonly flexible: boolean) {}
}

// Preserve UTF-16 lengths. Fold a single dash only between alphabetic words,
// never in version suffixes, numeric ranges or symbol-bearing identifiers.
export function flexibleText(text: string) {
  return text.replace(/(?<=\p{L})[-‐‑](?=\p{L})/gu, " ")
    .replace(/\p{Lu}/gu, letter => {
      const lower = letter === "İ" ? "i" : letter.toLowerCase();
      return lower.length === letter.length ? lower : letter;
    });
}

export async function searchIndex(
  index: IndexReader,
  input: SearchRequest,
  read: typeof readPdfCandidate = readPdfCandidate,
  window?: SearchWindow,
) {
  const query = validate(input);
  const needle = window?.flexible ? flexibleText(query.searchText) : query.searchText;
  const identity = await rootIdentity(index.root);
  const { generation, completedAt, coverage } = index.searchMetadata(input.documentId);
  if (completedAt === null) throw new Error("Index has not been published. Refresh it first.");

  if (window) {
    if (window.generation && window.generation !== generation) throw new Error("Index changed");
    window.generation = generation;
  }
  const phrase = `"${query.searchText.replaceAll('"', '""')}"`;
  const hits: Hit[] = [];
  const verified = new Map<string, boolean>();
  const warnings = new Set<"partial_index" | "unverified_source" | "search_budget" | "excerpt_budget">();
  if (coverage.partial || coverage.failed) warnings.add("partial_index");

  const ftsPages: number[] = [];
  const scoped = !!window || query.name !== null || query.documentId !== null;
  let scanBytes = 0;
  let exactUnits = 0;
  let evidencePages = 0;

  const compare = (a: Candidate, b: Candidate) =>
    a.score - b.score || a.path.compare(b.path) || a.page - b.page;

  // Rank only lightweight exact matches. Keep one extra to detect a real
  // evidence overflow. SQL BINARY tiebreaks compare UTF-8 bytes, not locale.
  for (const candidatePhrase of scoped ? [phrase] : [phrase, null]) {
    const ranked: Candidate[] = window?.pending ?? [];
    if (window) window.pending = [];
    if (!ranked.length && !window?.exhausted) {
    let scanned = 0;
    const stream = index.scanCandidates(generation, candidatePhrase, window?.flexible ? "" : query.searchText,
      query.name, query.documentId, SCAN_ROWS, candidatePhrase === null ? ftsPages : [], window);
    for (const candidate of stream) {
      scanBytes += candidate.bytes;
      if (++scanned > SCAN_ROWS || scanBytes > SCAN_BYTES) {
        warnings.add("search_budget");
        break;
      }
      if (!scoped && candidatePhrase !== null) ftsPages.push(candidate.pageId);
      if (candidate.text === null) {
        if (window) window.after = candidate.pageId;
        continue;
      }
      exactUnits += candidate.text.length;
      if (exactUnits > EXACT_UNITS) {
        warnings.add("search_budget");
        break;
      }
      if (window) window.after = candidate.pageId;
      const text = window?.flexible ? flexibleText(candidate.text) : candidate.text;
      if (!text.includes(needle)) continue;
      const range = exactMatch(text, needle);
      if (!range) continue;
      ranked.push({ pageId: candidate.pageId, score: candidate.score,
        path: Buffer.from(candidate.path), page: candidate.page, range });
      if (window && ranked.length === EVIDENCE_LIMIT) break;
      if (ranked.length >= 2 * EVIDENCE_LIMIT) {
        ranked.sort(compare);
        ranked.length = EVIDENCE_LIMIT + 1;
      }
    }

    if (window) window.exhausted = ranked.length < EVIDENCE_LIMIT && !warnings.has("search_budget");
    }
    ranked.sort(compare);
    for (const [position, { pageId, range }] of ranked.entries()) {
      if (evidencePages === EVIDENCE_LIMIT) {
        warnings.add("search_budget");
        break;
      }
      evidencePages++;
      const row = index.evidencePage(generation, pageId);
      if (!verified.has(row.documentId)) {
        if (verified.size === SOURCE_LIMIT) {
          if (window) window.pending = ranked.slice(position);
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
        ...(window && row.displayText.length > EXCERPT_UNITS
          ? { passages: surroundingPassages(row, row.displayText, match) } : {}),
      });
      if (hits.length === query.limit) {
        if (window) window.pending = ranked.slice(position + 1);
        break;
      }
    }
    if (hits.length >= query.limit || warnings.has("search_budget")) break;
  }
  // No SQLite transaction is held while source hashes are computed.
  await verifyRoot(index.root, identity);
  index.verifyGeneration(generation);
  if (window && !window.exhausted && hits.length < query.limit) warnings.add("search_budget");
  const status = warnings.size ? "incomplete" : hits.length ? "ok" : "no_matches";
  return { status, generation, completedAt, coverage, limitReached: hits.length === query.limit, warnings: [...warnings], hits } as const;
}

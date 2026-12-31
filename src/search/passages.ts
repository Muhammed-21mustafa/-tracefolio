export const PASSAGE_UNITS = 600;
const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });

type Source = { documentId: string; digest: string; page: number };
type Range = { start: number; end: number };
export type Passage = Source & Range & { text: string };

// Prefer paragraphs, sentences, then words. Retain whitespace and original UTF-16 offsets.
function boundary(text: string, start: number) {
  const limit = start + PASSAGE_UNITS;
  if (limit >= text.length) return text.length;
  const section = text.slice(start, limit);
  for (const pattern of [/\n\s*\n/gu, /(?:[.!?]\s+|[。！？]\s*)/gu, /\s+/gu]) {
    let last = 0;
    for (const part of section.matchAll(pattern)) last = part.index + part[0].length;
    if (last >= PASSAGE_UNITS / 2) return start + last;
  }
  const cluster = graphemes.segment(text.slice(start, limit + 2)).containing(PASSAGE_UNITS);
  if (cluster && cluster.index > 0) return start + cluster.index;
  // A pathological single cluster can exceed the budget. Never split a surrogate pair.
  return /[\uD800-\uDBFF]/.test(text.charAt(limit - 1)) ? limit - 1 : limit;
}

export function* pagePassages(source: Source, text: string, match?: Range): Generator<Passage> {
  for (let start = 0; start < text.length;) {
    let end = boundary(text, start);
    // A desktop excerpt can span a natural boundary. Keep the verified match intact.
    if (match && match.start < end && end < match.end) {
      end = match.end - start <= PASSAGE_UNITS ? match.end : match.start;
    }
    if (end <= start || end - start > PASSAGE_UNITS) throw new RangeError("Invalid passage boundary");
    yield { documentId: source.documentId, digest: source.digest, page: source.page,
      start, end, text: text.slice(start, end) };
    start = end;
  }
}

export function surroundingPassages(source: Source, text: string, match: Range) {
  const parts: Passage[] = [];
  let found = false;
  for (const part of pagePassages(source, text, match)) {
    if (found) {
      if (part.text.trim()) { parts.push(part); break; }
    } else if (part.start <= match.start && match.end <= part.end) {
      parts.push(part);
      found = true;
    } else if (part.text.trim()) {
      parts[0] = part;
    }
  }
  if (!found) throw new RangeError("Match outside page");
  return parts;
}

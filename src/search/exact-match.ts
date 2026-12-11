export interface TextRange {
  start: number;
  end: number;
}

// Recognize dotted versions and symbol-bearing names before ordinary identifiers.
// Once a ++ or # suffix begins, its contiguous symbols belong to the same name.
// A dot may introduce a version; internal numeric components are consumed together.
const token = /(?<![\p{L}\p{M}\p{N}_$])v?[0-9]+(?:\.[0-9]+)+(?:[-+][\p{L}\p{N}]+(?:[.-][\p{L}\p{N}]+)*)*(?![\p{L}\p{M}\p{N}_$]|\.[0-9])|(?<![\p{L}\p{M}\p{N}_$])\.[\p{L}][\p{L}\p{M}\p{N}_$]*|[\p{L}\p{M}\p{N}_$]+(?:(?:\+\+|#)[+#]*[\p{L}\p{M}\p{N}_$]*)?/gu;

export function exactMatch(text: string, query: string): TextRange | undefined {
  const ends = new Set<number>();
  const starts: number[] = [];
  for (const part of text.matchAll(token)) {
    const end = part.index + part[0].length;
    ends.add(end);
    if (text.startsWith(query, part.index)) starts.push(part.index);
  }
  for (const start of starts) {
    const end = start + query.length;
    if (ends.has(end)) return { start, end };
  }
  return undefined;
}

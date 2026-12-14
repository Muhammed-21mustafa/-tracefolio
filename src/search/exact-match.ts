export interface TextRange {
  start: number;
  end: number;
}

// A suffix begins with a sign. Further components can also use dots.
const version = /(?<![\p{L}\p{M}\p{N}_$])v?[0-9]+(?:\.[0-9]+)+(?:[-+][\p{L}\p{N}]+(?:[.+-][\p{L}\p{N}]+)*)?(?![\p{L}\p{M}\p{N}_$]|\.[0-9])/u;
// Leave the dot as punctuation when a complete version follows it.
const dottedName = String.raw`(?<![\p{L}\p{M}\p{N}_$])\.(?!${version.source})\p{L}[\p{L}\p{M}\p{N}_$]*`;
const identifier = /[\p{L}\p{M}\p{N}_$]+(?:(?:\+\+|#)[+#]*[\p{L}\p{M}\p{N}_$]*)?/u;
const token = new RegExp([version.source, dottedName, identifier.source].join("|"), "gu");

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

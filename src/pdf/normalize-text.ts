interface TextSpan {
  searchStart: number;
  searchEnd: number;
  displayStart: number;
  displayEnd: number;
  unchanged: boolean;
}

export interface NormalizedText {
  searchText: string;
  searchSpans: readonly TextSpan[];
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function normalizeText(displayText: string): NormalizedText {
  const searchSpans: TextSpan[] = [];
  let searchText = "";

  function append(original: string, normalized: string, displayStart: number) {
    const searchStart = searchText.length;
    searchText += normalized;
    const searchEnd = searchText.length;
    const displayEnd = displayStart + original.length;
    const unchanged = original === normalized;
    const previous = searchSpans.at(-1);
    if (unchanged && previous?.unchanged && previous.displayEnd === displayStart) {
      previous.searchEnd = searchEnd;
      previous.displayEnd = displayEnd;
    } else {
      searchSpans.push({ searchStart, searchEnd, displayStart, displayEnd, unchanged });
    }
  }

  for (const match of displayText.matchAll(/\p{White_Space}+|\P{White_Space}+/gu)) {
    const original = match[0];
    const start = match.index;
    if (/^\p{White_Space}/u.test(original)) {
      if (searchText && start + original.length < displayText.length) append(original, " ", start);
      continue;
    }
    if (original === original.normalize("NFC")) {
      append(original, original, start);
      continue;
    }
    for (const { segment, index } of graphemes.segment(original)) {
      append(segment, segment.normalize("NFC"), start + index);
    }
  }
  return { searchText, searchSpans };
}

function splitsSurrogate(text: string, offset: number): boolean {
  const left = text.charCodeAt(offset - 1);
  const right = text.charCodeAt(offset);
  return left >= 0xd800 && left <= 0xdbff && right >= 0xdc00 && right <= 0xdfff;
}

/** Project a nonempty half-open UTF-16 search range onto display text. */
export function mapSearchRange(
  { searchText, searchSpans }: NormalizedText,
  start: number,
  end: number,
): { start: number; end: number } {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0
    || end <= start || end > searchText.length
    || splitsSurrogate(searchText, start) || splitsSurrogate(searchText, end)) {
    throw new RangeError("Invalid search text range");
  }
  const first = searchSpans.find(span => start < span.searchEnd);
  const last = searchSpans.find(span => end <= span.searchEnd);
  if (!first || !last) throw new RangeError("Missing source span");
  return {
    start: first.displayStart + (first.unchanged ? start - first.searchStart : 0),
    end: last.unchanged ? last.displayStart + end - last.searchStart : last.displayEnd,
  };
}

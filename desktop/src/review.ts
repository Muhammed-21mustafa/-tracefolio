import {
	MAX_PDF_BYTES,
	readPdfCandidate,
	readSource,
	type rootIdentity,
} from "../../src/files/read-pdf";
import { normalizeText, mapSearchRange } from "../../src/pdf/normalize-text";
import type { openRootIndexReadOnly } from "../../src/index/storage";
import { failure, type Response, type ReviewRequest } from "./protocol";

type Reader = Awaited<ReturnType<typeof openRootIndexReadOnly>>;
type Row = ReturnType<Reader["evidencePage"]>;
type Passage = {
	relativePath: string;
	digest: string;
	page: number;
	start: number;
	end: number;
	excerpt: string;
};
type Change = { before: Passage; after: Passage; references: Passage[] };
export type Report = {
	changes: Change[];
	checked: number;
	other: number;
	warnings: string[];
};
type Sections = Map<string, Passage>;

// Conservative alignment: match unique starts or ends, never rank ambiguous alternatives.
function anchors(text: string) {
	const words = text.split(" ");
	if (words.length < 3) return [];
	return [
		"^" + words.slice(0, 2).join(" "),
		"$" + words.slice(-2).join(" "),
	].filter((k) => k.length >= 8);
}
function uniqueKeys(lines: Sections, other: Sections) {
	const keys = new Map<string, string | null>();
	for (const line of lines.keys())
		if (!other.has(line))
			for (const key of anchors(line))
				keys.set(key, keys.has(key) ? null : line);
	return keys;
}
function align(a: Sections, b: Sections, warn: Set<string>) {
	const left = uniqueKeys(a, b),
		right = uniqueKeys(b, a);
	const pairs = new Map<string, Set<string>>(),
		reverse = new Map<string, Set<string>>();
	for (const [key, x] of left) {
		const y = right.get(key);
		if (!x || !y || a.has(y) || b.has(x)) continue;
		if (!pairs.has(x)) pairs.set(x, new Set());
		if (!reverse.has(y)) reverse.set(y, new Set());
		pairs.get(x)?.add(y);
		reverse.get(y)?.add(x);
	}
	const changes = new Map<string, Change>();
	for (const [x, ys] of pairs) {
		const [y] = ys;
		if (!y || ys.size !== 1 || reverse.get(y)?.size !== 1) continue;
		const before = a.get(x),
			after = b.get(y);
		if (!before || !after) continue;
		if (changes.size === 50) {
			warn.add("Only the first 50 candidate changes were checked.");
			break;
		}
		changes.set(x, { before, after, references: [] });
	}
	return changes;
}

export async function review(
	db: Reader,
	req: ReviewRequest,
	identity: Awaited<ReturnType<typeof rootIdentity>>,
): Promise<Response> {
	const meta = db.searchMetadata();
	if (meta.generation !== req.generation)
		return failure(
			"Index changed. Reopen Library and select the versions again.",
		);
	const warnings = new Set<string>();
	const total =
		meta.coverage.complete + meta.coverage.partial + meta.coverage.failed;
	if (meta.coverage.failed || meta.coverage.partial)
		warnings.add("The index includes failed or partially indexed documents.");
	let pagesLeft = 8192,
		units = 8_000_000,
		bytes = 256 * 1024 * 1024;
	let stopped = false;
	async function collect(id: string, targets?: Map<string, Change>) {
		const lines: Sections = new Map();
		const pages = db.reviewPages(id);
		const seen = new Set<string>();
		let checked = false;
		for (const { pageId, text } of pages) {
			if (--pagesLeft < 0 || (!checked && bytes < MAX_PDF_BYTES)) {
				stopped = true;
				return;
			}
			if (!text) {
				warnings.add("Pages without usable text were skipped.");
				continue;
			}
			const row: Row = db.evidencePage(req.generation, pageId);
			if (row.documentId !== id) throw Error("Document mismatch");
			if (!checked) {
				const source = await readSource(
					readPdfCandidate,
					db.root,
					identity,
					row,
				);
				if (!("contentDigest" in source)) return;
				bytes -= source.bytes.byteLength;
				if (source.contentDigest !== row.digest) return;
				checked = true;
			}
			units -= row.displayText.length;
			if (units < 0) {
				stopped = true;
				return;
			}
			const norm = normalizeText(row.displayText);
			if (
				norm.searchText !== row.searchText ||
				JSON.stringify(norm.searchSpans) !== row.sourceSpans
			)
				throw Error("Invalid mapping");
			// Segment normalized text so reflow across PDF lines does not lose a sentence.
			for (const part of row.searchText.matchAll(
				/.+?(?:[.!?。！？](?=\s|$)|$)/gu,
			)) {
				const key = part[0].trim();
				if (key.length > 600) {
					warnings.add("Passages over 600 characters were skipped.");
					continue;
				}
				if (!key || key.length < 8 || seen.has(key)) continue;
				if (targets && !targets.has(key)) continue;
				const pos = part.index + part[0].indexOf(key);
				const { start, end } = mapSearchRange(norm, pos, pos + key.length);
				if (end - start > 600) {
					warnings.add("Long source ranges were skipped.");
					continue;
				}
				const evidence = {
					relativePath: row.relativePath,
					page: row.page,
					digest: row.digest,
					start,
					end,
					excerpt: row.displayText.slice(start, end),
				};
				if (targets) {
					const hit = targets.get(key);
					if (hit && hit.references.length < 20) hit.references.push(evidence);
					else
						warnings.add(
							"Only the first 20 matching documents per change are shown.",
						);
				} else {
					if (lines.size >= 5000) {
						stopped = true;
						return;
					}
					lines.set(key, evidence);
				}
				seen.add(key);
			}
		}
		return checked ? lines : undefined;
	}
	const a = await collect(req.previous);
	const b = a && !stopped ? await collect(req.updated) : undefined;
	if (!a || !b)
		return failure(
			stopped
				? "Comparison limit reached. Choose smaller versions."
				: "A selected version is missing, changed or has no usable text. Refresh the index.",
		);
	const pairs = align(a, b, warnings);
	let checked = 0,
		attempted = 0;
	if (pairs.size) {
		outer: for (let offset = 0; offset < total; offset += 50) {
			const rows = db.listDocuments(offset);
			if (!rows.length) break;
			for (const row of rows) {
				if (
					[req.previous, req.updated].includes(row.documentId) ||
					row.status === "failed"
				)
					continue;
				if (stopped || attempted++ >= 256) {
					stopped = true;
					break outer;
				}
				if (await collect(row.documentId, pairs)) checked++;
				else if (!stopped)
					warnings.add(
						"Some sources changed, could not be verified or had no text. Refresh the index.",
					);
			}
		}
	}
	if (stopped)
		warnings.add(
			"Review budget reached. Some documents were not fully checked.",
		);
	return {
		kind: "review",
		report: {
			changes: [...pairs.values()].sort(
				(x, y) => y.references.length - x.references.length,
			),
			checked,
			other: total - 2,
			warnings: [...warnings],
		},
	};
}

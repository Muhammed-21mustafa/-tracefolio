import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { readPdfCandidate, readSource, type rootIdentity, verifyRoot } from "../../src/files/read-pdf";
import type { openRootIndexReadOnly } from "../../src/index/storage";
import { pagePassages } from "../../src/search/passages";
import { failure, type Find, type Hit, type Response, type Results } from "./protocol";

const model = "e5-small-761b726";
const hashes = {
	"config.json": "cb99455288675345e1a4f411438d5d0adbba5fbd3a67ea4fb03c015433b996c1",
	"tokenizer_config.json": "a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b",
	"tokenizer.json": "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
	"onnx/model_quantized.onnx": "f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193",
};

async function loadEncoder() {
	const dir = join(process.platform === "win32" ? process.env.LOCALAPPDATA || homedir() : homedir(), "TracefolioModels");
	for (const [file, expected] of Object.entries(hashes)) {
		const hash = createHash("sha256");
		for await (const chunk of createReadStream(join(dir, model, file))) hash.update(chunk);
		if (hash.digest("hex") !== expected) throw Error("Invalid model");
	}
	const { env, pipeline } = await import("@huggingface/transformers");
	env.allowRemoteModels = false;
	env.useFSCache = false;
	env.localModelPath = dir + "/";
	const encoder = await pipeline("feature-extraction", model, {
		dtype: "q8", local_files_only: true, session_options: { intraOpNumThreads: 2 },
	});
	return async (input: string[]) => {
		const output = await encoder(input, { pooling: "mean", normalize: true });
		const vectors = output.tolist() as number[][];
		if (vectors.length !== input.length || vectors.some(v => v.length !== 384 || !v.every(Number.isFinite)))
			throw Error("Invalid model output");
		return vectors;
	};
}

let encode: Awaited<ReturnType<typeof loadEncoder>> | undefined;
const cache = new Map<string, number[]>();
export function clearSemanticCache() { cache.clear(); }

type Reader = Awaited<ReturnType<typeof openRootIndexReadOnly>>;
export async function related(db: Reader, identity: Awaited<ReturnType<typeof rootIdentity>>, options: Find): Promise<Response> {
	const { generation, coverage, completedAt } = db.searchMetadata();
	if (!completedAt) return failure("Index this folder before searching.");
	const warnings = new Set<Results["warnings"][number]>();
	if (coverage.partial || coverage.failed) warnings.add("partial_index");
	const candidates: Hit[] = [];
	let documents = 0, pages = 0;
	outer: for (let offset = 0; ; ) {
		const rows = db.listDocuments(offset);
		if (!rows.length) break;
		offset += rows.length;
		for (const item of rows) {
			if (item.status === "failed") continue;
			const doc = db.viewerDocument(item.documentId);
			if (!doc.document.includes(options.name) ||
				(options.folder && !("/" + doc.relativePath).includes("/" + options.folder + "/"))) continue;
			if (++documents > 32) { warnings.add("search_budget"); break outer; }
			for (const ref of db.reviewPages(doc.documentId)) {
				if (!ref.text) continue;
				if (++pages > 512) { warnings.add("search_budget"); break outer; }
				const row = db.evidencePage(generation, ref.pageId);
				if (row.documentId !== doc.documentId || row.digest !== doc.digest) throw Error("Stale page");
				for (const part of pagePassages(row, row.displayText)) {
					if (!part.text.trim()) continue;
					if (candidates.length === 256) { warnings.add("search_budget"); break outer; }
					const range = { start: part.start, end: part.end };
					candidates.push({ documentId: row.documentId, digest: row.digest, page: row.page,
						relativePath: row.relativePath, document: row.document, rank: 0, semantic: true,
						match: range, context: range, excerpt: part.text });
				}
			}
		}
	}
	const ranked: { hit: Hit; score: number }[] = [];
	try {
		encode ??= await loadEncoder();
		const [query] = await encode(["query: " + options.query.trim()]);
		if (!query) throw Error("Missing query");
		for (let i = 0; i < candidates.length; i += 8) {
			const batch = candidates.slice(i, i + 8);
			const keys = batch.map(h => createHash("sha256").update(h.excerpt).digest("hex"));
			const vectors = keys.map(k => cache.get(k));
			const missing = batch.filter((_, j) => !vectors[j]);
			const fresh = missing.length ? await encode(missing.map(h => "passage: " + h.excerpt)) : [];
			for (const [j, hit] of batch.entries()) {
				const v = vectors[j] ?? fresh.shift();
				if (!v) throw Error("Missing vector");
				if (cache.size >= 1024) cache.delete(cache.keys().next().value!);
				cache.set(keys[j]!, v);
				ranked.push({ hit, score: v.reduce((s, x, k) => s + x * query[k]!, 0) });
			}
		}
	} catch {
		return failure("Local E5 model unavailable. Check the model files or switch to Flexible search.");
	}

	const verified = new Map<string, boolean>();
	const hits: Hit[] = [];
	for (const { hit } of ranked.sort((a,b) => b.score - a.score)) {
		if (hits.some(h => h.documentId === hit.documentId && h.page === hit.page)) continue;
		if (!verified.has(hit.documentId)) {
			const source = await readSource(readPdfCandidate, db.root, identity, db.viewerDocument(hit.documentId));
			verified.set(hit.documentId, "contentDigest" in source && source.contentDigest === hit.digest);
		}
		if (!verified.get(hit.documentId)) { warnings.add("unverified_source"); continue; }
		hits.push({ ...hit, rank: hits.length + 1 });
		if (hits.length === 5) break;
	}
	await verifyRoot(db.root, identity);
	db.verifyGeneration(generation);
	return { kind: "results", results: { generation, completedAt, coverage, hits,
		warnings: [...warnings], limitReached: hits.length === 5,
		status: warnings.size ? "incomplete" : hits.length ? "ok" : "no_matches" } };
}

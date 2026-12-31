import { related, clearSemanticCache } from "./semantic";
import { review } from "./review";
import { basename } from "node:path";
import { checkedRoot } from "../../src/files/discovery";
import { rootIdentity, verifyRoot } from "../../src/files/read-pdf";
import { openRootIndex, openRootIndexReadOnly } from "../../src/index/storage";
import { refreshIndex } from "../../src/index/refresh";
import { renderPage } from "./render";
import type { Find } from "./protocol";
let continuation: { options: Find; cursor: SearchWindow } | undefined;
import { SearchWindow, searchIndex } from "../../src/search/search";
import {
	validRequest,
	failure,
	type Request,
	type Response,
	type Library,
} from "./protocol";

const preparationBytes = 64 * 1024 * 1024; // Same policy as src/cli/index-command.ts
let selected:
	| { root: string; identity: Awaited<ReturnType<typeof rootIdentity>> }
	| undefined;
const code = (e: unknown) =>
	e instanceof Error && "code" in e ? String(e.code) : "";
function error(e: unknown) {
	switch (code(e)) {
		case "INDEX_UNAVAILABLE":
			return failure(
				"Index unavailable. Wait for the writer to finish and try again.",
			);
		case "INDEX_CORRUPT":
		case "INDEX_INCOMPATIBLE":
			return failure(
				"Damaged or incompatible index. No automatic repair performed.",
			);
		case "EACCES":
		case "EPERM":
			return failure("Access denied. Check folder permissions.");
		case "INDEX_MISSING":
		case "INDEX_UNPUBLISHED":
			return failure("No published index. Index this folder first.");
		default:
			return failure(
				code(e).startsWith("INDEX_")
					? "Index security or identity check failed."
					: "Operation failed. Check the folder, index and search phrase, then retry.",
			);
	}
}
async function run(req: Request): Promise<Response> {
	if (req.op === "select") {
		clearSemanticCache();
		selected = undefined;
		continuation = undefined;
		const root = await checkedRoot(req.path);
		const identity = await rootIdentity(root);
		const folder = basename(root) || root;
		let library: Library;
		try {
			const db = await openRootIndexReadOnly(root);
			try {
				library = { folder, ...db.searchMetadata() };
			} finally {
				db.close();
			}
		} catch (e) {
			if (!["INDEX_MISSING", "INDEX_UNPUBLISHED"].includes(code(e))) throw e;
			library = {
				folder,
				generation: 0,
				completedAt: null,
				coverage: { complete: 0, partial: 0, failed: 0 },
			};
		}
		await verifyRoot(root, identity);
		selected = { root, identity };
		return { kind: "library", library };
	}
	if (!selected) return failure("Choose a folder first.");
	const { root, identity } = selected;
	await verifyRoot(root, identity);
	if (req.op === "refresh") {
		clearSemanticCache();
		continuation = undefined;
		const db = await openRootIndex(root);
		try {
			const r = await refreshIndex(db, { preparationBytes });
			if (!r.published)
				return failure(
					r.status === "conflict"
						? "Another refresh published first. Reselect the folder."
						: "64 MiB preparation limit exceeded. No changes published.",
				);
			return {
				kind: "library",
				library: {
					folder: basename(root) || root,
					generation: r.generation,
					coverage: r.coverage,
					completedAt: r.completedAt,
					unchanged: r.unchanged,
				},
			};
		} finally {
			db.close();
		}
	}
	const db = await openRootIndexReadOnly(root);
	try {
		if (req.op === "page") {
			db.verifyGeneration(req.value.generation);
			const response = await renderPage(db, identity, req.value);
			await verifyRoot(root, identity);
			db.verifyGeneration(req.value.generation);
			return response;
		}
		if (req.op === "find" && req.value.semantic) {
			continuation = undefined;
			return await related(db, identity, req.value);
		}
		if (req.op === "find" || req.op === "next") {
			const session = req.op === "find" ? { options: req.value, cursor: new SearchWindow(req.value.folder, req.value.flexible) } : continuation;
			continuation = undefined;
			if (!session) return failure("Search again to load results.");
			const { options, cursor } = session;
			const results = await searchIndex(db, { query: options.query, ...(options.name ? { name: options.name } : {}) }, undefined, cursor);
			await verifyRoot(root, identity);
			const more = !!cursor.pending.length || !cursor.exhausted;
			if (more) continuation = session;
			return { kind: "results", results, more };
		}
		if (req.op === "list") {
			const metadata = db.searchMetadata();
			const rows = db.listDocuments(req.offset, req.issuesOnly);
			db.verifyGeneration(metadata.generation);
			await verifyRoot(root, identity);
			return {
				kind: "library",
				library: {
					folder: basename(root) || root,
					...metadata,
					rows,
					offset: req.offset,
					issuesOnly: !!req.issuesOnly,
				},
			};
		}
		if (req.op === "review") {
			const response = await review(db, req, identity);
			await verifyRoot(root, identity);
			db.verifyGeneration(req.generation);
			return response;
		}
		const results = await searchIndex(db, { query: req.query });
		await verifyRoot(root, identity);
		return { kind: "results", results };
	} finally {
		db.close();
	}
}
let working = false;
process.on("disconnect", () => {
	if (!working) process.exit(0);
});
process.on("message", async (req) => {
	if (working || !validRequest(req)) {
		process.send?.(failure("Invalid or busy request."));
		return;
	}
	working = true;
	try {
		const response = await run(req).catch(error);
		if (process.connected) process.send?.(response);
	} finally {
		working = false;
		if (!process.connected) process.exit(0);
	}
});

import type { searchIndex } from "../../src/search/search";
type SearchResults = Awaited<ReturnType<typeof searchIndex>>;
export type Hit = SearchResults["hits"][number] & { semantic?: true };
export type Results = Omit<SearchResults, "hits"> & { hits: Hit[] };
import type { openRootIndexReadOnly } from "../../src/index/storage";
export type Library = {
	rows?: ReturnType<
		Awaited<ReturnType<typeof openRootIndexReadOnly>>["listDocuments"]
	>;
	offset?: number;
	issuesOnly?: boolean;
	folder: string;
	generation: number;
	completedAt: string | null;
	coverage: Results["coverage"];
	unchanged?: number;
};
export type ReviewRequest = {
	op: "review";
	previous: string;
	updated: string;
	generation: number;
};
export type Find = { query: string; name: string; folder: string; flexible: boolean; semantic?: true };
export type Page = { id: string; generation: number; page: number; start: number; end: number };
export type Request =
	| { op: "page"; value: Page }
	| { op: "find"; value: Find }
	| { op: "next" }
	| ReviewRequest
	| { op: "select"; path: string }
	| { op: "refresh" }
	| { op: "list"; offset: number; issuesOnly?: boolean }
	| { op: "search"; query: string };
export type Response =
	| { kind: "review"; report: import("./review").Report }
	| { kind: "library"; library: Library; temporary?: boolean }
	| { kind: "page"; png: string; count: number; marked: boolean; focus: number }
	| { kind: "results"; results: Results; more?: boolean }
	| { kind: "error"; message: string }
	| { kind: "cancel" };
export const failure = (message: string): Response => ({
	kind: "error",
	message,
});
export const unavailable = "Core disconnected. Choose the folder again.";
export interface Bridge {
	restore: () => Promise<Response>;
	forget: () => Promise<Response>;
	find: (value: Find) => Promise<Response>;
	next: () => Promise<Response>;
	page: (value: Page) => Promise<Response>;
	review: (
		previous: string,
		updated: string,
		generation: number,
	) => Promise<Response>;
	choose: () => Promise<Response>;
	refresh: () => Promise<Response>;
	list: (offset: number, issuesOnly?: boolean) => Promise<Response>;
	search: (query: string) => Promise<Response>;
	onDisconnect: (callback: () => void) => () => void;
}
export const address = "tracefolio://desktop/index.html";
export function validSender(owned: boolean, top: boolean, url: string) {
	return owned && top && url === address;
}
export function validArgs(op: string, args: unknown[]): boolean {
	if (["next", "restore", "forget"].includes(op)) return args.length === 0;
	if (op === "page" || op === "find") {
		const v = args[0] as Record<string, unknown>;
		if (args.length !== 1 || !v || typeof v !== "object") return false;
		if (op === "find") return ("semantic" in v ? v.semantic === true && Object.keys(v).length === 5 : Object.keys(v).length === 4) && typeof v.flexible === "boolean" && validArgs("search", [v.query]) && [v.name, v.folder].every(s => typeof s === "string" && s.length <= 512 && !s.includes("\0"));
		const { id, generation, page, start, end } = v;
		return Object.keys(v).length === 5 && typeof id === "string" && /^[a-f0-9]{64}$/.test(id) && [generation, page, start, end].every(Number.isSafeInteger) && Number(generation) > 0 && Number(page) > 0 && Number(page) <= 500 && Number(start) >= 0 && Number(end) >= Number(start) && Number(end) <= 250000 && Number(end) - Number(start) <= 600;
	}
	if (op === "review") {
		const [a, b, g] = args;
		return (
			args.length === 3 &&
			a !== b &&
			[a, b].every(
				(id) => typeof id === "string" && /^[a-f0-9]{64}$/.test(id),
			) &&
			typeof g === "number" &&
			Number.isSafeInteger(g) &&
			g > 0
		);
	}
	if (op === "list")
		return (
			(args.length === 1 || (args.length === 2 && typeof args[1] === "boolean")) &&
			typeof args[0] === "number" &&
			Number.isSafeInteger(args[0]) &&
			args[0] >= 0 &&
			args[0] <= 2147483647
		);
	if (op === "choose" || op === "refresh") return args.length === 0;
	return (
		op === "search" &&
		args.length === 1 &&
		typeof args[0] === "string" &&
		args[0].length <= 512 &&
		!!args[0].trim() &&
		!args[0].includes("\0")
	);
}
export function validRequest(m: unknown): m is Request {
	if (!m || typeof m !== "object" || !("op" in m)) return false;
	const n = Object.keys(m).length;
	if (m.op === "next") return n === 1;
	if (m.op === "find" || m.op === "page") return n === 2 && "value" in m && validArgs(m.op, [m.value]);
	if (m.op === "review")
		return (
			n === 4 &&
			"previous" in m &&
			"updated" in m &&
			"generation" in m &&
			validArgs("review", [m.previous, m.updated, m.generation])
		);
	if (m.op === "list")
		return "offset" in m && ("issuesOnly" in m
			? n === 3 && validArgs("list", [m.offset, m.issuesOnly])
			: n === 2 && validArgs("list", [m.offset]));
	if (m.op === "select")
		return (
			n === 2 &&
			"path" in m &&
			typeof m.path === "string" &&
			m.path.length > 0 &&
			m.path.length <= 32767 &&
			!m.path.includes("\0")
		);
	return m.op === "search"
		? n === 2 && "query" in m && validArgs("search", [m.query])
		: n === 1 && m.op === "refresh";
}

import type { searchIndex } from "../../src/search/search";
export type Results = Awaited<ReturnType<typeof searchIndex>>;
export type Hit = Results["hits"][number];
export type Library = {
	folder: string;
	generation: number;
	completedAt: string | null;
	coverage: Results["coverage"];
	unchanged?: number;
};
export type Request =
	| { op: "select"; path: string }
	| { op: "refresh" }
	| { op: "search"; query: string };
export type Response =
	| { kind: "library"; library: Library }
	| { kind: "results"; results: Results }
	| { kind: "error"; message: string }
	| { kind: "cancel" };
export const failure = (message: string): Response => ({
	kind: "error",
	message,
});
export const unavailable = "Core disconnected. Choose the folder again.";
export interface Bridge {
	choose: () => Promise<Response>;
	refresh: () => Promise<Response>;
	search: (query: string) => Promise<Response>;
	onDisconnect: (callback: () => void) => () => void;
}
export const address = "tracefolio://desktop/index.html";
export function validSender(owned: boolean, top: boolean, url: string) {
	return owned && top && url === address;
}
export function validArgs(op: string, args: unknown[]) {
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

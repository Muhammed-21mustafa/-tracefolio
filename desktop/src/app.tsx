import { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
	Search,
	Folder,
	FolderOpen,
	ArrowRight,
	RefreshCw,
	FileText,
	CheckCircle2,
	FileSearch,
	Moon,
	Sun,
	ShieldCheck,
	Keyboard,
	AlertCircle,
} from "lucide-react";
import type { Bridge, Library, Response, Results, Hit } from "./protocol";
import { Pdf } from "./Pdf";
import "@fontsource-variable/inter/index.css";
import "./style.css";

declare global {
	interface Window {
		tracefolio: Bridge;
	}
}
const warnings = {
	partial_index: "Some documents or pages were not indexed.",
	unverified_source:
		"Changed or unreadable sources were excluded. Refresh the index.",
	search_budget: "Search budget reached. More matches may exist.",
	excerpt_budget: "Some matches exceed the excerpt limit.",
};
const name = (s: string) => s.replace(/[\p{Cc}\p{Bidi_Control}]/gu, "�");
function Quote({ hit: h }: { hit: Hit }) {
	const a = h.match.start - h.context.start,
		b = h.match.end - h.context.start;
	return (
		<bdi>
			{h.excerpt.slice(0, a)}
			<mark>{h.excerpt.slice(a, b)}</mark>
			{h.excerpt.slice(b)}
		</bdi>
	);
}
function Evidence({ hit: h }: { hit: Hit }) {
	const [details, set] = useState(false);
	const rows = [
		["Document", name(h.relativePath)],
		["Physical PDF page", h.page],
		["Match · UTF-16", "[" + h.match.start + ", " + h.match.end + ")"],
		["Excerpt · UTF-16", "[" + h.context.start + ", " + h.context.end + ")"],
		["Source SHA-256", h.digest],
	];
	return (
		<section className="reader">
			<div className="bar">
				<Pdf />
				<strong>{name(h.document)}</strong>
				<small className="push">Page {h.page}</small>
			</div>
			<div className="tools">
				<button
					type="button"
					aria-pressed={!details}
					onClick={() => set(false)}
				>
					Source
				</button>
				<button type="button" aria-pressed={details} onClick={() => set(true)}>
					Details
				</button>
			</div>
			<div className="canvas scroll" key={h.rank + String(details)}>
				{details ? (
					<div className="details">
						<h2>Source details</h2>
						{rows.map(([k, v]) => (
							<div key={k} className="datum">
								<small>{k}</small>
								<div>{v}</div>
							</div>
						))}
					</div>
				) : (
					<section className="paper">
						<div className="running">
							Source excerpt<strong>Page {h.page}</strong>
						</div>
						<h2>{name(h.document)}</h2>
						<div className="path">{name(h.relativePath)}</div>
						<blockquote>
							<Quote hit={h} />
						</blockquote>
					</section>
				)}
			</div>
			<div className="footnote">
				<ShieldCheck />
				SHA-256 verified at search time
			</div>
		</section>
	);
}
function App() {
	const [lib, library] = useState<Library>(),
		[result, results] = useState<Results>(),
		[selected, pick] = useState(0);
	const [q, type] = useState(""),
		[busy, working] = useState(""),
		[issue, error] = useState(""),
		[dark, theme] = useState(false);
	const [size, resize] = useState(424),
		[width, measure] = useState(window.innerWidth);
	const field = useRef<HTMLInputElement>(null),
		list = useRef<HTMLDivElement>(null);
	const ready = !!lib?.generation;
	const active = result?.hits[selected];
	const max = width - (width < 1060 ? 181 : 219) - 342;
	const center = Math.min(max, size);
	const incomplete = lib && lib.coverage.failed + lib.coverage.partial > 0;
	const summary = lib
		? lib.coverage.complete +
			" complete · " +
			lib.coverage.partial +
			" partial · " +
			lib.coverage.failed +
			" failed"
		: "";
	useEffect(() => {
		const lost = () => {
			library(undefined);
			results(undefined);
			error("Core disconnected. Choose your folder again.");
		};
		const off = window.tracefolio.onDisconnect(lost);
		const key = (e: KeyboardEvent) => {
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				field.current?.select();
			}
		};
		const update = () => measure(window.innerWidth);
		window.addEventListener("keydown", key);
		window.addEventListener("resize", update);
		return () => {
			off();
			window.removeEventListener("keydown", key);
			window.removeEventListener("resize", update);
		};
	}, []);
	async function run(op: "choose" | "refresh" | "search") {
		if (busy) return;
		working(
			{
				choose: "Choosing folder",
				refresh: "Indexing PDFs",
				search: "Verifying matches",
			}[op],
		);
		error("");
		results(undefined);
		pick(0);
		try {
			const reply: Response = await (op === "search"
				? window.tracefolio.search(q)
				: window.tracefolio[op]());
			if (reply.kind === "cancel") return;
			if (op === "choose") {
				type("");
				library(undefined);
			}
			if (reply.kind === "error") {
				error(reply.message);
				return;
			}
			if (reply.kind === "library") {
				library(reply.library);
				return;
			}
			results(reply.results);
			library(
				(l) =>
					l && {
						folder: l.folder,
						generation: reply.results.generation,
						completedAt: reply.results.completedAt,
						coverage: reply.results.coverage,
					},
			);
		} catch {
			library(undefined);
			error("Connection interrupted. Choose your folder again.");
		} finally {
			working("");
		}
	}
	const action = (
		<button
			type="button"
			className="primary"
			disabled={!!busy}
			onClick={() => run(lib ? "refresh" : "choose")}
		>
			{lib ? <RefreshCw /> : <FolderOpen />}
			{!lib ? "Choose folder" : ready ? "Refresh index" : "Index folder"}
		</button>
	);
	return (
		<div className="app" data-theme={dark ? "Dark" : "Light"}>
			<aside>
				<div className="brand">
					<svg aria-hidden="true" viewBox="0 0 36 36" fill="currentColor">
						<path d="M3 8 29 2v6L3 14zM9 17l24-6v6L9 23zM9 26l16-4v6L9 32z" />
					</svg>
					Tracefolio
				</div>
				<button
					type="button"
					className="active"
					onClick={() => field.current?.select()}
				>
					<Search />
					Search<kbd>{navigator.platform.includes("Mac") ? "⌘" : "Ctrl"} K</kbd>
				</button>
				<div className="label">Active library</div>
				{lib && (
					<div className="location">
						<Folder />
						<strong>{name(lib.folder)}</strong>
					</div>
				)}
				<button type="button" disabled={!!busy} onClick={() => run("choose")}>
					<FolderOpen />
					{lib ? "Change folder" : "Choose folder"}
				</button>
				{lib && (
					<button
						type="button"
						disabled={!!busy}
						onClick={() => run("refresh")}
					>
						<RefreshCw className={busy === "Indexing PDFs" ? "spin" : ""} />
						{ready ? "Refresh index" : "Index folder"}
					</button>
				)}
				<div className="bottom">
					<button type="button" onClick={() => theme(!dark)}>
						{dark ? <Sun /> : <Moon />}
						{dark ? "Light" : "Dark"} theme
					</button>
					<div className="index" role="status">
						{busy ? (
							<>
								<RefreshCw className="spin" />
								{busy}…
							</>
						) : (
							<>
								{ready ? <CheckCircle2 /> : <Folder />}
								{ready
									? incomplete
										? "Partial index"
										: "Index available"
									: lib
										? "Not indexed"
										: "No folder selected"}
							</>
						)}
					</div>
					{ready && lib?.completedAt && (
						<div className="status">
							{summary}
							<br />
							Last published
							<br />
							{new Date(lib.completedAt).toLocaleString()}
							{lib.unchanged !== undefined && (
								<div>{lib.unchanged} unchanged</div>
							)}
						</div>
					)}
				</div>
			</aside>
			<main className="search" style={{ width: center }}>
				<div className="bar">
					<h2>Search</h2>
					<Keyboard className="push" />
				</div>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						if (ready && q.trim()) void run("search");
					}}
					className="field"
				>
					<Search />
					<input
						ref={field}
						aria-label="Search documents"
						disabled={!ready || !!busy}
						value={q}
						placeholder="Search your documents"
						maxLength={512}
						onChange={(e) => {
							type(e.target.value);
							results(undefined);
							error("");
						}}
						onKeyDown={(e) => {
							if (e.key === "ArrowDown" && active) {
								e.preventDefault();
								list.current?.querySelector("button")?.focus();
							}
							if (e.key === "Escape") {
								type("");
								results(undefined);
								error("");
							}
						}}
					/>
					<button
						type="submit"
						title="Search"
						disabled={!ready || !q.trim() || !!busy}
					>
						<ArrowRight />
					</button>
				</form>
				<div className="scroll content">
					{issue && (
						<div className="notice" role="alert">
							<AlertCircle />
							{issue}
						</div>
					)}
					{busy ? (
						<div className="empty">
							<RefreshCw className="spin" />
							<h3>{busy}…</h3>
						</div>
					) : !result ? (
						<div className="empty">
							{ready ? <FileSearch /> : <FolderOpen />}
							<h3>
								{!lib
									? "Choose a PDF folder"
									: !ready
										? "Ready to index"
										: incomplete
											? "Partial index available"
											: "Search this library"}
							</h3>
							<p>
								{!lib
									? "Select one local folder. PDFs in its subfolders will be included."
									: !ready
										? "Build a local index to search your PDFs."
										: incomplete
											? summary
											: "Enter a case-sensitive phrase and press Enter."}
							</p>
							{!ready && action}
						</div>
					) : (
						<>
							<div className="summary" aria-live="polite">
								{result.status === "no_matches"
									? "No verified matches"
									: result.hits.length +
										" verified " +
										(result.hits.length === 1 ? "result" : "results")}
								{result.status === "incomplete" && <strong>Incomplete</strong>}
							</div>
							{result.warnings.map((w) => (
								<div className="notice" key={w}>
									{warnings[w]}
								</div>
							))}
							{result.limitReached && (
								<p className="more">
									Showing up to five verified pages. More matches may exist.
								</p>
							)}
							<div className="results" ref={list}>
								{result.hits.map((h, i) => (
									<button
										type="button"
										key={h.rank}
										aria-pressed={selected === i}
										className={"hit " + (selected === i ? "selected" : "")}
										onClick={() => pick(i)}
										onKeyDown={(e) => {
											if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
											e.preventDefault();
											const j = i + (e.key === "ArrowUp" ? -1 : 1);
											if (j < 0) field.current?.focus();
											else if (result.hits[j]) {
												pick(j);
												(list.current?.children[j] as HTMLElement)?.focus();
											}
										}}
									>
										<div className="filename">
											<Pdf />
											<strong>{name(h.document)}</strong>
											<small>Page {h.page}</small>
										</div>
										<div className="path">
											<Folder />
											{name(h.relativePath)}
										</div>
										<p>
											<Quote hit={h} />
										</p>
									</button>
								))}
							</div>
						</>
					)}
				</div>
				<div className="hints">↑ ↓ Navigate results · Esc Clear</div>
				<hr
					className="grip"
					aria-label="Resize search"
					tabIndex={0}
					aria-orientation="vertical"
					aria-valuemin={320}
					aria-valuemax={max}
					aria-valuenow={center}
					onDoubleClick={() => resize(424)}
					onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
					onPointerMove={(e) => {
						if (e.currentTarget.hasPointerCapture(e.pointerId))
							resize(
								Math.max(
									320,
									Math.min(
										max,
										e.clientX -
											(e.currentTarget.parentElement?.offsetLeft ?? 0),
									),
								),
							);
					}}
					onKeyDown={(e) => {
						if (["ArrowLeft", "ArrowRight"].includes(e.key))
							resize(
								Math.max(
									320,
									Math.min(max, center + (e.key === "ArrowLeft" ? -12 : 12)),
								),
							);
					}}
				/>
			</main>
			<div className="preview">
				{active ? (
					<Evidence hit={active} />
				) : (
					<div className="empty">
						<FileText />
						<h3>Source preview</h3>
						<p>Select a verified match to see its excerpt and physical page.</p>
					</div>
				)}
			</div>
		</div>
	);
}
const mount = document.getElementById("root");
if (mount) createRoot(mount).render(<App />);

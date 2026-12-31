import { useCallback, useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
	Search,
	Folder,
	FolderOpen,
	LibraryBig,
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
import { Impact } from "./Impact";
import type { Report } from "./review";
import { Viewer } from "./Viewer";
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
function Quote({ hit: h, short = false }: { hit: Hit; short?: boolean }) {
	if (h.semantic) return <bdi>{short && h.excerpt.length > 210 ? h.excerpt.slice(0, 210) + "…" : h.excerpt}</bdi>;
	const a = h.match.start - h.context.start,
		b = h.match.end - h.context.start;
	return (
		<bdi>
			{short && a > 48 ? "…" : ""}{h.excerpt.slice(short ? Math.max(0, a - 48) : 0, a)}
			<mark>{h.excerpt.slice(a, b)}</mark>
			{h.excerpt.slice(b)}
		</bdi>
	);
}
function Evidence({ hit: h, generation }: { hit: Hit; generation: number }) {
	const [pdf, open] = useState(true);
	const [expanded, expand] = useState(false);
	const [details, set] = useState(false);
	const rows = [
		["Document", name(h.relativePath)],
		["Physical PDF page", h.page],
		[h.semantic ? "Passage · UTF-16" : "Match · UTF-16", "[" + h.match.start + ", " + h.match.end + ")"],
		["Excerpt · UTF-16", "[" + h.context.start + ", " + h.context.end + ")"],
		["Source SHA-256", h.digest],
	];
	return (
		<section className="reader">
			<div className="bar">
				<Pdf />
				<strong>{name(h.document)}</strong>
				<small className="push">{h.semantic ? "Related passage" : "Match"} · p. {h.page}</small>
			</div>
			<div className="tools"><button type="button" aria-pressed={pdf} onClick={() => open(true)}>PDF</button>
				<button
					type="button"
					aria-pressed={!pdf && !details}
					onClick={() => { open(false); set(false) }}
				>
					Source
				</button>
				<button type="button" aria-pressed={!pdf && details} onClick={() => { open(false); set(true) }}>
					Details
				</button>
			</div>
			{pdf ? <Viewer id={h.documentId} generation={generation} hit={h} /> : <><div className="canvas scroll" key={h.rank + String(details)}>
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
						{h.passages && (
							<button type="button" className="context-toggle" aria-expanded={expanded}
								onClick={() => expand(!expanded)}>
								{expanded ? "Show short excerpt" : "Read surrounding passages"}
							</button>
						)}
						{expanded && h.passages ? h.passages.map(part => (
							<div key={part.start}>
								<small>Page {part.page} · UTF-16 [{part.start}, {part.end})</small>
								<blockquote>{part.start <= h.match.start && h.match.end <= part.end
									? <Quote hit={{ ...h, excerpt: part.text, context: part }} />
									: <bdi>{part.text}</bdi>}</blockquote>
							</div>
						)) : <blockquote><Quote hit={h} /></blockquote>}
					</section>
				)}
			</div>
				<div className="footnote">
					<ShieldCheck />
					SHA-256 verified at search time
				</div></>}
		</section>
	);
}
type Choice = { documentId: string; relativePath: string };
function Catalog({
	lib,
	go,
	selection,
	toggle,
}: {
	lib: Library;
	go: (offset: number, issuesOnly?: boolean) => void;
	selection: Choice[];
	toggle: (choice: Choice) => void;
}) {
	const [reading, read] = useState<Choice>();
	if (reading) return <section className="reader"><div className="bar"><button type="button" onClick={() => read(undefined)}>← Library</button><strong>{name(reading.relativePath)}</strong></div><Viewer id={reading.documentId} generation={lib.generation} /></section>;
	const rows = lib.rows;
	const offset = lib.offset ?? 0;
	const issues = lib.coverage.partial + lib.coverage.failed;
	const total = lib.issuesOnly ? issues : lib.coverage.complete + issues;
	if (!rows)
		return (
			<button type="button" onClick={() => go(0)}>
				Reload document list
			</button>
		);
	if (!rows.length)
		return (
			<div className="empty">
				<FolderOpen />
				<h3>{total ? "Library changed" : "No PDFs indexed"}</h3>
				{total ? (
					<button type="button" onClick={() => go(0)}>
						Back to first page
					</button>
				) : (
					<p>Add PDFs to this folder and refresh the index.</p>
				)}
			</div>
		);
	return (
		<>
			<div className="shelf-title">
				<Folder />
				<strong>{name(lib.folder)}</strong>
				{(issues > 0 || lib.issuesOnly) && (
					<button type="button" className="primary" onClick={() => go(0, !lib.issuesOnly)}>
						{lib.issuesOnly ? "Show all documents" : "Review issues (" + issues + ")"}
					</button>
				)}
				<small>
					{total} {total === 1 ? "document" : "documents"}
				</small>
			</div>
			<div className="scroll shelf-body" key={lib.generation + ":" + offset}>
				<table>
					<thead>
						<tr>
							<th>Document</th>
							<th>Pages</th>
							<th>Index status</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => {
							const path = name(row.relativePath);
							const slash = path.lastIndexOf("/");
							return (
								<tr key={row.relativePath}>
									<td>
										<div className="book">
											<input
												type="checkbox"
												aria-label={"Select " + path}
												checked={selection.some(
													(c) => c.documentId === row.documentId,
												)}
												disabled={
													row.status === "failed" ||
													(selection.length === 2 &&
														!selection.some(
															(c) => c.documentId === row.documentId,
														))
												}
												onChange={() => toggle(row)}
											/>
											<Pdf />
											<div>
												<button type="button" disabled={row.status === "failed"} onClick={() => read(row)}><bdi>{path.slice(slash + 1)}</bdi></button>
												<small>
													{slash < 0 ? "Root folder" : path.slice(0, slash)}
												</small>
											</div>
										</div>
									</td>
									<td>{row.pageCount ?? "—"}</td>
									<td>
										<span className={"state " + row.status}>
											{row.status === "complete"
												? "Indexed"
												: row.status === "partial"
													? "Partial"
													: "Failed"}
										</span>
										{row.status !== "complete" && (
											<small>
												{row.reason
													? describe(row.reason)
													: "Some pages unavailable"}
											</small>
										)}
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			</div>
			<div className="pager">
				<small>
					Last published index · {offset + 1}–{offset + rows.length} of {total}
				</small>
				{(offset > 0 || offset + rows.length < total) && (
					<>
						<button
							type="button"
							disabled={!offset}
							onClick={() => go(Math.max(0, offset - 50))}
						>
							Previous
						</button>
						<button
							type="button"
							disabled={offset + rows.length >= total}
							onClick={() => go(offset + rows.length)}
						>
							Next
						</button>
					</>
				)}
			</div>
		</>
	);
}
function describe(reason: string) {
	const reasons: Record<string, string> = { source_changed: "File or metadata changed during verification. Wait for syncing or editing to finish, then refresh.", byte_limit: "Over 32 MiB. Use a smaller PDF.", page_count_limit: "More than 500 pages. Split a copy.", encrypted_pdf: "Password required. Choose an unlocked copy.", empty_pdf: "Empty PDF. Check the original.", invalid_pdf: "PDF could not be parsed. Check the original.", timeout: "Extraction timed out. Try a smaller copy.", read_failed: "Cannot read source. Check access and refresh." };
	return reasons[reason] ?? name(reason).replaceAll("_", " ") + " · Check the file and refresh.";
}
function App() {
	const [mode, setMode] = useState("flex");
	const semantic = mode === "semantic", flex = mode === "flex";
	const [file, filename] = useState(""), [folder, directory] = useState(""), [more, hasMore] = useState(false);
	const [temporary, temp] = useState(false);
	useEffect(() => {
		let current = true;
		working("Restoring library");
		window.tracefolio.restore().then(r => { if (!current) return; if (r.kind === "library") library(r.library); if (r.kind === "error") error(r.message) }).catch(() => error("Choose your folder again.")).finally(() => { if (current) working("") });
		return () => { current = false };
	}, []);
	const [versions, chooseVersions] = useState<Choice[]>([]);
	const [report, showReport] = useState<Report>();
	function clearReview() {
		chooseVersions([]);
		showReport(undefined);
	}
	const [browsing, browse] = useState(false);
	const focusSearch = useCallback(() => {
		browse(false);
		requestAnimationFrame(() => field.current?.select());
	}, []);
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
			chooseVersions([]);
			showReport(undefined);
			library(undefined);
			results(undefined);
			error("Core disconnected. Choose your folder again.");
		};
		const off = window.tracefolio.onDisconnect(lost);
		const key = (e: KeyboardEvent) => {
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				focusSearch();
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
	}, [focusSearch]);
	async function run(
		op: "choose" | "refresh" | "search" | "list" | "review" | "next" | "forget",
		offset = 0,
		issuesOnly = false,
	) {
		if (busy) return;
		working(
			{
				next: "Loading more results", forget: "Forgetting folder", review: "Comparing versions and checking sources",
				choose: "Choosing folder",
				list: "Loading library",
				refresh: "Indexing PDFs",
				search: semantic ? "Comparing passages locally…" : "Verifying matches",
			}[op],
		);
		error("");
		results(undefined);
		pick(0);
		try {
			if (op === "forget") {
				const r = await window.tracefolio.forget();
				if (r.kind === "error") { error(r.message); return }
				library(undefined); type(""); directory(""); filename(""); clearReview(); temp(false); return;
			}
			if (op !== "choose") showReport(undefined);
			if (op === "review") {
				const [a, b] = versions;
				if (!lib || !a || !b) return;
				const answer = await window.tracefolio.review(
					a.documentId,
					b.documentId,
					lib.generation,
				);
				if (answer.kind === "review") showReport(answer.report);
				else
					error(
						answer.kind === "error" ? answer.message : "Review unavailable.",
					);
				return;
			}
			let reply: Response = await (op === "list"
				? window.tracefolio.list(offset, issuesOnly)
				: op === "search"
					? window.tracefolio.find({ query: q, flexible: flex, ...(semantic ? { semantic: true as const } : {}), folder: folder.trim().replaceAll("\\", "/").replace(/\/+$/, ""), name: file.trim() })
					: window.tracefolio[op]());
			if (reply.kind === "cancel") return;
			if (op === "choose") {
				directory(""); filename(""); temp(reply.kind === "library" && !!reply.temporary);
				clearReview();
				type("");
				library(undefined);
			}
			if (
				reply.kind === "library" &&
				reply.library.generation &&
				browsing &&
				op !== "list"
			) {
				const latest = reply.library;
				library(latest);
				reply = await window.tracefolio.list(0);
				if (
					reply.kind === "library" &&
					latest.unchanged !== undefined &&
					reply.library.generation === latest.generation
				)
					reply.library.unchanged = latest.unchanged;
			}
			if (reply.kind === "cancel") return;
			if (reply.kind === "error") {
				error(
					op === "refresh" && !browsing
						? "Refresh issue. " + reply.message
						: reply.message,
				);
				return;
			}
			if (reply.kind === "review" || reply.kind === "page") throw Error("Unexpected response");
			if (reply.kind === "library") {
				if (reply.library.generation !== lib?.generation || op === "refresh")
					clearReview();
				if (
					op === "list" &&
					offset > 0 &&
					reply.library.generation !== lib?.generation
				) {
					library({ ...reply.library, rows: [] });
					error("The index changed. Start again from the first page.");
					return;
				}
				library(reply.library);
				return;
			}
			clearReview();
			hasMore(!!reply.more);
			if (op === "next" && result) {
				const hits = [...result.hits, ...reply.results.hits.map(h => ({ ...h, rank: h.rank + result.hits.length }))];
				const warnings = [...new Set([...result.warnings.filter(w => w !== "search_budget"), ...reply.results.warnings])];
				results({ ...reply.results, hits, warnings, status: warnings.length ? "incomplete" : hits.length ? "ok" : "no_matches" });
				const index = reply.results.hits.length ? result.hits.length : selected;
				pick(index);
				requestAnimationFrame(() => list.current?.children[index]?.scrollIntoView({ block: "nearest" }));
			} else results(reply.results);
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
					className={browsing ? "" : "active"}
					onClick={focusSearch}
				>
					<Search />
					Search<kbd>{navigator.platform.includes("Mac") ? "⌘" : "Ctrl"} K</kbd>
				</button>
				<button
					type="button"
					className={browsing ? "active" : ""}
					disabled={!!busy}
					onClick={() => {
						browse(true);
						if (ready) void run("list");
					}}
				>
					<LibraryBig />
					Library
				</button>
				<div className="label">Active library</div>

				{temporary && <small>Secure storage unavailable. Session only.</small>}
				{lib && (
					<div className="location">
						<Folder />
						<strong>{name(lib.folder)}</strong>
						<button type="button" className="push" disabled={!!busy} title="Forget folder · Keep PDFs and index" aria-label="Forget folder" onClick={() => run("forget")}>×</button>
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
			{browsing ? (
				<main className="shelf">
					<div className="bar">
						<h2>{report ? "Change impact" : "Library"}</h2>
						<div className="push">{action}</div>
					</div>
					{issue && (
						<div className="notice" role="alert">
							<AlertCircle />
							{issue}{" "}
							{ready && lib?.rows?.length
								? "Showing the last known publication."
								: ""}
						</div>
					)}
					{busy ? (
						<div className="empty">
							<RefreshCw className="spin" />
							<h3>{busy}…</h3>
						</div>
					) : lib && ready ? (
						report ? (
							<Impact report={report} back={() => showReport(undefined)} />
						) : (
							<>
								{lib.rows && lib.rows.length > 0 && (
									<div className="compare">
										<div>
											<strong>Change impact</strong>
											<small>
												{!versions.length
													? "Select the previous PDF, then its updated version."
													: versions
														.map(
															(v, i) =>
																(i ? "Updated · " : "Previous · ") +
																name(v.relativePath),
														)
														.join("  →  ")}
											</small>
										</div>
										{versions.length === 2 && (
											<button
												type="button"
												onClick={() => chooseVersions([...versions].reverse())}
											>
												Swap
											</button>
										)}
										{!!versions.length && (
											<button type="button" onClick={clearReview}>
												Clear
											</button>
										)}
										<button
											type="button"
											disabled={versions.length !== 2}
											className="primary"
											onClick={() => run("review")}
										>
											Compare versions
										</button>
									</div>
								)}
								<Catalog key={lib.generation}
									lib={lib}
									selection={versions}
									toggle={(row) =>
										chooseVersions((old) =>
											old.some((v) => v.documentId === row.documentId)
												? old.filter((v) => v.documentId !== row.documentId)
												: [...old, row],
										)
									}
									go={(offset, issues = lib.issuesOnly) => void run("list", offset, issues)}
								/>
							</>
						)
					) : (
						<div className="empty">
							<LibraryBig />
							<h3>{lib ? "Ready to index" : "Choose a PDF folder"}</h3>
							<p>
								{lib
									? "Index this folder to see its documents and page counts."
									: "Select a local folder to start your library."}
							</p>
						</div>
					)}
				</main>
			) : (
				<>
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
								placeholder={semantic ? "Describe a topic or ask a question" : "Search your documents"}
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
						<div className="filters">
							<select disabled={!!busy} aria-label="Search mode" value={mode} onChange={e => { setMode(e.target.value); error(""); results(undefined) }}><option value="flex">Flexible</option><option value="exact">Exact</option><option value="semantic">Semantic</option></select>
							<input disabled={!!busy} aria-label="Folder filter" placeholder="Folder" title="Folder name or relative subfolder path, case-sensitive" maxLength={512} value={folder} onChange={e => { directory(e.target.value); results(undefined) }} />
							<input disabled={!!busy} aria-label="File name filter" placeholder="File name" title="Part of a file name, case-sensitive" maxLength={255} value={file} onChange={e => { filename(e.target.value); results(undefined) }} />
						</div><div className="scroll content">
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
													: semantic ? "Find related passages by meaning. The first local search can take longer." : flex ? "Search without matching case. Spaces can match hyphens between letters." : "Enter a case-sensitive phrase and press Enter."}
									</p>
									{!ready && action}
								</div>
							) : (
								<>
									<div className="summary" aria-live="polite">
										{semantic ? result.hits.length + (result.hits.length === 1 ? " suggested page" : " suggested pages") : result.status === "no_matches"
											? "No verified matches"
											: result.hits.length +
											" verified " +
											(result.hits.length === 1 ? "result" : "results") + (more ? " so far" : "")}
										{result.status === "incomplete" && (
											<strong>Incomplete</strong>
										)}
									</div>
									{semantic && <div className="notice">Up to 5 pages ranked by meaning. Sources are verified, relevance is estimated. Unrelated results are possible.</div>}
									{result.warnings.map((w) => (
										<div className="notice" key={w}>
											{w === "partial_index" && lib ? (
												<>
													Only the published index for <strong>{name(lib.folder)}</strong> was searched.
													{" "}{lib.coverage.failed} failed · {lib.coverage.partial} partial.
													<button type="button" onClick={() => { browse(true); void run("list", 0, true); }}>Review issues →</button>
												</>
											) : semantic && w === "search_budget" ? "Comparison stopped at 32 documents, 512 text pages or 256 passages. Narrow the folder or file filter." : warnings[w]}
										</div>
									))}
									{more && !result.hits.length && (
										<p className="more">
											<button type="button" onClick={() => run("next")}>Load more · Continue search</button>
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
													if (e.key !== "ArrowUp" && e.key !== "ArrowDown")
														return;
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
													<Quote hit={h} short />
												</p>
											</button>
										))}
										{more && result.hits.length > 0 && <button type="button" className="more" onClick={() => run("next")}>Load more results</button>}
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
							onPointerDown={(e) =>
								e.currentTarget.setPointerCapture(e.pointerId)
							}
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
											Math.min(
												max,
												center + (e.key === "ArrowLeft" ? -12 : 12),
											),
										),
									);
							}}
						/>
					</main>
					<div className="preview">
						{active ? (
							<Evidence key={active.rank} hit={active} generation={result!.generation} />
						) : (
							<div className="empty">
								<FileText />
								<h3>Source preview</h3>
								<p>
									Select a verified match to see its excerpt and physical page.
								</p>
							</div>
						)}
					</div>
				</>
			)}
		</div>
	);
}
const mount = document.getElementById("root");
if (mount) createRoot(mount).render(<App />);

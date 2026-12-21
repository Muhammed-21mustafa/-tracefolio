import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
	Search,
	Library,
	Settings,
	Plus,
	Folder,
	ChevronDown,
	ArrowUpRight,
	X,
	RefreshCw,
	FileText,
	Keyboard,
	ArrowDownWideNarrow,
	Sun,
	Moon,
	Monitor,
	Check,
	AlertCircle,
	FolderPlus,
	PanelLeft,
	HardDrive,
	BookOpen,
	ChevronRight,
	ChevronLeft,
	Layers,
	SlidersHorizontal,
} from "lucide-react";
import "@fontsource-variable/inter/index.css";
import "./style.css";
import {
	folders,
	colors,
	papers,
	documents,
	samples,
	type Paper,
} from "./data";
import { Preview, Highlight } from "./Preview";

const routes = { Search, Library, Settings };
type Route = keyof typeof routes;
const initial = [0, 1, 2, 3];
function FolderIcon({ id }: { id: number }) {
	return <Folder color={colors[id]} fill={colors[id]} fillOpacity=".26" />;
}
function App() {
	const [view, go] = useState<Route>("Search");
	const [theme, setTheme] = useState("Light");
	const [compact, collapse] = useState(false);
	const [groups, setGroups] = useState(initial);
	const [group, scope] = useState(-1);
	const [doc, filter] = useState("");
	const [input, type] = useState(samples[0]);
	const [query, run] = useState(input);
	const [sort, order] = useState("Relevance");
	const [mode, scenario] = useState("Ready");
	const [updated, time] = useState("Today, 10:42 AM");
	const [pending, queue] = useState<number[]>([]);
	const [modal, show] = useState<
		"Add folder" | "Keyboard shortcuts" | "Page preview" | ""
	>("");
	const [selected, pick] = useState(papers[0]);
	const [thumbs, toggle] = useState(true);
	const [keys, enable] = useState(true);
	const dialog = useRef<HTMLDialogElement>(null);
	const field = useRef<HTMLInputElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const busy = mode === "Indexing";
	const active = groups.filter((g) => !pending.includes(g));
	const available = documents.filter((p) => groups.includes(p.folder));
	const scoped = available.filter((p) => group < 0 || p.folder === group);
	const q = query.trim().normalize("NFC");
	const hits = q
		? papers.filter(
				(p) =>
					active.includes(p.folder) &&
					!(mode === "Partial" && p.id === 9) &&
					(group < 0 || group === p.folder) &&
					(!doc || doc === p.name) &&
					p.text.includes(q),
			)
		: [];
	if (sort === "Document name")
		hits.sort((a, b) => a.name.localeCompare(b.name) || a.page - b.page);
	if (sort === "Page number") hits.sort((a, b) => a.page - b.page);
	const results = hits.slice(0, 5);
	const incomplete = mode === "Partial" || busy;
	const broken = mode === "Index error";
	const resetScope = (id = -1) => {
		scope(id);
		filter("");
	};
	const navigate = (page: Route) => {
		go(page);
		if (window.innerWidth < 761) collapse(false);
	};
	const focus = () => {
		navigate("Search");
		if (field.current) field.current.select();
		else requestAnimationFrame(() => field.current?.select());
	};
	function preview(p: Paper) {
		pick(p);
		show("Page preview");
	}
	function refresh(add?: number) {
		if (busy) return;
		if (add !== undefined) {
			setGroups([...groups, add]);
			queue([add]);
			resetScope(add);
		}
		scenario("Indexing");
	}
	useEffect(() => {
		if (!busy) return;
		const t = setTimeout(() => {
			scenario("Ready");
			queue([]);
			time(
				"Today, " +
					new Date().toLocaleTimeString("en-US", {
						hour: "numeric",
						minute: "2-digit",
					}),
			);
		}, 1800);
		return () => clearTimeout(t);
	}, [busy]);
	useEffect(() => {
		const t = setTimeout(() => run(input), 180);
		return () => clearTimeout(t);
	}, [input]);
	useEffect(() => {
		if (modal) dialog.current?.showModal();
		else dialog.current?.close();
	}, [modal]);
	useEffect(() => {
		const key = (e: KeyboardEvent) => {
			if (modal || !keys) return;
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				focus();
			}
			if (e.key === "?" && e.target !== field.current)
				show("Keyboard shortcuts");
		};
		window.addEventListener("keydown", key);
		return () => window.removeEventListener("keydown", key);
	});
	const add = (
		<button
			className="primary"
			disabled={busy || groups.length === folders.length}
			onClick={() => show("Add folder")}
		>
			<FolderPlus />
			Add folder
		</button>
	);
	const refreshButton = (
		<button disabled={busy} onClick={() => refresh()}>
			<RefreshCw className={busy ? "spin" : ""} />
			{busy ? "Indexing…" : "Refresh"}
		</button>
	);
	const empty = (
		<div className="empty">
			<FolderPlus />
			<h2>Your library is empty</h2>
			<p>Add a sample folder to explore local PDF search.</p>
			{add}
		</div>
	);
	const warning =
		broken || incomplete ? (
			<div className="notice" role="status">
				<AlertCircle />
				<div>
					<b>
						{broken
							? "Index unavailable"
							: busy
								? "Indexing sample documents…"
								: "Incomplete search coverage"}
					</b>
					<div>
						{broken
							? "The sample index could not be read. No files were removed."
							: busy
								? "Results may be incomplete until indexing finishes."
								: "Some sources could not be checked. More matches may exist."}
					</div>
				</div>
				{refreshButton}
			</div>
		) : null;
	const folderSelect = (
		<label className="select">
			<Folder />
			{group < 0 ? "All folders" : folders[group]}
			<ChevronDown />
			<select
				aria-label="Filter folder"
				value={group}
				onChange={(e) => resetScope(+e.target.value)}
			>
				<option value="-1">All folders</option>
				{groups.map((i) => (
					<option value={i} key={i}>
						{folders[i]}
					</option>
				))}
			</select>
		</label>
	);
	const siblings = papers.filter((p) => p.name === selected.name);
	const index = siblings.indexOf(selected);
	return (
		<div className={"shell " + (compact ? "compact" : "")} data-theme={theme}>
			<aside>
				<div className="brand">
					<svg viewBox="0 0 36 36" width="33" height="33" aria-hidden>
						<path fill="#94b9ff" d="M2 10 21 2l13 6-19 8z" />
						<path fill="#5189ff" d="M2 15l13 6 19-8v6l-19 8-13-6z" />
						<path fill="#2558de" d="M2 25l13 6 19-8v5l-19 8-13-6z" />
					</svg>
					Tracefolio
				</div>
				{(["Search", "Library"] as const).map((r) => {
					const Icon = routes[r];
					return (
						<button
							key={r}
							className={view === r ? "active" : ""}
							onClick={() => {
								resetScope();
								navigate(r);
							}}
						>
							<Icon />
							{r}
							{r === "Library" && <small>{available.length}</small>}
						</button>
					);
				})}
				<div className="section">
					Folders
					<button
						aria-label="Add folder"
						disabled={busy || groups.length === folders.length}
						onClick={() => show("Add folder")}
					>
						<Plus />
					</button>
				</div>
				{groups.map((i) => (
					<button
						key={i}
						className={group === i && view !== "Settings" ? "chosen" : ""}
						onClick={() => {
							resetScope(i);
							navigate("Library");
						}}
					>
						<FolderIcon id={i} />
						{folders[i]}
						<small>{documents.filter((p) => p.folder === i).length}</small>
					</button>
				))}
				{!groups.length && (
					<button onClick={() => show("Add folder")}>
						<Plus />
						Add sample folder
					</button>
				)}
				<div className="spacer" />
				<button
					onClick={() => navigate("Settings")}
					className={view === "Settings" ? "active" : ""}
				>
					<Settings />
					Settings
				</button>
				<div className="foot">
					<i className={broken || incomplete ? "warn" : ""} />
					{busy
						? "Indexing…"
						: broken
							? "Index error"
							: incomplete
								? "Partial index"
								: groups.length
									? "Index up to date"
									: "No folders"}
					<button
						aria-label="Switch theme"
						onClick={() => setTheme(theme === "Light" ? "Dark" : "Light")}
					>
						{theme === "Light" ? <Moon /> : <Sun />}
					</button>
				</div>
			</aside>
			{compact && (
				<button
					className="shade"
					aria-label="Close navigation"
					onClick={() => collapse(false)}
				/>
			)}
			<main key={view}>
				<header>
					<button
						aria-label="Toggle navigation"
						onClick={() => collapse(!compact)}
					>
						<PanelLeft />
					</button>
					<span className="divider" />
					Workspace
					<ChevronRight />
					<b>{view}</b>
					<span className="badge">
						<Layers />
						Prototype · Sample data
					</span>
					<button
						aria-label="Keyboard shortcuts"
						onClick={() => show("Keyboard shortcuts")}
					>
						<Keyboard />
					</button>
				</header>
				<article>
					<div className="row">
						<h1>{view}</h1>
						{view === "Library" && groups.length > 0 && (
							<>
								{refreshButton}
								{add}
							</>
						)}
					</div>
					{view === "Search" ? (
						!groups.length ? (
							empty
						) : (
							<>
								<div className="field">
									<Search />
									<input
										ref={field}
										aria-label="Search PDFs"
										placeholder="Search your PDFs…"
										value={input}
										onChange={(e) => type(e.target.value)}
										onKeyDown={(e) => {
											if (e.key === "Escape") type("");
											if (e.key === "Enter") run(input);
											if (keys && e.key === "ArrowDown") {
												e.preventDefault();
												list.current?.querySelector("button")?.focus();
											}
										}}
									/>
									{input && (
										<button
											aria-label="Clear search"
											onClick={() => {
												type("");
												focus();
											}}
										>
											<X />
										</button>
									)}
									{keys && (
										<kbd>
											{navigator.platform.includes("Mac") ? "⌘" : "Ctrl"} K
										</kbd>
									)}
								</div>
								<div className="filters">
									{folderSelect}
									<label className="select">
										<FileText />
										<span>{doc || "All documents"}</span>
										<ChevronDown />
										<select
											aria-label="Filter document"
											value={doc}
											onChange={(e) => filter(e.target.value)}
										>
											<option value="">All documents</option>
											{scoped.map((p) => (
												<option key={p.id}>{p.name}</option>
											))}
										</select>
									</label>
									{(doc || group >= 0) && (
										<button onClick={() => resetScope()}>Reset</button>
									)}
								</div>
								{warning}
								{!broken &&
									(input !== query ? (
										<div className="empty" role="status">
											<RefreshCw className="spin" />
											Searching…
										</div>
									) : !q ? (
										<div className="empty">
											<Search />
											<h2>Search your library</h2>
											<p>Try a case-sensitive phrase from the sample pages.</p>
											<div className="row">
												{samples.map((s) => (
													<button key={s} onClick={() => type(s)}>
														{s}
													</button>
												))}
											</div>
										</div>
									) : !hits.length ? (
										<div className="empty" role="status">
											<FileText />
											<h2>
												{incomplete
													? "No results in checked pages"
													: "No matches found"}
											</h2>
											<p>
												Check spelling and capitalization or clear your filters.
											</p>
											<button
												onClick={() => {
													resetScope();
													type(samples[0]);
													focus();
												}}
											>
												Try “binary search”
											</button>
										</div>
									) : (
										<>
											<div className="row summary">
												<div aria-live="polite">
													<b>
														{results.length} result
														{results.length !== 1 ? "s" : ""}
													</b>{" "}
													in {new Set(results.map((p) => p.name)).size} document
													{new Set(results.map((p) => p.name)).size !== 1
														? "s"
														: ""}
												</div>
												<label className="select">
													<ArrowDownWideNarrow />
													{sort}
													<ChevronDown />
													<select
														aria-label="Sort results"
														value={sort}
														onChange={(e) => order(e.target.value)}
													>
														{["Relevance", "Document name", "Page number"].map(
															(s) => (
																<option key={s}>{s}</option>
															),
														)}
													</select>
												</label>
											</div>
											<div
												ref={list}
												onKeyDown={(e) => {
													if (
														!keys ||
														!["ArrowUp", "ArrowDown"].includes(e.key)
													)
														return;
													e.preventDefault();
													const el = e.target as HTMLElement;
													const next =
														e.key === "ArrowUp"
															? el.previousElementSibling
															: el.nextElementSibling;
													if (next instanceof HTMLElement) next.focus();
													else if (e.key === "ArrowUp") field.current?.focus();
												}}
											>
												{results.map((p) => (
													<button
														className="result"
														key={p.id}
														onClick={() => preview(p)}
													>
														{thumbs && <Preview paper={p} query={q} />}
														<div className="copy">
															<div className="name">
																<b>{p.name}</b>
																<span>Page {p.page}</span>
															</div>
															<div className="path">
																<FolderIcon id={p.folder} />
																{folders[p.folder]}
															</div>
															<div className="excerpt">
																<Highlight text={p.text} query={q} />
															</div>
														</div>
														<ArrowUpRight />
													</button>
												))}
											</div>
											{results.length === 5 && (
												<p className="limit">
													Showing up to 5 results. More matches may exist.
													Narrow your filters to explore further.
												</p>
											)}
										</>
									))}
							</>
						)
					) : view === "Library" ? (
						!groups.length ? (
							empty
						) : (
							<>
								<div className="row meta">
									{folderSelect}
									<span>
										{scoped.length} PDFs · Last successful refresh {updated}
									</span>
								</div>
								{warning}
								<div className="table">
									<div>
										<span>Document</span>
										<span>Pages</span>
										<span>Status</span>
									</div>
									{scoped.map((p) => {
										const failed = broken || (mode === "Partial" && p.id === 9);
										return (
											<button
												key={p.id}
												disabled={failed || pending.includes(p.folder)}
												onClick={() => preview(p)}
											>
												<div>
													<FileText />
													<div>
														<b>{p.name}</b>
														<div className="path">{folders[p.folder]}</div>
													</div>
												</div>
												<span>{p.pages}</span>
												<span className={failed ? "fail" : "status"}>
													{failed
														? "Unavailable"
														: busy
															? "Indexing…"
															: "Indexed"}
												</span>
											</button>
										);
									})}
								</div>
							</>
						)
					) : (
						<>
							<h3>
								<SlidersHorizontal />
								General
							</h3>
							<label className="setting">
								Keyboard shortcuts
								<input
									type="checkbox"
									checked={keys}
									onChange={() => enable(!keys)}
								/>
							</label>
							<label className="setting">
								Show page thumbnails
								<input
									type="checkbox"
									checked={thumbs}
									onChange={() => toggle(!thumbs)}
								/>
							</label>
							<h3>
								<Sun />
								Appearance
							</h3>
							<div className="row themes">
								{(["Light", "Dark", "System"] as const).map((v, i) => {
									const Icon = [Sun, Moon, Monitor][i];
									return (
										<button
											key={v}
											aria-pressed={theme === v}
											onClick={() => setTheme(v)}
										>
											<Icon />
											{v}
											{theme === v && <Check />}
										</button>
									);
								})}
							</div>
							<h3>
								<HardDrive />
								Storage & index
							</h3>
							<div className="setting">
								Sample library
								<span>
									{groups.length} folders · {available.length} PDFs
								</span>
							</div>
							<div className="setting">
								Last successful refresh
								<span>{groups.length ? updated : "Never"}</span>
							</div>
							<h3>
								<Layers />
								Prototype controls
							</h3>
							<label className="setting">
								Library scenario
								<select
									disabled={busy}
									value={groups.length ? mode : "Empty"}
									onChange={(e) => {
										const v = e.target.value;
										setGroups(v === "Empty" ? [] : initial);
										resetScope();
										scenario(v === "Empty" ? "Ready" : v);
										time("Today, 10:42 AM");
									}}
								>
									{["Ready", "Partial", "Index error", "Empty", "Indexing"].map(
										(v) => (
											<option key={v} disabled={v === "Indexing"}>
												{v}
											</option>
										),
									)}
								</select>
							</label>
							<p>
								Changing scenarios resets the sample folders. This prototype
								uses fictional pages in memory. Reload to reset all settings.
							</p>
						</>
					)}
				</article>
			</main>
			<dialog
				aria-label={modal}
				ref={dialog}
				onCancel={() => show("")}
				onClick={(e) => {
					if (e.target === dialog.current) show("");
				}}
			>
				<section>
					<div className="row">
						<h2>{modal}</h2>
						<button aria-label="Close" onClick={() => show("")}>
							<X />
						</button>
					</div>
					{modal === "Add folder" ? (
						<>
							<p>
								Choose a sample folder. No files on your device will be
								accessed.
							</p>
							{folders.map(
								(f, id) =>
									!groups.includes(id) && (
										<button
											key={id}
											className="option"
											onClick={() => {
												show("");
												navigate("Library");
												refresh(id);
											}}
										>
											<FolderIcon id={id} />
											{f}
											<Plus />
										</button>
									),
							)}
						</>
					) : modal === "Keyboard shortcuts" ? (
						<>
							{!keys && (
								<p>
									Shortcuts are off in Settings. Escape still closes dialogs.
								</p>
							)}
							{[
								["Focus search", "Ctrl / ⌘ K"],
								["Move through results", "↑ ↓"],
								["Open focused result", "Enter"],
								["Clear search or close dialog", "Esc"],
								["Show shortcuts", "?"],
							].map(([name, k]) => (
								<div key={k} className="setting">
									{name}
									<kbd>{k}</kbd>
								</div>
							))}
						</>
					) : modal === "Page preview" ? (
						<>
							<p>
								<BookOpen /> Viewer concept · Sample page only
							</p>
							<b>{selected.name}</b>
							<div className="reader">
								<small>
									PHYSICAL PAGE {selected.page} / {selected.pages}
								</small>
								<h2>{selected.title}</h2>
								<Highlight
									text={selected.text}
									query={view === "Search" ? q : ""}
								/>
							</div>
							<div className="row">
								<button
									disabled={!index}
									onClick={() => pick(siblings[index - 1])}
								>
									<ChevronLeft />
									Previous
								</button>
								Sample pages
								<button
									disabled={index === siblings.length - 1}
									onClick={() => pick(siblings[index + 1])}
								>
									Next
									<ChevronRight />
								</button>
							</div>
						</>
					) : null}
				</section>
			</dialog>
		</div>
	);
}
createRoot(document.getElementById("root")!).render(<App />);

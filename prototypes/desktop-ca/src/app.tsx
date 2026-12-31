import { useState, useRef, useEffect, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import {
	Search,
	Library,
	Settings,
	History,
	Folder,
	FolderPlus,
	Plus,
	RefreshCw,
	Menu,
	ChevronDown,
	ArrowDownWideNarrow,
	X,
	Keyboard,
	Sun,
	Moon,
	Monitor,
	LayoutGrid,
	List,
	FileSearch,
	BookOpen,
	Trash2,
	Check,
	HardDrive,
	Lock,
	CornerDownLeft,
	Clock3,
	ArrowUpDown,
	NotebookText,
} from "lucide-react";
import { docs, folders, find, type Doc } from "./data";
import { Mark, Pdf, Reader } from "./Reader";
import "@fontsource-variable/inter/index.css";
import "./style.css";

const routes = { Search, Library, Recent: History, Settings };
type Route = keyof typeof routes;
const seed = "binary search";
const clamp = (n: number, min: number, max: number) =>
	Math.max(min, Math.min(n, max));
function Cover({ doc }: { doc: Doc }) {
	const id = docs.indexOf(doc);
	return (
		<div className={"cover cover" + id} aria-hidden>
			<b>{doc.name.slice(0, -4)}</b>
			<svg viewBox="0 0 100 72">
				{Array.from(
					{ length: 14 },
					(_, k) =>
						[
							<ellipse cx={22 + k * 4} cy={40} rx={21} ry={32} />,
							<path d={"M0 " + k * 5 + "q40 40 100 -10"} />,
							<rect
								x={k * 4}
								y={k * 3}
								width="45"
								height="40"
								transform="rotate(30 50 35)"
							/>,
							<circle cx="50" cy="36" r={k * 3} />,
						][id],
				).map((x, i) => (
					<g key={i}>{x}</g>
				))}
			</svg>
		</div>
	);
}
function App() {
	const [route, go] = useState<Route>("Search"),
		[theme, setTheme] = useState("Light");
	const [groups, update] = useState(folders),
		[folder, scope] = useState(""),
		[name, filter] = useState(""),
		[sort, order] = useState("Relevance");
	const [input, type] = useState(seed),
		[selected, pick] = useState(docs[0]),
		[delta, turn] = useState<number | null>(null);
	const [drawer, menu] = useState(false),
		[grid, layout] = useState(true),
		[expanded, expand] = useState(false);
	const [modal, show] = useState(""),
		[busy, refresh] = useState(false),
		[last, date] = useState("Today, 10:42 AM");
	const [privateMode, privacy] = useState(false),
		[history, record] = useState([seed, "sorted array", "routing table"]),
		[recent, opened] = useState(docs.slice(0, 3));
	const [auto, automatic] = useState(false);
	const [w, width] = useState(window.innerWidth),
		[left, navWidth] = useState(223),
		[middle, resultsWidth] = useState(424);
	const field = useRef<HTMLInputElement>(null),
		dialog = useRef<HTMLDialogElement>(null),
		list = useRef<HTMLDivElement>(null);
	const narrow = w < 970,
		mobile = w < 745,
		split = route === "Search" && !expanded;
	const sidebar = clamp(left, 192, Math.min(325, w - 720)),
		center = clamp(
			middle,
			324,
			Math.min(680, w - (narrow ? 0 : sidebar) - 380),
		);
	const all = docs.filter((d) => groups.includes(d.folder)),
		visible = all.filter((d) => !folder || d.folder === folder);
	const q = input.trim().normalize("NFC");
	const hits = q
		? visible
				.filter((d) => !name || d.name === name)
				.flatMap((d) => find(d, q) ?? [])
		: [];
	if (sort === "File name")
		hits.sort((a, b) => a.doc.name.localeCompare(b.doc.name));
	if (sort === "Page")
		hits.sort((a, b) => a.doc.page + a.offset - b.doc.page - b.offset);
	const hit = hits.find((h) => h.doc === selected) ?? hits[0];
	const current = split ? hit?.doc : selected;
	const add = (
		<button
			className="primary"
			disabled={busy}
			onClick={() => show("Add folder")}
		>
			<FolderPlus />
			Add folder
		</button>
	);
	const close = () => {
		menu(false);
		show("");
	};
	function reset() {
		filter("");
		scope("");
		turn(null);
	}
	function navigate(r: Route) {
		if (r === "Library" && auto && groups.length) refresh(true);
		go(r);
		reset();
		expand(false);
		close();
	}
	function remember(d: Doc) {
		if (privateMode) return;
		opened((v) => [d, ...v.filter((x) => x !== d)]);
		if (route === "Search" && q)
			record((v) => [q, ...v.filter((x) => x !== q)].slice(0, 8));
	}
	function open(d: Doc, offset = 0, full = true) {
		pick(d);
		turn(offset);
		remember(d);
		expand(full);
	}
	function search(s: string) {
		navigate("Search");
		type(s);
		requestAnimationFrame(() => field.current?.select());
	}
	function setFolder(f: string) {
		scope(f);
		filter("");
		turn(null);
	}
	function resize(side: boolean, n: number) {
		if (side) navWidth(clamp(n, 192, Math.min(325, w - 720)));
		else
			resultsWidth(
				clamp(n, 324, Math.min(680, w - (narrow ? 0 : sidebar) - 380)),
			);
	}
	function handle(side: boolean) {
		const current = side ? sidebar : center;
		return (
			<div
				className="grip"
				role="separator"
				aria-orientation="vertical"
				aria-label={side ? "Resize navigation" : "Resize results"}
				aria-valuenow={current}
				aria-valuemin={side ? 192 : 324}
				aria-valuemax={
					side
						? Math.min(325, w - 720)
						: Math.min(680, w - (narrow ? 0 : sidebar) - 380)
				}
				tabIndex={0}
				onPointerDown={(e) => {
					e.currentTarget.setPointerCapture(e.pointerId);
					e.preventDefault();
				}}
				onPointerMove={(e) => {
					if (e.currentTarget.hasPointerCapture(e.pointerId))
						resize(side, e.clientX - (side || narrow ? 0 : sidebar));
				}}
				onDoubleClick={() => resize(side, side ? 223 : 424)}
				onKeyDown={(e) => {
					if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
						e.preventDefault();
						resize(side, current + (e.key === "ArrowRight" ? 12 : -12));
					}
				}}
			/>
		);
	}
	useLayoutEffect(() => {
		const f = () => width(window.innerWidth);
		window.addEventListener("resize", f);
		return () => window.removeEventListener("resize", f);
	}, []);
	useEffect(() => {
		if (modal) dialog.current?.showModal();
		else dialog.current?.close();
	}, [modal]);
	useEffect(() => {
		if (!busy) return;
		const t = setTimeout(() => {
			refresh(false);
			date(
				"Today, " +
					new Date().toLocaleTimeString("en-US", {
						hour: "numeric",
						minute: "2-digit",
					}),
			);
		}, 1600);
		return () => clearTimeout(t);
	}, [busy]);
	useEffect(() => {
		const key = (e: KeyboardEvent) => {
			if (modal) return;
			if (e.key === "Escape") {
				if (drawer) menu(false);
				else if (expanded) expand(false);
				else if (document.activeElement === field.current) type("");
				return;
			}
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				if (split) {
					menu(false);
					field.current?.select();
				} else search(input);
				return;
			}
			if (e.key === "?" && e.target !== field.current)
				show("Keyboard shortcuts");
			if (expanded && ["ArrowLeft", "ArrowRight"].includes(e.key)) {
				turn((t) => clamp((t ?? 0) + (e.key === "ArrowRight" ? 1 : -1), -1, 1));
			}
		};
		window.addEventListener("keydown", key);
		return () => window.removeEventListener("keydown", key);
	});
	const chooseFolder = (
		<label className="select">
			<Folder />
			{folder || "All folders"}
			<ChevronDown />
			<select
				aria-label="Folder filter"
				value={folder}
				onChange={(e) => setFolder(e.target.value)}
			>
				<option value="">All folders</option>
				{groups.map((f) => (
					<option key={f}>{f}</option>
				))}
			</select>
		</label>
	);
	const empty = (
		<div className="empty">
			<FolderPlus />
			<h3>No folders yet</h3>
			<p>Choose a sample folder to start exploring.</p>
			{add}
		</div>
	);
	const menuBtn = narrow && (
		<button title="Show navigation" onClick={() => menu(true)}>
			<Menu />
		</button>
	);
	const nav = (r: Route) => {
		const Icon = routes[r];
		return (
			<button
				className={
					r === route && (route !== "Library" || !folder) ? "active" : ""
				}
				onClick={() => navigate(r)}
			>
				<Icon />
				{r}
				{r === "Search" && <kbd>Ctrl K</kbd>}
			</button>
		);
	};
	const refreshBtn = (
		<button
			disabled={busy || !groups.length}
			title="Refresh sample index"
			onClick={() => refresh(true)}
		>
			<RefreshCw className={busy ? "spin" : ""} />
			{busy ? "Refreshing…" : "Refresh"}
		</button>
	);
	return (
		<div className="app" data-theme={theme}>
			{drawer && narrow && !expanded && (
				<button
					className="shade"
					aria-label="Close navigation"
					onClick={close}
				/>
			)}
			{!expanded && (!narrow || drawer) && (
				<aside style={{ width: narrow ? 238 : sidebar }}>
					<div className="brand">
						<svg viewBox="0 0 36 36" fill="currentColor">
							<path d="M3 8 29 2v6L3 14zM9 17l24-6v6L9 23zM9 26l16-4v6L9 32z" />
						</svg>
						Tracefolio
						{narrow && (
							<button title="Close menu" onClick={close}>
								<X />
							</button>
						)}
					</div>
					{nav("Search")}
					{nav("Library")}
					{nav("Recent")}
					<div className="label">Folders</div>
					<div className="folders">
						{groups.map((g, i) => (
							<button
								className={folder === g ? "chosen" : ""}
								key={g}
								onClick={() => {
									navigate("Library");
									setFolder(g);
								}}
							>
								<Folder
									style={{
										color:
											["#538672", "#be8944", "#75889f"][folders.indexOf(g)] ??
											"#878473",
									}}
									fill="currentColor"
									fillOpacity=".18"
								/>
								<span>{g}</span>
								<small>{all.filter((d) => d.folder === g).length}</small>
							</button>
						))}
						<button disabled={busy} onClick={() => show("Add folder")}>
							<Plus />
							Add folder
						</button>
					</div>
					<div className="bottom">
						{nav("Settings")}
						<div className="index">
							<i />
							{busy
								? "Indexing…"
								: groups.length
									? "Index up to date"
									: "Empty library"}
							<button
								disabled={busy || !groups.length}
								title="Refresh sample index"
								onClick={() => refresh(true)}
							>
								<RefreshCw className={busy ? "spin" : ""} />
							</button>
						</div>
						<small className="proto">Prototype · Sample data</small>
					</div>
					{!narrow && handle(true)}
				</aside>
			)}
			{split && (
				<main
					inert={drawer && narrow}
					className="search"
					style={{ width: mobile ? "100%" : center }}
				>
					<div className="bar">
						{menuBtn}
						<h2>Search</h2>
						<button
							title="Keyboard shortcuts"
							className="push"
							onClick={() => show("Keyboard shortcuts")}
						>
							<Keyboard />
						</button>
					</div>
					{!groups.length ? (
						empty
					) : (
						<>
							<div className="field">
								<Search />
								<input
									aria-label="Search documents"
									ref={field}
									placeholder="Search your documents"
									value={input}
									onChange={(e) => {
										type(e.target.value);
										turn(null);
										pick(docs[0]);
									}}
									onKeyDown={(e) => {
										if (hit && e.key === "ArrowDown") {
											e.preventDefault();
											list.current?.querySelector("button")?.focus();
										}
										if (hit && e.key === "Enter") open(hit.doc, hit.offset);
									}}
								/>
								{input && (
									<button
										title="Clear search"
										onClick={() => {
											type("");
											field.current?.focus();
										}}
									>
										<X />
									</button>
								)}
							</div>
							<div className="filters">
								{chooseFolder}
								<label className="select">
									<NotebookText />
									<span>{name || "All documents"}</span>
									<ChevronDown />
									<select
										aria-label="Document filter"
										value={name}
										onChange={(e) => {
											filter(e.target.value);
											turn(null);
										}}
									>
										<option value="">All documents</option>
										{visible.map((d) => (
											<option key={d.name}>{d.name}</option>
										))}
									</select>
								</label>
							</div>
							<div className="summary">
								<span aria-live="polite">
									{busy
										? "Refreshing sample…"
										: !q
											? "Suggested searches"
											: hits.length +
												" result" +
												(hits.length === 1 ? "" : "s")}
								</span>
								<label className="select">
									<ArrowDownWideNarrow />
									{sort}
									<ChevronDown />
									<select
										aria-label="Sort results"
										value={sort}
										onChange={(e) => order(e.target.value)}
									>
										{["Relevance", "File name", "Page"].map((o) => (
											<option key={o}>{o}</option>
										))}
									</select>
								</label>
							</div>
							<div className="results scroll" ref={list}>
								{!q ? (
									[seed, "sorted array", "routing table"].map((s) => (
										<button key={s} onClick={() => search(s)}>
											<Search />
											{s}
										</button>
									))
								) : !hits.length ? (
									<div className="empty">
										<FileSearch />
										<h3>{busy ? "No matches yet" : "No matches found"}</h3>
										<p>
											Check capitalization or try another phrase in the sample
											pages.
										</p>
										<button className="outline" onClick={() => search(seed)}>
											Reset search
										</button>
									</div>
								) : (
									hits.map((h, i) => (
										<button
											key={h.doc.name}
											className={"hit " + (hit === h ? "selected" : "")}
											aria-pressed={hit === h}
											onClick={() => open(h.doc, h.offset, mobile)}
											onKeyDown={(e) => {
												if (e.key === "Enter") {
													e.preventDefault();
													open(h.doc, h.offset);
												}
												if (["ArrowUp", "ArrowDown"].includes(e.key)) {
													e.preventDefault();
													const j = i + (e.key === "ArrowDown" ? 1 : -1);
													if (j < 0) field.current?.focus();
													else if (hits[j]) {
														(list.current?.children[j] as HTMLElement).focus();
														pick(hits[j].doc);
														turn(hits[j].offset);
													}
												}
											}}
										>
											<div className="filename">
												<Pdf />
												<strong>{h.doc.name}</strong>
												<small>Page {h.doc.page + h.offset}</small>
											</div>
											<div className="path">
												<Folder />
												{h.doc.folder}
											</div>
											<p>
												<Mark s={h.excerpt} q={q} />
											</p>
										</button>
									))
								)}
							</div>
							<div className="hints">
								{mobile ? (
									"Prototype · Sample data"
								) : (
									<>
										<ArrowUpDown /> Navigate <CornerDownLeft /> Open page
									</>
								)}
							</div>
						</>
					)}
					{!mobile && handle(false)}
				</main>
			)}
			{(expanded || (split && !mobile)) && (
				<div
					inert={drawer && narrow && !expanded}
					className={"preview " + (expanded ? "wide" : "")}
				>
					{current ? (
						<Reader
							key={current.name}
							doc={current}
							q={route === "Search" ? q : ""}
							offset={
								expanded
									? (delta ?? 0)
									: current === selected && delta !== null
										? delta
										: (hit?.offset ?? 0)
							}
							turn={(n) => {
								pick(current);
								turn(n);
							}}
							expanded={expanded}
							expand={() => {
								if (expanded) expand(false);
								else
									open(
										current,
										current === selected && delta !== null
											? delta
											: (hit?.offset ?? 0),
									);
							}}
						/>
					) : (
						<div className="empty">
							<BookOpen />
							<h3>Document preview</h3>
							<p>Select a result to see its sample page here.</p>
						</div>
					)}
				</div>
			)}

			{!split && !expanded && (
				<main className="workspace scroll" inert={drawer && narrow}>
					<div className="bar">
						{menuBtn}
						<h2>{route}</h2>
						<small className="push">Prototype · Sample data</small>
					</div>
					<div className="inner">
						{route === "Library" ? (
							groups.length ? (
								<>
									<div className="actions">
										{chooseFolder}
										<div className="push" />
										{refreshBtn}
										{add}
									</div>
									<div className="actions">
										<span>{visible.length} documents</span>
										<button
											className="push"
											title="Grid view"
											aria-pressed={grid}
											onClick={() => layout(true)}
										>
											<LayoutGrid />
										</button>
										<button
											title="List view"
											aria-pressed={!grid}
											onClick={() => layout(false)}
										>
											<List />
										</button>
									</div>
									{!visible.length ? (
										<div className="empty">
											<Folder />
											This sample folder is empty.
											<button onClick={() => scope("")}>
												Show all folders
											</button>
										</div>
									) : (
										<div className={grid ? "grid" : "rows"}>
											{visible.map((d) => (
												<button key={d.name} onClick={() => open(d)}>
													<Cover doc={d} />
													<strong>{d.name}</strong>
													<small>{d.count} pages</small>
													<small>
														<i />
														{busy ? "Indexing…" : "Indexed"}
													</small>
												</button>
											))}
										</div>
									)}
									<p>Last simulated refresh · {last}</p>
								</>
							) : (
								empty
							)
						) : route === "Recent" ? (
							<>
								<div className="actions">
									<h3>Recent searches</h3>
									<button
										className="push"
										onClick={() => {
											record([]);
											opened([]);
										}}
									>
										Clear history
									</button>
								</div>
								{!history.length && <p>No recent searches.</p>}
								{history.map((s) => (
									<button key={s} className="entry" onClick={() => search(s)}>
										<Clock3 />
										{s}
									</button>
								))}
								<h3>Recently opened</h3>
								{!recent.length && <p>No recent documents.</p>}
								{recent.map((d) => (
									<button
										key={d.name}
										className="entry"
										onClick={() => open(d)}
									>
										<Pdf />
										{d.name}
										<small className="push">{d.folder}</small>
									</button>
								))}
							</>
						) : (
							<>
								<h3>Appearance</h3>
								<div className="themes">
									{["Light", "Dark", "System"].map((s, i) => {
										const Icon = [Sun, Moon, Monitor][i];
										return (
											<button
												key={s}
												aria-pressed={s === theme}
												onClick={() => setTheme(s)}
											>
												<Icon />
												{s}
												{s === theme && <Check />}
											</button>
										);
									})}
								</div>
								<div className="actions">
									<h3>Library locations</h3>
									<div className="push" />
									{add}
								</div>
								{groups.map((g) => (
									<div className="pair" key={g}>
										<Folder />
										Sample library / {g}
										<button
											className="push"
											title={"Remove " + g}
											disabled={busy}
											onClick={() => {
												update(groups.filter((x) => x !== g));
												opened(recent.filter((x) => x.folder !== g));
												reset();
											}}
										>
											<Trash2 />
										</button>
									</div>
								))}
								<div className="actions">
									<button
										disabled={busy}
										onClick={() => {
											update([]);
											opened([]);
											record([]);
											reset();
										}}
									>
										Empty sample library
									</button>
									<button
										disabled={busy}
										onClick={() => {
											update(folders);
											reset();
											refresh(true);
										}}
									>
										Restore samples
									</button>
								</div>
								<h3>
									<HardDrive />
									Indexing
								</h3>
								<div className="pair">
									Last sample refresh · {last}
									<div className="push" />
									{refreshBtn}
								</div>
								<label className="pair">
									Simulate a refresh when opening Library
									<input
										type="checkbox"
										checked={auto}
										onChange={() => automatic(!auto)}
									/>
								</label>
								<h3>
									<Lock />
									Privacy
								</h3>
								<label className="pair">
									Pause recent activity
									<input
										type="checkbox"
										checked={privateMode}
										onChange={() => privacy(!privateMode)}
									/>
								</label>
								<p>
									No files are read. All changes stay in this tab and reset on
									reload.
								</p>
							</>
						)}
					</div>
				</main>
			)}
			<dialog aria-label={modal} ref={dialog} onCancel={close}>
				<div className="actions">
					<h2>{modal}</h2>
					<button title="Close" className="push" onClick={close}>
						<X />
					</button>
				</div>
				{modal === "Add folder" ? (
					<>
						<p>Choose a sample location. Your device stays untouched.</p>
						{[...folders, "Reading List", "Projects"].map((g) => (
							<button
								className="entry"
								key={g}
								disabled={groups.includes(g)}
								onClick={() => {
									update([...groups, g]);
									navigate("Library");
									setFolder(g);
									refresh(true);
								}}
							>
								<Folder />
								{g}
								<small className="push">
									{groups.includes(g)
										? "Added"
										: docs.filter((d) => d.folder === g).length + " PDFs"}
								</small>
							</button>
						))}
					</>
				) : (
					[
						"Ctrl / ⌘ K|Focus search",
						"↑ ↓|Navigate results",
						"Enter|Open page",
						"← →|Turn sample pages in viewer",
						"Esc|Return or clear search",
						"?|Show shortcuts",
					].map((s) => (
						<div className="pair" key={s}>
							{s.split("|")[1]}
							<kbd>{s.split("|")[0]}</kbd>
						</div>
					))
				)}
			</dialog>
		</div>
	);
}
createRoot(document.getElementById("root")!).render(<App />);

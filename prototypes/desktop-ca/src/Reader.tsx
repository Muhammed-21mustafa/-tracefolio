import { useState } from "react";
import {
	ChevronLeft,
	ChevronRight,
	Minus,
	Plus,
	Maximize2,
	Minimize2,
	ArrowLeft,
	Info,
	BookOpen,
	ScanLine,
} from "lucide-react";
import { content, type Doc } from "./data";
export function Mark({ s, q }: { s: string; q: string }) {
	if (!q) return <>{s}</>;
	return (
		<>
			{s.split(q).map((part, i) => (
				<span key={i}>
					{i > 0 && <mark>{q}</mark>}
					{part}
				</span>
			))}
		</>
	);
}
export function Pdf() {
	return (
		<svg className="pdf" viewBox="0 0 28 32" aria-hidden>
			<path
				fill="#fffaf6"
				stroke="#cd6657"
				strokeWidth="1.4"
				d="M5 2h12l7 7v20H5z"
			/>
			<path fill="none" stroke="#cd6657" strokeWidth="1.4" d="M17 2v8h7" />
			<rect y="14" width="26" height="12" rx="2" fill="#bd5144" />
			<text
				x="13"
				y="23"
				textAnchor="middle"
				fill="white"
				fontSize="9"
				fontWeight="740"
			>
				PDF
			</text>
		</svg>
	);
}
function Diagram() {
	return (
		<figure aria-label="Three comparisons to find 23">
			{[4, 6, 5].map((mid, i) => (
				<div className="array" key={mid}>
					<small>Step {i + 1}</small>
					{[2, 5, 8, 12, 16, 23, 38, 56, 72].map((v, k) => (
						<div
							key={v}
							className={
								k === mid
									? "mid"
									: k < [0, 5, 5][i] || k > [8, 8, 5][i]
										? "out"
										: ""
							}
						>
							{v}
						</div>
					))}
				</div>
			))}
			<figcaption>
				<b>Figure 1.</b> Finding the value 23 in a sorted array.
			</figcaption>
		</figure>
	);
}
type Props = {
	doc: Doc;
	q: string;
	offset: number;
	turn: (n: number) => void;
	expanded: boolean;
	expand: () => void;
};
export function Reader({ doc: d, q, offset, turn, expanded, expand }: Props) {
	const [details, tab] = useState(false),
		[zoom, set] = useState(100);
	const { title, text, intro, after } = content(d, offset);
	const page = d.page + offset;
	return (
		<section className="reader" aria-label="Document preview">
			<div className="bar">
				{expanded && (
					<button title="Back" onClick={expand}>
						<ArrowLeft />
					</button>
				)}
				<Pdf />
				<strong>{d.name}</strong>
				{!expanded && (
					<button
						className="push openPage"
						title="Expand viewer"
						onClick={expand}
					>
						Open <Maximize2 />
					</button>
				)}
				{expanded && (
					<button className="push" title="Exit viewer" onClick={expand}>
						<Minimize2 />
					</button>
				)}
			</div>
			<div className="tools">
				<button aria-pressed={!details} onClick={() => tab(false)}>
					Source
				</button>
				<button aria-pressed={details} onClick={() => tab(true)}>
					Details
				</button>
				{!details && (
					<>
						<div className="pages">
							<button
								title="Previous sample page"
								disabled={offset === -1}
								onClick={() => turn(offset - 1)}
							>
								<ChevronLeft />
							</button>
							<span>{page}</span> / {d.count}
							<button
								title="Next sample page"
								disabled={offset === 1}
								onClick={() => turn(offset + 1)}
							>
								<ChevronRight />
							</button>
						</div>
						<div className="zoom">
							<button
								title="Zoom out"
								disabled={zoom <= 80}
								onClick={() => set(zoom - 10)}
							>
								<Minus />
							</button>
							<button title="Reset zoom" onClick={() => set(100)}>
								{zoom}%
							</button>
							<button
								title="Zoom in"
								disabled={zoom >= 170}
								onClick={() => set(zoom + 10)}
							>
								<Plus />
							</button>
						</div>
					</>
				)}
			</div>
			{details ? (
				<div className="details scroll">
					<ScanLine />
					<h2>Source details</h2>
					{[
						["Document", d.name],
						["Location", "Sample library / " + d.folder],
						["Physical page", page + " of " + d.count],
						["Sample pages", d.page - 1 + " – " + (d.page + 1)],
						["Verification", "Unavailable in prototype"],
					].map(([k, v]) => (
						<div className="pair" key={k}>
							{k}
							<strong>{v}</strong>
						</div>
					))}
					<blockquote>
						<Mark
							s={[text, intro, after, title].find((t) => t.includes(q)) || text}
							q={q}
						/>
					</blockquote>
					<p>
						This page is a fictional layout. No PDF was opened or checked
						against a source file.
					</p>
				</div>
			) : (
				<div className="canvas scroll" key={d.name + page}>
					<div
						className="sheet"
						style={{ width: zoom + "%", maxWidth: zoom * 6.65 + "px" }}
					>
						<article>
							<div className="running">
								{d.chapter}
								<strong>{page}</strong>
							</div>
							<h1>
								{!offset && <em>{d.number}</em>}
								<Mark s={title} q={q} />
							</h1>
							{intro && (
								<p>
									<Mark s={intro} q={q} />
								</p>
							)}
							<p>
								<Mark s={text} q={q} />
							</p>
							{!offset && (
								<>
									{d.folder !== "Networking" && <Diagram />}
									<h3>
										{d.folder === "Networking"
											? "Routing decisions"
											: d.page === 21
												? "Access patterns"
												: "Time complexity"}
									</h3>
									<p>
										<Mark s={after} q={q} />
									</p>
									{d.page !== 21 && d.folder !== "Networking" && (
										<div className="formula">T(n) = T(⌊n / 2⌋) + O(1)</div>
									)}
								</>
							)}
							{!!offset && <small className="end">End of sample excerpt</small>}
						</article>
					</div>
				</div>
			)}
			<div className="footnote">
				{details ? <Info /> : <BookOpen />}Sample page · Source unverified
				{!details && offset !== 0 && (
					<button onClick={() => turn(0)}>Page {d.page}</button>
				)}
			</div>
		</section>
	);
}

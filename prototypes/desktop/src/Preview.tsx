import { type Paper } from "./data";
export function Highlight({ text, query }: { text: string; query: string }) {
	if (!query) return <>{text}</>;
	return (
		<>
			{text.split(query).map((part, i) => (
				<span key={i}>
					{i > 0 && <mark>{query}</mark>}
					{part}
				</span>
			))}
		</>
	);
}
export function Preview({ paper: p, query }: { paper: Paper; query: string }) {
	const variant = p.id % 4;
	return (
		<div className={"paper v" + variant} aria-hidden>
			<small>
				CHAPTER {p.id + 1} / {p.page}
			</small>
			<strong>{p.title}</strong>
			<div className="lines" />
			{variant === 0 ? (
				<div className="cells">
					{[2, 5, 8, 12, 14, 18, 25].map((n) => (
						<b key={n}>{n}</b>
					))}
				</div>
			) : variant === 1 ? (
				<pre>
					{
						"while low ≤ high\n  mid ← (low + high) / 2\n  if A[mid] = key\n    return mid\n  else low ← mid + 1"
					}
				</pre>
			) : variant === 2 ? (
				<svg viewBox="0 0 100 41">
					<path
						d="M50 7L24 21L10 35M24 21L39 35M50 7L76 21L90 35M76 21L61 35"
						stroke="#6d8acd"
						strokeWidth="1.5"
						fill="none"
					/>
					{[
						[50, 7],
						[24, 21],
						[76, 21],
						[10, 35],
						[39, 35],
						[61, 35],
						[90, 35],
					].map(([x, y]) => (
						<circle
							key={x}
							cx={x}
							cy={y}
							r="5"
							fill={x === 24 ? "#f4bc4c" : "#5179c5"}
						/>
					))}
				</svg>
			) : (
				<div className="bars">
					{[34, 42, 64, 71, 47, 86, 94].map((h, i) => (
						<i key={i} style={{ height: h + "%" }} />
					))}
				</div>
			)}
			<p>
				<Highlight text={p.text} query={query} />
			</p>
			<div className="lines" />
		</div>
	);
}

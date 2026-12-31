import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Minus, Plus, ShieldCheck } from "lucide-react";
import type { Hit, Response } from "./protocol";
import "./viewer.css";
export function Viewer({ id, generation, hit }: { id: string; generation: number; hit?: Hit }) {
	const [page, go] = useState(hit?.page ?? 1);
	const [zoom, setZoom] = useState(100);
	const [state, set] = useState<Response>();
	const [count, total] = useState(0);
	useEffect(() => {
		let current = true;
		const match = hit?.page === page ? hit.match : undefined;
		const timer = setTimeout(() => {
			window.tracefolio.page({ id, generation, page, start: match?.start ?? 0, end: match?.end ?? 0 }).then(reply => {
				if (!current) return;
				if (reply.kind === "page") total(reply.count);
				set(reply);
			}).catch(() => { if (current) set({ kind: "error", message: "Page unavailable." }) });
		}, 80);
		return () => { current = false; clearTimeout(timer) };
	}, [id, generation, page, hit]);
	function jump(n: number) {
		if (!Number.isInteger(n) || n === page || n < 1 || n > count) return;
		set(undefined); go(n);
	}
	return <>
		<div className="pdf-pager">
			<button type="button" aria-label="Previous page" disabled={!count || page === 1} onClick={() => jump(page - 1)}><ChevronLeft /></button>
			<input aria-label="Physical page" type="number" min="1" max={count || page} key={page} defaultValue={page} disabled={!count} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur() }} onBlur={e => { jump(e.target.valueAsNumber); e.target.value = String(page) }} />
			<span>/ {count || "…"}</span>
			<button type="button" aria-label="Next page" disabled={page >= count} onClick={() => jump(page + 1)}><ChevronRight /></button>
			{hit && page !== hit.page && <button type="button" onClick={() => jump(hit.page)}>{hit.semantic ? "Passage" : "Match"}</button>}
			<button type="button" className="push" aria-label="Zoom out" disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)}><Minus /></button>
			<button type="button" onClick={() => setZoom(100)} title="Fit width">{zoom}%</button>
			<button type="button" aria-label="Zoom in" disabled={zoom >= 300} onClick={() => setZoom(zoom + 25)}><Plus /></button>
		</div>
		<div className="canvas scroll sheet" key={page}>
			{!state ? <div role="status">Verifying and opening page…</div> : state.kind === "page" ?
				<img onLoad={e => {
					const img = e.currentTarget, area = img.parentElement;
					if (area && state.focus > 0) area.scrollTop = img.clientHeight * state.focus - area.clientHeight * 0.42;
				}} style={{ width: zoom + "%" }} alt={"Physical PDF page " + page} src={"data:image/png;base64," + state.png} /> : <p role="alert">{state.kind === "error" ? state.message : "Page unavailable."}</p>}
		</div>
		{state?.kind === "page" && hit && hit.page === page && !state.marked && (
			<div className="match-strip">
				<small>{hit.semantic ? "Related passage" : "Exact position unavailable · Source excerpt"}</small>
				<bdi>
					{hit.excerpt.slice(Math.max(0, hit.match.start - hit.context.start - 38), hit.match.start - hit.context.start)}
					<mark>{hit.excerpt.slice(hit.match.start - hit.context.start, hit.match.end - hit.context.start)}</mark>
					{hit.excerpt.slice(hit.match.end - hit.context.start, hit.match.end - hit.context.start + 38)}
				</bdi>
			</div>
		)}
		{state?.kind === "page" && <div className="footnote"><ShieldCheck />Source verified{state.marked && (hit?.semantic ? " · Related passage highlighted" : " · Matching text block highlighted")}</div>}
	</>
}

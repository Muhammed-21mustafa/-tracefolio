import { useState } from "react";
import type { Report } from "./review";
import "./impact.css";

type Evidence = Report["changes"][number]["before"];
function Source({ label, item }: { label: string; item: Evidence }) {
	return (
		<section>
			<strong>{label}</strong>
			<div>
				<bdi>
					{item.relativePath.replace(/[\p{Cc}\p{Bidi_Control}]/gu, "�")}
				</bdi>{" "}
				· Page {item.page}
			</div>
			<blockquote>
				<bdi>{item.excerpt}</bdi>
			</blockquote>
			<details>
				<summary>Source details</summary>
				<small>
					UTF-16 [{item.start}, {item.end}) · SHA-256 {item.digest}
				</small>
			</details>
		</section>
	);
}

export function Impact({ report, back }: { report: Report; back: () => void }) {
	const [decisions, set] = useState<Record<string, string>>({});
	const { changes, checked, other, warnings } = report;
	return (
		<div className="scroll impact">
			<button type="button" onClick={back}>
				← Back to selection
			</button>
			<h2>
				{changes.length
					? changes.length +
						" possible " +
						(changes.length === 1 ? "change" : "changes")
					: "No clear sentence pairs found"}
			</h2>
			<p>
				Suggests edits from similar sentence openings or endings. Checks other
				PDFs for repeated previous wording, ignoring whitespace and Unicode
				normalization differences. Paraphrases, additions and deletions can be
				missed.
			</p>
			{warnings.map((w) => (
				<div className="notice" key={w}>
					Incomplete · {w}
				</div>
			))}
			{changes.length > 0 && (
				<p>
					{checked} of {other} other documents checked · First occurrence per
					document · SHA-256 checked during review. Decisions last until you
					leave this report.
				</p>
			)}
			{changes.map(({ before, after, references }, i) => (
				<article key={before.page + "-" + before.start}>
					<div className="pair">
						<Source label="Previous" item={before} />
						<Source label="Updated" item={after} />
					</div>
					<h3>
						{references.length
							? "Previous wording found elsewhere"
							: "No repeated wording found in checked documents"}
					</h3>
					{references.map((item, j) => {
						const k = i + ":" + j;
						return (
							<div className="reference" key={k}>
								<Source label="Check applicability" item={item} />
								<div className="choices">
									{["Needs update", "Dismiss", "Unsure"].map((option) => (
										<button
											type="button"
											key={option}
											aria-pressed={decisions[k] === option}
											onClick={() => set({ ...decisions, [k]: option })}
										>
											{option}
										</button>
									))}
								</div>
							</div>
						);
					})}
				</article>
			))}
		</div>
	);
}

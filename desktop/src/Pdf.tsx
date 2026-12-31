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

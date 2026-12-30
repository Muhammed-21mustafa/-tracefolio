import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { getDocument, Util, type PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { readSource, readPdfCandidate, type rootIdentity } from "../../src/files/read-pdf";
import type { openRootIndexReadOnly } from "../../src/index/storage";
import { failure, type Page, type Response } from "./protocol";
const assets = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
type Reader = Awaited<ReturnType<typeof openRootIndexReadOnly>>;

// Highlight the whole PDF.js text block for context. The Source tab keeps the exact range.
type Box = [number, number, number, number];

async function locate(page: PDFPageProxy, viewport: number[], text: string, req: Page) {
	const { items } = await page.getTextContent({ disableNormalization: true });
	const boxes: Box[] = [];
	let line: Box | undefined;
	let matched = false;
	let original = "";
	for (const item of items) {
		if (!("str" in item)) continue;
		const start = original.length;
		original += item.str;
		if (item.str.trim()) {
			const hit = start < req.end && original.length > req.start;
			const [a, b, c, d, x, y] = Util.transform(viewport, item.transform) as [number, number, number, number, number, number];
			if (item.dir !== "ltr" || !(a > 0 && d < 0 && Math.abs(b) < 0.01 && Math.abs(c) < 0.01 && item.width > 0)) {
				if (hit) return;
				line = undefined;
			} else {
				const width = item.width * Math.abs(viewport[0] ?? 0);
				// Join words on a shared baseline, stopping at column gaps or a new line.
				const gap: number = line ? x - line[0] - line[2] : Infinity;
				if (line && Math.abs(line[1] - (y + d)) < 1 && gap >= -1 && gap <= -d * 0.85) {
					line[2] = Math.max(line[2], x + width - line[0]);
				} else {
					line = [x, y + d, width, -d * 1.25];
					matched = false;
				}
				if (hit && !matched) {
					boxes.push(line);
					matched = true;
				}
			}
		}
		if (item.hasEOL) {
			original += "\n";
			line = undefined;
		}
	}
	if (original === text && req.end <= text.length) return boxes;
}

export async function renderPage(db: Reader, identity: Awaited<ReturnType<typeof rootIdentity>>, req: Page): Promise<Response> {
	const doc = db.viewerDocument(req.id);
	if (!doc.digest || !doc.pageCount || req.page > doc.pageCount) return failure("Page unavailable in this index.");
	const source = await readSource(readPdfCandidate, db.root, identity, doc);
	if (!("contentDigest" in source) || source.contentDigest !== doc.digest) return failure("Source changed or unavailable. Refresh the index.");
	const task = getDocument({
		data: source.bytes, verbosity: 0, stopAtErrors: true, useSystemFonts: false, useWorkerFetch: false,
		cMapUrl: join(assets, "cmaps") + "/", standardFontDataUrl: join(assets, "standard_fonts") + "/", wasmUrl: join(assets, "wasm") + "/", iccUrl: join(assets, "iccs") + "/"
	});
	try {
		const file = await task.promise;
		if (file.numPages !== doc.pageCount) return failure("Page count changed. Refresh the index.");
		const page = await file.getPage(req.page);
		const base = page.getViewport({ scale: 1 });
		const scale = Math.min(1800 / base.width, 2400 / base.height);
		if (!Number.isFinite(scale) || scale <= 0) return failure("Invalid page dimensions.");
		const viewport = page.getViewport({ scale });
		const width = Math.ceil(viewport.width), height = Math.ceil(viewport.height);
		if (!(width >= 1 && width <= 1801 && height >= 1 && height <= 2401)) return failure("Invalid page size.");
		type Surface = { canvas: HTMLCanvasElement & { toBuffer: (format: string) => Buffer }; context: CanvasRenderingContext2D };
		const factory = file.canvasFactory as { create: (w: number, h: number) => Surface; destroy: (s: Surface) => void };
		const surface = factory.create(width, height);
		try {
			const { canvas, context } = surface;
			await page.render({ canvas, canvasContext: context, viewport }).promise;
			let marked = false, focus = 0;
			if (req.end > req.start) {
				const ref = db.reviewPages(req.id)[req.page - 1];
				if (ref?.text) {
					const row = db.evidencePage(req.generation, ref.pageId);
					if (row.documentId !== doc.documentId || row.digest !== doc.digest || row.page !== req.page) throw Error("Source mismatch");
					const boxes = await locate(page, viewport.transform, row.displayText, req) ?? [];
					const anchor = boxes[0];
					context.fillStyle = "rgba(255,198,0,0.33)";
					for (const box of boxes) context.fillRect(...box);
					marked = boxes.length > 0;
					if (anchor) focus = Math.max(0, Math.min(1, anchor[1] / height));
				}
			}
			const image = canvas.toBuffer("image/png");
			if (image.length > 18 * 1024 * 1024) return failure("Page image too large.");
			return { kind: "page", png: image.toString("base64"), count: file.numPages, marked, focus };
		} finally { factory.destroy(surface) }
	} finally { await task.destroy() }
}

import test from "node:test";
import assert from "node:assert/strict";
import {
	readFile,
	writeFile,
	cp,
	mkdtemp,
	realpath,
	rm,
	appendFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { EventEmitter } from "node:events";
import { pagePassages, surroundingPassages } from "../../dist/search/passages.js";
import protocol from "../dist/protocol.cjs";

test("page passages preserve source text, Unicode and matches across boundaries", () => {
	const source = { documentId: "doc", page: 15, digest: "abc" };
	const prefix = "Bir cümle. ".repeat(33) + "\n\n";
	const text = prefix + "x".repeat(599) + "😀" + "e\u0301".repeat(900);
	const parts = [...pagePassages(source, text)];
	assert.equal(parts[0].text, prefix);
	assert.equal(parts.map(p => p.text).join(""), text);
	for (const p of parts) {
		assert.ok(p.text.length <= 600 && p.text.isWellFormed());
		assert.equal(p.text, text.slice(p.start, p.end));
		assert.ok(!p.text.startsWith("\u0301"));
	}
	const match = { start: prefix.length + 595, end: prefix.length + 603 };
	const around = surroundingPassages(source, text, match);
	assert.equal(around.length, 3);
	assert.ok(around[1].start <= match.start && around[1].end >= match.end);
	assert.deepEqual([...pagePassages(source, "")], []);
});
import controller from "../dist/controller.cjs";
const { validArgs, validRequest, validSender, address } = protocol;
const entry = fileURLToPath(new URL("../dist/core.mjs", import.meta.url));
test("deny foreign frames, unknown channels and renderer-supplied paths", () => {
	assert.ok(validSender(true, true, address));
	for (const input of [
		[false, true, address],
		[true, false, address],
		[true, true, address + "?q"],
		[true, true, "https://desktop/index.html"],
	])
		assert.equal(validSender(...input), false);
	assert.ok(validArgs("search", ["timeoutMs"]));
	const find = {query:"memory", flexible:false, folder:"", name:"", semantic:true};
	assert.ok(validArgs("find", [find]));
	assert.equal(validArgs("find", [{...find,semantic:"yes"}]),false);
	assert.equal(validArgs("find", [{...find,model:"remote"}]),false);
	assert.ok(validArgs("choose", []));
	assert.equal(validArgs("page", [{ id: "../other", generation: 1, page: 1, start: 0, end: 1 }]), false);
	assert.equal(validArgs("find", [{ query: "C", name: "", folder: "", flexible: true, path: "other" }]), false);
	const ids = ["a".repeat(64), "b".repeat(64)];
	assert.ok(validArgs("review", [...ids, 1]));
	for (const invalid of [
		[...ids, 0],
		[ids[0], ids[0], 1],
		["../a", ids[1], 1],
		[...ids, 1, "path"],
	])
		assert.equal(validArgs("review", invalid), false);
	assert.ok(validArgs("list", [0]));
	for (const bad of [-1, 0.5, "/tmp", NaN, Infinity, 2 ** 40]) {
		assert.equal(validArgs("list", [bad]), false);
		assert.equal(validRequest({ op: "list", offset: bad }), false);
	}
	assert.equal(validRequest({ op: "list", offset: 0, path: "other" }), false);
	for (const [op, args] of [
		["choose", ["/etc"]],
		["refresh", [{ root: "x" }]],
		["select", []],
		["search", ["a", "x"]],
		["search", [null]],
		["search", ["a".repeat(513)]],
		["search", ["\0"]],
		["search", [{}]],
	])
		assert.equal(validArgs(op, args), false);
	for (const req of [
		{ op: "refresh", path: "other" },
		{ op: "search", query: "ok", root: "other" },
		{ op: "select", path: 42 },
		{ op: "exec" },
		null,
	])
		assert.equal(validRequest(req), false);
});
test("real fork, explicit grant, CLI parity, shutdown, restart, stale sources and crash", async (t) => {
	const key =
		process.platform === "win32"
			? "LOCALAPPDATA"
			: process.platform === "darwin"
				? "HOME"
				: "XDG_DATA_HOME";
	const old = process.env[key];
	// macOS temporary paths can start at /var, a symlink to /private/var.
	// Resolve only the test fixture, never a folder supplied by a user.
	const temporary = await mkdtemp(
		join(process.platform === "win32" ? old : tmpdir(), "tracefolio-desktop-"),
	);
	const base = await realpath(temporary);
	t.diagnostic("Temporary directory required canonicalization: " + (temporary !== base));
	process.env[key] = base;
	const events = new EventEmitter();
	const create = () =>
		new controller.Core(process.execPath, entry, () => events.emit("lost"));
	let core = create();
	t.after(async () => {
		await core.stop();
		if (old === undefined) delete process.env[key];
		else process.env[key] = old;
		await rm(base, { recursive: true, force: true });
	});
	const path = join(base, "Ders Notları");
	await cp(new URL("../../test/fixtures/trace/", import.meta.url), path, {
		recursive: true,
	});
	const select = () => core.invoke({ op: "select", path });
	const search = () => core.invoke({ op: "search", query: "timeoutMs" });
	assert.equal((await search()).kind, "error");
	const initial = await select();
	assert.equal(initial.kind, "library", initial.message);
	assert.equal(initial.library.generation, 0);
	assert.equal(
		(await core.invoke({ op: "refresh" })).library.coverage.complete,
		2,
	);
	const list = (offset = 0) => core.invoke({ op: "list", offset });
	const published = (await list()).library;
	assert.deepEqual(
		published.rows.map((d) => [d.relativePath, d.pageCount, d.status]),
		[
			["A/manual.pdf", 3, "complete"],
			["B/manual.pdf", 2, "complete"],
		],
	);
	assert.equal(published.rows[0].digest, undefined);
	assert.equal((await list(1)).library.rows[0].relativePath, "B/manual.pdf");
	const actual = (await search()).results;
	assert.equal(actual.status, "ok");
	assert.deepEqual(
		actual.hits.map((h) => [h.relativePath, h.page]),
		[
			["A/manual.pdf", 2],
			["A/manual.pdf", 3],
			["B/manual.pdf", 2],
		],
	);
	const cli = execFileSync(
		process.execPath,
		[
			fileURLToPath(new URL("../../dist/cli/main.js", import.meta.url)),
			"search",
			path,
			"timeoutMs",
		],
		{ encoding: "utf8" },
	);
	for (const h of actual.hits) {
		assert.ok(cli.includes(h.relativePath + " | PDF page " + h.page));
		assert.equal(
			h.excerpt.slice(
				h.match.start - h.context.start,
				h.match.end - h.context.start,
			),
			"timeoutMs",
		);
	}
	const find = (query, flexible = true, folder = "", name = "") => core.invoke({ op: "find", value: { query, flexible, folder, name } });
	const hit = actual.hits.find(h => h.relativePath === "A/manual.pdf" && h.page === 2);
	const view = (page, id = hit.documentId) => core.invoke({ op: "page", value: { id, generation: actual.generation, page, ...(page === 2 ? hit.match : { start: 0, end: 0 }) } });
	await t.test("physical pages, verified block, filters and exact mode", async () => {
		const flexible = await find("timeoutms", true, "A", "manual");
		assert.equal(flexible.results.hits.length, 2);
		assert.deepEqual(flexible.results.hits.find(h => h.page === 2).match, hit.match);
		assert.equal((await find("timeoutms", false)).results.status, "no_matches");
		assert.equal((await find("timeoutMs", false, "B")).results.hits.length, 1);
		assert.equal((await find("timeoutMs", true, "", "unknown")).results.status, "no_matches");
		for (const page of [1, 2, 3]) {
			const r = await view(page);
			assert.equal(r.kind, "page", r.message);
			assert.equal(r.count, 3); assert.equal(r.marked, page === 2);
			assert.ok(page === 2 ? r.focus > 0 : r.focus === 0);
			assert.ok(r.png.startsWith("iVBORw0KGgo"));
		}
		assert.equal((await view(4)).kind, "error");
		assert.equal((await view(2, "a".repeat(64))).kind, "error");
	});
	const pid = core.pid;
	await core.stop();
	assert.throws(() => process.kill(pid, 0));
	core = create();
	assert.equal((await list()).kind, "error");
	assert.equal((await select()).library.generation, actual.generation);
	assert.deepEqual((await list()).library, published);
	assert.deepEqual((await search()).results, actual);
	await appendFile(join(path, "A", "manual.pdf"), " ");
	assert.equal((await view(2)).kind, "error");
	const stale = (await search()).results;
	assert.equal(stale.status, "incomplete");
	assert.ok(stale.warnings.includes("unverified_source"));
	assert.deepEqual(
		stale.hits.map((h) => h.relativePath),
		["B/manual.pdf"],
	);
	await rm(join(path, "A", "manual.pdf"));
	await appendFile(join(path, "A", "broken.pdf"), "not a pdf");
	assert.equal(
		(await core.invoke({ op: "refresh" })).library.coverage.failed,
		1,
	);
	const partial = (await list()).library;
	assert.deepEqual(
		partial.rows.map((d) => [d.relativePath, d.status]),
		[
			["A/broken.pdf", "failed"],
			["B/manual.pdf", "complete"],
		],
	);
	assert.ok(partial.rows[0].reason);
	const issues = await core.invoke({ op: "list", offset: 0, issuesOnly: true });
	assert.deepEqual(issues.library.rows, [partial.rows[0]]);
	assert.equal(issues.library.issuesOnly, true);
	assert.equal(validRequest({ op: "list", offset: 0, issuesOnly: "yes" }), false);
	assert.equal(partial.generation, actual.generation + 1);
	await t.test(
		"review compares versions, verifies repeated text and rejects stale evidence",
		async () => {
			const original = await readFile(
				new URL("../../test/fixtures/trace/A/manual.pdf", import.meta.url),
			);
			const updated = Buffer.from(
				original.toString("latin1").replace("30.) Tj", "40.) Tj"),
				"latin1",
			);
			for (const [file, data] of [
				["prev", original],
				["next", updated],
				["copy", original],
				["current", updated],
			])
				await writeFile(join(path, file + ".pdf"), data);
			await core.invoke({ op: "refresh" });
			const lib = (await list()).library;
			const id = (file) =>
				lib.rows.find((d) => d.relativePath === file + ".pdf").documentId;
			const review = (
				previous = "prev",
				next = "next",
				generation = lib.generation,
			) =>
				core.invoke({
					op: "review",
					previous: id(previous),
					updated: id(next),
					generation,
				});
			assert.equal(
				(await review("prev", "next", lib.generation - 1)).kind,
				"error",
			);
			assert.deepEqual((await review("next", "current")).report.changes, []);
			const { report } = await review();
			assert.ok(report.warnings.some((w) => w.includes("failed")));
			assert.equal(report.changes.length, 1);
			const { before, after, references } = report.changes[0];
			assert.equal(before.excerpt, "😀 Ayar: timeoutMs = 30.");
			assert.equal(after.excerpt, "😀 Ayar: timeoutMs = 40.");
			assert.deepEqual(
				[before.page, after.page, before.start, before.end],
				[2, 2, 0, "😀 Ayar: timeoutMs = 30.".length],
			);
			assert.deepEqual(references, [{ ...before, relativePath: "copy.pdf" }]);
			await writeFile(join(path, "copy.pdf"), updated);
			const changed = (await review()).report;
			assert.deepEqual(changed.changes[0].references, []);
			assert.ok(changed.warnings.some((w) => w.includes("changed")));
			await rm(join(path, "prev.pdf"));
			assert.equal((await review()).kind, "error");
		},
	);
	await t.test("continuation, flexible hyphens and technical token boundaries", async () => {
		const pdf = await readFile(new URL("../../test/fixtures/trace/A/manual.pdf", import.meta.url), "latin1");
		const old = "@ Ayar: timeoutMs = 30.";
		for (let i = 0; i < 7; i++)await writeFile(join(path, "sample" + i + ".pdf"), pdf.replace(old, "Virtual-Memory C++ C#".padEnd(old.length)), "latin1");
		await core.invoke({ op: "refresh" });
		const first = await find("virtual  memory", true, "", "sample");
		assert.equal(first.results.hits.length, 5);
		assert.ok(first.more);
		const next = await core.invoke({ op: "next" });
		assert.equal(next.more, false);
		const hits = [...first.results.hits, ...next.results.hits];
		assert.equal(new Set(hits.map(h => h.documentId)).size, 7);
		for (const h of hits) assert.equal(h.excerpt.slice(h.match.start - h.context.start, h.match.end - h.context.start), "Virtual-Memory");
		for (const q of ["C++", "C#"]) assert.equal((await find(q, true, "", "sample")).results.hits.length, 5);
		assert.equal((await find("C", true, "", "sample")).results.hits.length, 0);
		assert.equal((await find("virtual memory", false, "", "sample")).results.hits.length, 0);
	});
	await t.test("viewer highlights matching text blocks in headings, sentences and repeated lines", async () => {
		const base = await readFile(new URL("../../test/fixtures/trace/A/manual.pdf", import.meta.url), "latin1");
		const samples = [
			"[(Shared Library Using ) 20 (Virtual Memory)] TJ",
			"(Virtual memory allows other benefits.) Tj",
			"[(Virtual) -250 (memory) -250 (again)] TJ 0 -25 Td [(Virtual) -250 (memory) -250 (again)] TJ",
			"(Virtual memory appears twice.) Tj 0 -25 Td (Virtual memory appears twice.) Tj",
			"[(Shared Library Using) -250 (Virtual) -250 (Memory)] TJ",
			"[(Virtual) -250 (memory) -250 (allows other benefits.)] TJ"
		];
		for (const [i, content] of samples.entries()) {
			const pdf = base.replace(/BT [^\n]+30\.\) Tj ET\nq [^\n]+/, stream => {
				const replacement = "BT /F 14 Tf 50 700 Td " + content + " ET";
				assert.ok(replacement.length <= stream.length);
				return replacement.padEnd(stream.length);
			});
			assert.notEqual(pdf, base);
			await writeFile(join(path, "layout" + i + ".pdf"), pdf, "latin1");
		}
		await core.invoke({ op: "refresh" });
		const first = await find("virtual memory", true, "", "layout");
		assert.equal(first.more, true);
		const next = await core.invoke({ op: "next" });
		assert.equal(next.more, false);
		const results = first.results;
		const hits = [...results.hits, ...next.results.hits];
		assert.equal(new Set(hits.map(h => h.documentId)).size, samples.length);
		for (const h of hits) {
			const r = await core.invoke({ op: "page", value: {
				id: h.documentId, generation: results.generation, page: h.page, ...h.match
			} });
			assert.equal(r.kind, "page");
			assert.equal(r.marked, true, h.document);
			if (h.document === "layout1.pdf") {
				const whole = await core.invoke({ op: "page", value: {
					id: h.documentId, generation: results.generation, page: h.page,
					start: h.match.start, end: h.match.start + "Virtual memory allows other benefits.".length
				} });
				assert.equal(whole.kind, "page");
				assert.ok(r.png === whole.png, "a partial match must highlight the full text block");
			}
		}
	});
	await t.test("desktop context uses verified physical page text and rejects stale PDFs", async () => {
		const file = join(path, "passages.pdf");
		await cp(new URL("../../test/fixtures/pdf/search-terms.pdf", import.meta.url), file);
		await core.invoke({ op: "refresh" });
		const result = await find("anchor", true, "", "passages");
		assert.equal(result.results.hits.length, 1);
		const [h] = result.results.hits;
		const text = "x".repeat(340) + " anchor " + "y".repeat(340);
		assert.equal(h.page, 15);
		assert.equal(h.excerpt.length, 600);
		assert.equal(h.passages.map(p => p.text).join(""), text);
		for (const part of h.passages) {
			assert.equal(part.page, 15);
			assert.equal(part.documentId, h.documentId);
			assert.equal(part.digest, h.digest);
			assert.equal(part.text, text.slice(part.start, part.end));
		}
		await appendFile(file, " ");
		const staleResult = await find("anchor", true, "", "passages");
		assert.deepEqual(staleResult.results.hits, []);
		assert.ok(staleResult.results.warnings.includes("unverified_source"));
	});
	const dead = once(events, "lost");
	process.kill(core.pid);
	await dead;
	assert.equal((await search()).kind, "error");
	assert.equal((await select()).kind, "library");
});

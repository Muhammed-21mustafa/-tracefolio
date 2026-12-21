import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, rm, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { EventEmitter } from "node:events";
import protocol from "../dist/protocol.cjs";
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
	assert.ok(validArgs("choose", []));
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
	const old = process.env[key],
		base = await mkdtemp(
			join(
				process.platform === "win32" ? old : tmpdir(),
				"tracefolio-desktop-",
			),
		);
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
	assert.equal((await select()).library.generation, 0);
	assert.equal(
		(await core.invoke({ op: "refresh" })).library.coverage.complete,
		2,
	);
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
	const pid = core.pid;
	await core.stop();
	assert.throws(() => process.kill(pid, 0));
	core = create();
	assert.equal((await select()).library.generation, actual.generation);
	assert.deepEqual((await search()).results, actual);
	await appendFile(join(path, "A", "manual.pdf"), " ");
	const stale = (await search()).results;
	assert.equal(stale.status, "incomplete");
	assert.ok(stale.warnings.includes("unverified_source"));
	assert.deepEqual(
		stale.hits.map((h) => h.relativePath),
		["B/manual.pdf"],
	);
	const dead = once(events, "lost");
	process.kill(core.pid);
	await dead;
	assert.equal((await search()).kind, "error");
	assert.equal((await select()).kind, "library");
});

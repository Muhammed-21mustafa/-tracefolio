import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, realpath, cp, mkdir, readFile, writeFile, appendFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import controller from "../dist/controller.cjs";

test("offline multilingual retrieval through the desktop core", async t => {
	const windows = process.platform === "win32";
	const key = windows ? "LOCALAPPDATA" : "HOME";
	const old = process.env[key];
	const models = join(windows ? old : homedir(), "TracefolioModels", "e5-small-761b726");
	const base = await realpath(await mkdtemp(join(windows ? old : tmpdir(), "tracefolio-e5-")));
	const core = new controller.Core(process.execPath, fileURLToPath(new URL("../dist/core.mjs", import.meta.url)), () => {});
	t.after(async () => {
		await core.stop();
		if (old === undefined) delete process.env[key]; else process.env[key] = old;
		await rm(base, { recursive: true, force: true, maxRetries: 3 });
	});
	process.env[key] = base;
	await cp(models, join(base, "TracefolioModels", "e5-small-761b726"), { recursive: true });
	const root = join(base, "books");
	await mkdir(join(root,"notes"), {recursive:true});
	const samples = [
		["Deadlock", "A deadlock occurs when processes each hold a resource and wait forever for another process to release one.", "İki işlem birbirinin elindeki kaynağı beklerse ne olur?"],
		["Memory", "Virtual memory uses disk space to extend available physical RAM.", "Fiziksel bellek yetmediğinde bilgisayar ne kullanır?"],
		["Database", "Database normalization reduces redundant data in relational tables.", "Tablolarda tekrarlanan veriler nasıl azaltılır?"],
		["Routing", "Dijkstra computes the shortest path from a source vertex to other vertices in a graph.", "Graf üzerinde en kısa yol nasıl bulunur?"],
		["Networking", "DNS resolves domain names into IP addresses.", "Bir web sitesinin alan adı nasıl IP adresine çevrilir?"],
		["Compiler", "A compiler translates source code into machine instructions.", "How does a program become instructions the processor can execute?"],
	];
	const template = await readFile(new URL("../../test/fixtures/trace/A/manual.pdf", import.meta.url),"latin1");
	for (const [name, text] of samples) {
		const pdf = template.replace(/BT [^\n]+30\.\) Tj ET\nq [^\n]+/, stream => {
			const replacement = "BT /F 6 Tf 20 700 Td (" + text + ") Tj ET";
			assert.ok(replacement.length <= stream.length);
			return replacement.padEnd(stream.length);
		});
		assert.notEqual(pdf, template);
		await writeFile(join(root,"notes", name + ".pdf"), pdf, "latin1");
	}
	assert.equal((await core.invoke({op:"select",path:root})).kind,"library");
	assert.equal((await core.invoke({op:"refresh"})).library.coverage.complete,samples.length);
	async function find(query, name="", folder="") {
		const r = await core.invoke({op:"find",value:{semantic:true,flexible:false,name,folder,query}});
		assert.equal(r.kind,"results",r.message);
		return r.results;
	}
	let correct = 0;
	for (const [name, text, query] of samples) {
		const start = performance.now();
		const r = await find(query);
		const top = r.hits[0];
		t.diagnostic(name + " -> " + top.document + " p." + top.page + " in " + Math.round(performance.now()-start) + " ms");
		assert.ok(r.hits.length <= 5 && r.hits.every(h=>h.semantic && h.digest.length===64));
		if(top.document === name+".pdf" && top.page===2 && top.excerpt===text) correct++;
	}
	assert.equal(correct, samples.length);
	// The fixture retains the unrelated timeout example on physical page 3.
	const scoped = await find("memory","Memory","notes");
	assert.deepEqual(scoped.hits.map(h => [h.relativePath,h.page]), [
		["notes/Memory.pdf",2], ["notes/Memory.pdf",3],
	]);
	assert.equal(scoped.hits[0].excerpt, samples[1][1]);
	assert.equal((await find("memory","absent","notes")).hits.length,0);
	assert.equal((await find("memory","","other")).hits.length,0);
	await appendFile(join(root,"notes","Memory.pdf"), " ");
	const stale = await find("memory","Memory");
	assert.equal(stale.status,"incomplete");
	assert.ok(stale.warnings.includes("unverified_source"));
	assert.equal(stale.hits.length,0);
	await core.reset();
	await rm(join(base, "TracefolioModels", "e5-small-761b726", "config.json"));
	assert.equal((await core.invoke({op:"select",path:root})).kind,"library");
	const missing = await core.invoke({op:"find",value:{semantic:true,flexible:false,name:"",folder:"",query:"compiler"}});
	assert.equal(missing.kind,"error");
	assert.match(missing.message,/Local E5 model unavailable/);
	assert.equal((await core.invoke({op:"search",query:"compiler"})).results.hits[0].page,2);
});

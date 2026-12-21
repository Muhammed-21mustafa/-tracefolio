import { build } from "esbuild";
import { copyFile } from "node:fs/promises";
for (const entry of ["main", "preload", "core", "protocol", "controller"]) {
	const esm = entry === "core";
	await build({
		entryPoints: ["src/" + entry + ".ts"],
		bundle: true,
		platform: "node",
		target: "node22",
		format: esm ? "esm" : "cjs",
		packages: "external",
		outfile: "dist/" + entry + (esm ? ".mjs" : ".cjs"),
	});
}
await build({
	entryPoints: ["src/app.tsx"],
	bundle: true,
	platform: "browser",
	define: { "process.env.NODE_ENV": '"production"' },
	loader: { ".woff2": "dataurl", ".woff": "dataurl" },
	outfile: "dist/app.js",
});
await copyFile("src/index.html", "dist/index.html");

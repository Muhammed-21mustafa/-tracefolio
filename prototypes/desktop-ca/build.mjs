import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";
const { outputFiles } = await build({
	entryPoints: ["src/app.tsx"],
	bundle: true,
	minify: true,
	write: false,
	outdir: "dist",
	loader: { ".woff2": "dataurl", ".woff": "dataurl" },
});
const asset = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text;
await mkdir("dist", { recursive: true });
await writeFile(
	"dist/index.html",
	`<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'">
<title>Tracefolio · C+A design prototype</title><style>${asset(".css")}</style></head>
<body style="margin:0"><div id="root"></div><script>${asset(".js").replaceAll("</script", "<\\/script")}</script></body></html>`,
);

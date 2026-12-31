import { spawn } from "node:child_process";
import electron from "electron";
import { fileURLToPath } from "node:url";
const [major, minor, patch] = process.versions.node.split(".").map(Number);
if (
	!(
		(major === 22 && (minor > 22 || (minor === 22 && patch >= 1))) ||
		(major === 24 && minor >= 15)
	)
)
	throw Error("Use Node 22.22.1+ or 24.15.0+ in those major lines.");
const env = { ...process.env, TRACEFOLIO_DEV_NODE: process.execPath };
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_OPTIONS;
delete env.NODE_PATH;
const app = spawn(electron, [fileURLToPath(new URL(".", import.meta.url))], {
	stdio: "inherit",
	env,
});
app.on("exit", (code) => {
	process.exitCode = code ?? 1;
});

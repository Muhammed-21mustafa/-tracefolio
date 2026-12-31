import {
	app, safeStorage,
	BrowserWindow,
	dialog,
	ipcMain,
	protocol,
	session,
} from "electron";
import { readFile, writeFile, unlink, lstat, rename } from "node:fs/promises";
import { join } from "node:path";
import { Core } from "./controller";
import {
	address,
	validArgs,
	validSender,
	failure,
	type Response,
} from "./protocol";

protocol.registerSchemesAsPrivileged([
	{ scheme: "tracefolio", privileges: { standard: true, secure: true } },
]);
const assets = new Map([
	[address, ["index.html", "text/html; charset=utf-8"]],
	["tracefolio://desktop/app.js", ["app.js", "text/javascript"]],
	["tracefolio://desktop/app.css", ["app.css", "text/css"]],
]);
const csp =
	"default-src 'none'; script-src 'self'; style-src 'self'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
let core: Core | undefined;
let closing = false;
async function start() {
	const runtime = process.env.TRACEFOLIO_DEV_NODE;
	if (app.isPackaged || !runtime) throw Error("Development launcher required");
	const s = session.defaultSession;
	s.setPermissionRequestHandler((_wc, _permission, callback) =>
		callback(false),
	);
	s.setPermissionCheckHandler(() => false);
	s.on("will-download", (event) => event.preventDefault());
	protocol.handle("tracefolio", async (req) => {
		const asset = assets.get(req.url);
		if (!asset || !asset[0] || !asset[1] || req.method !== "GET")
			return new Response(null, { status: 404 });
		return new Response(
			new Uint8Array(await readFile(join(__dirname, asset[0]))),
			{
				headers: {
					"Content-Type": asset[1],
					"Content-Security-Policy": csp,
					"X-Content-Type-Options": "nosniff",
				},
			},
		);
	});
	const win = new BrowserWindow({
		width: 1360,
		height: 900,
		minWidth: 870,
		minHeight: 590,
		backgroundColor: "#FAF9F6",
		show: false,
		title: "Tracefolio",
		autoHideMenuBar: true,
		webPreferences: {
			preload: join(__dirname, "preload.cjs"),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true,
			webSecurity: true,
			webviewTag: false,
			devTools: false,
		},
	});
	win.removeMenu();
	const wc = win.webContents;
	wc.setWindowOpenHandler(() => ({ action: "deny" }));
	wc.on("will-navigate", (e) => e.preventDefault());
	wc.on("will-attach-webview", (e) => e.preventDefault());
	wc.on("render-process-gone", () => {
		if (!win.isDestroyed()) win.destroy();
	});
	const backend = new Core(runtime, join(__dirname, "core.mjs"), () => {
		if (!wc.isDestroyed()) wc.send("library:lost");
	});
	core = backend;
	let busy = false;
	let canRestore = true;
	const grant = join(app.getPath("userData"), "selected-library.bin");
	async function fingerprint(path: string) {
		const info = await lstat(path, { bigint: true });
		if (!info.isDirectory() || !info.ino) throw Error("Invalid folder");
		return String(info.dev) + ":" + String(info.ino);
	}
	const secure = async () => await safeStorage.isAsyncEncryptionAvailable() && (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text");
	async function forget() {
		try { await unlink(grant) } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e }
	}
	for (const op of ["choose", "refresh", "search", "list", "review", "page", "find", "next", "restore", "forget"]) {
		ipcMain.handle(
			"library:" + op,
			async (event, ...args: unknown[]): Promise<Response> => {
				const frame = event.senderFrame;
				if (
					closing ||
					busy ||
					wc.isDestroyed() ||
					!frame ||
					!validSender(
						event.sender === wc,
						frame === wc.mainFrame,
						frame.url,
					) ||
					!validArgs(op, args)
				)
					return failure("Request rejected.");
				busy = true;
				try {
					if (op === "restore") {
						if (!canRestore) return { kind: "cancel" };
						canRestore = false;
						try {
							if (!(await secure())) return { kind: "cancel" };
							const saved = JSON.parse((await safeStorage.decryptStringAsync(await readFile(grant))).result);
							if (typeof saved.path !== "string" || await fingerprint(saved.path) !== saved.key) throw Error();
							return await backend.invoke({ op: "select", path: saved.path });
						} catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" ? { kind: "cancel" } : failure("Library unavailable. Choose the folder again."); }
					}
					canRestore = false;
					if (op === "forget") {
						await forget();
						await backend.reset();
						return { kind: "cancel" };
					}
					if (op === "page") return await backend.invoke({ op: "page", value: args[0] as import("./protocol").Page });
					if (op === "find") return await backend.invoke({ op: "find", value: args[0] as import("./protocol").Find });
					if (op === "next") return await backend.invoke({ op: "next" });
					if (op === "choose") {
						const result = await dialog.showOpenDialog(win, {
							title: "Choose a PDF folder",
							buttonLabel: "Choose folder",
							properties: [
								"openDirectory",
								"noResolveAliases",
								"dontAddToRecent",
							],
						});
						if (
							result.canceled ||
							result.filePaths.length !== 1 ||
							!result.filePaths[0] ||
							wc.isDestroyed() ||
							frame !== wc.mainFrame ||
							closing
						)
							return { kind: "cancel" };
						const path = result.filePaths[0];
						const key = await fingerprint(path);
						await forget();
						const reply = await backend.invoke({ op: "select", path });
						if (reply.kind === "library") {
							try {
								if (!(await secure()) || await fingerprint(path) !== key) throw Error();
								const tmp = grant + "." + crypto.randomUUID();
								await writeFile(tmp, await safeStorage.encryptStringAsync(JSON.stringify({ path, key })), { mode: 0o600, flag: "wx" });
								await rename(tmp, grant);
							} catch { return { ...reply, temporary: true } }
						}
						return reply;
					}
					return await backend.invoke(
						op === "review"
							? {
								op: "review",
								previous: args[0] as string,
								updated: args[1] as string,
								generation: args[2] as number,
							}
							: op === "search"
								? { op: "search", query: args[0] as string }
								: op === "list"
									? { op: "list", offset: args[0] as number, issuesOnly: args[1] === true }
									: { op: "refresh" },
					);
				} catch {
					return failure(
						"Unable to complete this operation. Choose the folder again.",
					);
				} finally {
					busy = false;
				}
			},
		);
	}
	win.once("ready-to-show", () => win.show());
	await win.loadURL(address);
}
app.on("window-all-closed", () => app.quit());
app.on("before-quit", (event) => {
	if (!core) return;
	event.preventDefault();
	if (closing) return;
	closing = true;
	void core.stop().finally(() => {
		core = undefined;
		app.quit();
	});
});
app
	.whenReady()
	.then(start)
	.catch((e) => {
		console.error("Desktop could not start", e?.code ?? e?.name);
		app.quit();
	});

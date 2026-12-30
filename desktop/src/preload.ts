import { contextBridge, ipcRenderer } from "electron";
import type { Bridge } from "./protocol";
// Serialize renderer actions while the core renders a page.
let tail = Promise.resolve();
function invoke(channel: string, ...args: unknown[]) {
	const task = tail.then(() => ipcRenderer.invoke(channel, ...args));
	tail = task.then(() => undefined, () => undefined);
	return task;
}
const bridge: Bridge = {
	restore: () => invoke("library:restore"),
	forget: () => invoke("library:forget"),
	find: value => invoke("library:find", value),
	next: () => invoke("library:next"),
	page: value => invoke("library:page", value),
	list: (offset, issuesOnly = false) => invoke("library:list", offset, issuesOnly),
	review: (a, b, g) => invoke("library:review", a, b, g),
	choose: () => invoke("library:choose"),
	refresh: () => invoke("library:refresh"),
	search: (query) => invoke("library:search", query),
	onDisconnect(callback) {
		if (typeof callback !== "function") throw new TypeError();
		const notify = () => callback();
		ipcRenderer.on("library:lost", notify);
		return () => {
			ipcRenderer.removeListener("library:lost", notify);
		};
	},
};
contextBridge.exposeInMainWorld("tracefolio", bridge);

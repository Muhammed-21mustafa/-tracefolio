import { contextBridge, ipcRenderer } from "electron";
import type { Bridge } from "./protocol";
const bridge: Bridge = {
	choose: () => ipcRenderer.invoke("library:choose"),
	refresh: () => ipcRenderer.invoke("library:refresh"),
	search: (query) => ipcRenderer.invoke("library:search", query),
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

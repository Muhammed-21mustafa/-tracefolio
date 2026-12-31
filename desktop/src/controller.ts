import { fork, type ChildProcess } from "node:child_process";
import { isAbsolute } from "node:path";
import { failure, unavailable, type Request, type Response } from "./protocol";

export class Core {
	private child: ChildProcess | undefined;
	private pending: ((result: Response) => void) | undefined;
	private stopping = false;
	constructor(
		private runtime: string,
		private entry: string,
		private lost: () => void,
	) {
		if (!isAbsolute(runtime) || !isAbsolute(entry))
			throw Error("Absolute runtime and entry required");
	}
	get pid() {
		return this.child?.pid;
	}
	private start() {
		const env = { ...process.env };
		for (const key of [
			"NODE_OPTIONS",
			"NODE_PATH",
			"ELECTRON_RUN_AS_NODE",
			"TRACEFOLIO_DEV_NODE",
		])
			delete env[key];
		const c = fork(this.entry, [], {
			execPath: this.runtime,
			execArgv: [],
			env,
			stdio: ["ignore", "ignore", "ignore", "ipc"],
		});
		this.child = c;
		const died = () => {
			if (this.child !== c) return;
			this.child = undefined;
			this.pending?.(failure(unavailable));
			this.pending = undefined;
			if (!this.stopping) this.lost();
		};
		c.once("exit", died);
		c.once("error", () => {
			c.kill();
			died();
		});
		c.on("message", (message: unknown) => {
			if (c !== this.child || !this.pending) return;
			if (
				!message ||
				typeof message !== "object" ||
				!("kind" in message) ||
				!["results", "library", "error", "review", "page"].includes(
					String(message.kind),
				)
			) {
				c.kill();
				return;
			}
			const resolve = this.pending;
			this.pending = undefined;
			resolve(message as Response);
		});
		return c;
	}
	async invoke(req: Request): Promise<Response> {
		if (this.pending || this.stopping)
			return failure("Another operation is active.");
		if (!this.child && req.op !== "select") return failure(unavailable);
		const c = this.child ?? this.start();
		return new Promise((resolve) => {
			this.pending = resolve;
			c.send(req, (e) => {
				if (e && this.child === c) c.kill();
			});
		});
	}
	async reset() {
		await this.stop();
		this.stopping = false;
	}
	async stop() {
		this.stopping = true;
		const c = this.child;
		if (!c) return;
		await new Promise<void>((resolve) => {
			const timer = setTimeout(() => c.kill(), 5000);
			c.once("exit", () => {
				clearTimeout(timer);
				resolve();
			});
			if (c.connected) c.disconnect();
		});
	}
}

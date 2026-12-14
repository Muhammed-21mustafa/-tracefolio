import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { isAbsolute, join, posix, relative, sep, win32 } from "node:path";
import { checkedRoot } from "../files/discovery.js";

export function userDataDirectory(platform: NodeJS.Platform = process.platform,
  home = homedir(), env: NodeJS.ProcessEnv = process.env): string {
  if (platform === "win32") {
    const local = env.LOCALAPPDATA;
    if (!local || !/^[a-z]:[\\/]/i.test(local) || local.slice(2).includes(":")
      || local.split(/[\\/]/).includes("..")) throw new Error("Invalid local application data directory");
    return win32.normalize(local);
  }
  if (platform === "linux" && env.XDG_DATA_HOME && posix.isAbsolute(env.XDG_DATA_HOME)) {
    if (env.XDG_DATA_HOME.split("/").includes("..")) throw new Error("Invalid XDG data directory");
    return posix.normalize(env.XDG_DATA_HOME);
  }
  if (!posix.isAbsolute(home) || home.split("/").includes("..")) throw new Error("Invalid home directory");
  if (platform === "linux") return posix.join(home, ".local", "share");
  if (platform === "darwin") return posix.join(home, "Library", "Application Support");
  throw new Error("Unsupported index platform");
}

function contains(parent: string, child: string) {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
}

export function checkSeparation(root: string, store: string) {
  if (contains(root, store) || contains(store, root)) {
    throw new Error("Index storage must be outside the PDF root and separate from it");
  }
}

// Resolving a location never creates a directory. Only the writer may prepare it.
export async function indexLocation(allowedRoot: string) {
  const root = await checkedRoot(allowedRoot);
  const key = createHash("sha256").update(root, "utf8").digest("hex");
  const app = join(userDataDirectory(), process.platform === "linux" ? "tracefolio" : "Tracefolio");
  checkSeparation(root, app);
  return { root, app, path: join(app, "indexes", key, "index.sqlite") };
}

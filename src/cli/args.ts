import { resolve } from "node:path";
import { normalizeText } from "../pdf/normalize-text.js";
import { exactMatch } from "../search/exact-match.js";

type Command = { kind: "help" } | { kind: "version" } | { kind: "index"; root: string }
  | { kind: "search"; root: string; query: string };

export function parseArgs(args: string[]): Command | undefined {
  const [kind, folder, query] = args;
  if (!args.length || (kind === "--help" && args.length === 1)) return { kind: "help" };
  if (kind === "--version" && args.length === 1) return { kind: "version" };
  if (!folder?.trim() || folder.startsWith("-") || folder.includes("\0")) return;

  // Do not let resolve() erase prohibited traversal or turn a drive-relative path into a root.
  const win = process.platform === "win32";
  if (folder.split(win ? /[\\/]/ : "/").includes("..")) return;
  if (win && (/^[\\/]/.test(folder) || (/^[a-z]:/i.test(folder) && !/^[a-z]:[\\/]/i.test(folder)))) return;
  const root = resolve(folder);
  if (kind === "index" && args.length === 2) return { kind, root };
  if (kind !== "search" || args.length !== 3 || !query || query.length > 512 || query.includes("\0")) return;
  const { searchText } = normalizeText(query);
  if (!/[\p{L}\p{N}]/u.test(searchText) || !exactMatch(searchText, searchText)) return;
  return { kind, root, query };
}

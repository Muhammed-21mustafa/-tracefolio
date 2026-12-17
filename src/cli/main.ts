#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "./args.js";
import { reportError } from "./output.js";

const help = `Tracefolio — local PDF search

Usage: tracefolio [--help | --version]
  tracefolio index <folder>           Create or refresh the index
  tracefolio search <folder> <query>  Search the last index without modifying it

Quote paths and phrases containing spaces. Search is case-sensitive.
Run index again after files change. Search returns up to five verified pages.

  tracefolio index "./Technical Documents"
  tracefolio search "./Technical Documents" "HTTP 404"

Exit codes: 0 complete, 1 error, 2 invalid arguments, 3 incomplete.`;

async function run(args: string[]): Promise<number> {
  const command = parseArgs(args);
  if (!command) {
    console.error("Invalid arguments. Use a local folder and a complete search phrase. Run tracefolio --help.");
    return 2;
  }
  switch (command.kind) {
    case "help":
      console.log(help);
      return 0;
    case "version":
      console.log(JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version);
      return 0;
    case "index":
      return (await import("./index-command.js")).indexCommand(command.root);
    case "search":
      return (await import("./search-command.js")).searchCommand(command.root, command.query);
  }
}

process.exitCode = await run(process.argv.slice(2)).catch(reportError);

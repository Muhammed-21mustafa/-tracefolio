#!/usr/bin/env node
import { readFileSync } from "node:fs";

const help = `LocalDoc MCP (CLI foundation)

Usage: localdoc [--help | --version]

  --help      Show this help
  --version   Show the installed package version

Document indexing, search and MCP integration are planned.`;

function run(args: string[]): number {
  if (args.length === 0 || (args.length === 1 && args[0] === "--help")) {
    console.log(help);
    return 0;
  }
  if (args.length === 1 && args[0] === "--version") {
    const manifest = new URL("../../package.json", import.meta.url);
    console.log(JSON.parse(readFileSync(manifest, "utf8")).version);
    return 0;
  }
  console.error("Invalid arguments. Run localdoc --help for usage.");
  return 2;
}

process.exitCode = run(process.argv.slice(2));

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import manifest from "../package.json" with { type: "json" };

const entry = fileURLToPath(new URL("../dist/cli/main.js", import.meta.url));

function run(...args) {
  const result = spawnSync(process.execPath, [entry, ...args], {
    encoding: "utf8",
    timeout: 10000,
  });
  assert.ifError(result.error);
  return result;
}

test("default and explicit help describe supported flags", () => {
  for (const args of [[], ["--help"]]) {
    const result = run(...args);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, "");
    assert.match(result.stdout, /Usage: tracefolio .*--help.*--version/);
  }
});

test("version comes from the package manifest", () => {
  const result = run("--version");
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout.trim(), manifest.version);
});

test("unknown and conflicting arguments fail without echoing input", () => {
  for (const args of [["private.pdf"], ["--help", "--version"], ["--version", "extra"]]) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /--help/);
    assert.doesNotMatch(result.stderr, /private.pdf/);
  }
});

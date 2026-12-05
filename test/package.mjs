import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import manifest from "../package.json" with { type: "json" };

const npm = process.env.npm_execpath;
assert.ok(npm, "Run via npm run test:package");
const temp = mkdtempSync(join(tmpdir(), "LocalDoc test ü "));
const consumer = join(temp, "consumer");
const expected = ["README.md", "dist/cli/main.js", "package.json"];

function runNpm(cwd, ...args) {
  return execFileSync(process.execPath, [npm, ...args], {
    cwd,
    encoding: "utf8",
    timeout: 120000,
  });
}

try {
  let tarball;
  if (process.argv[2]) {
    tarball = resolve(process.argv[2]);
  } else {
    runNpm(process.cwd(), "run", "build");
    for (const flags of [["--dry-run"], []]) {
      const report = runNpm(process.cwd(), "pack", "--ignore-scripts", "--json",
        "--pack-destination", temp, ...flags);
      const [packed] = JSON.parse(report);
      assert.deepEqual(packed.files.map(file => file.path).sort(), expected);
      tarball = join(temp, packed.filename);
    }
  }
  const digest = createHash("sha256").update(readFileSync(tarball)).digest("hex");
  console.log(process.platform, process.arch, process.version, "SHA-256", digest);
  mkdirSync(consumer);
  writeFileSync(join(consumer, "package.json"), '{"private":true}');
  runNpm(consumer, "install", "--offline", "--omit=dev", "--ignore-scripts",
    "--no-audit", "--no-fund", "--cache", join(temp, "cache"), tarball);

  const modules = join(consumer, "node_modules");
  const entry = join(modules, manifest.name, manifest.bin.localdoc);
  const options = { cwd: consumer, encoding: "utf8", timeout: 10000 };
  for (const flag of ["--help", "--version"]) {
    const direct = execFileSync(process.execPath, [entry, flag], options);
    // Only fixed, trusted flags reach cmd.exe. Keep the Unicode path in cwd.
    const installed = process.platform === "win32"
      ? execFileSync("cmd.exe", ["/d", "/c", "node_modules\\.bin\\localdoc.cmd", flag], options)
      : execFileSync(join(modules, ".bin", "localdoc"), [flag], options);
    assert.equal(installed, direct);
    if (flag === "--version") assert.equal(installed.trim(), manifest.version);
    else assert.match(installed, /Usage: localdoc/);
  }
  console.log("Offline installation and both launch methods passed");
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}

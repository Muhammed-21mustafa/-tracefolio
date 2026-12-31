import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import manifest from "../package.json" with { type: "json" };

const npm = process.env.npm_execpath;
assert.ok(npm, "Run via npm run test:package");
const windows = process.platform === "win32";
const key = windows ? "LOCALAPPDATA" : process.platform === "darwin" ? "HOME" : "XDG_DATA_HOME";
const temp = realpathSync(mkdtempSync(join(windows ? process.env[key] : tmpdir(), "Tracefolio test ü ")));
const consumer = join(temp, "consumer");
const expected = ["README.md", "package.json", ...[
  "cli/main", "cli/args", "cli/output", "cli/search-command", "cli/index-command",
  "files/discovery", "files/read-pdf", "pdf/extract-text", "pdf/normalize-text",
  "index/location", "index/refresh", "index/security", "index/storage",
  "search/exact-match", "search/passages", "search/search",
].map(name => `dist/${name}.js`)].sort();

function runNpm(cwd, ...args) {
  return execFileSync(process.execPath, [npm, ...args], {
    cwd, encoding: "utf8", timeout: 180000,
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

  // Resolve production dependencies separately, then install into an empty consumer offline.
  const seed = join(temp, "seed");
  mkdirSync(seed);
  writeFileSync(join(seed, "package.json"), JSON.stringify({private:true, dependencies:manifest.dependencies}));
  runNpm(seed, "install", "--prefer-offline", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund");
  mkdirSync(consumer);
  writeFileSync(join(consumer, "package.json"), '{"private":true}');
  runNpm(consumer, "install", "--offline", "--omit=dev", "--ignore-scripts",
    "--no-audit", "--no-fund", tarball);

  const modules = join(consumer, "node_modules");
  assert.ok(!existsSync(join(modules,"typescript")));
  assert.ok(!existsSync(join(modules,"@biomejs")));
  const entry = join(modules, manifest.name, manifest.bin.tracefolio);
  const options = { cwd: consumer, encoding: "utf8", timeout: 60000,
    env: { ...process.env, [key]:temp, NODE_PATH:"" } };
  // Only trusted constant arguments go through cmd. The cwd itself contains Unicode and spaces.
  function installed(...args) {
    return windows
      ? execFileSync("cmd.exe", ["/d", "/c", "node_modules\\.bin\\tracefolio.cmd", ...args], options)
      : execFileSync(join(modules, ".bin", "tracefolio"), args, options);
  }
  for (const flag of ["--help", "--version"]) {
    const direct = execFileSync(process.execPath, [entry, flag], options);
    assert.equal(installed(flag), direct);
    if (flag === "--version") assert.equal(direct.trim(), manifest.version);
    else assert.match(direct, /Usage: tracefolio/);
  }
  mkdirSync(join(consumer,"books"));
  copyFileSync(new URL("./fixtures/trace/A/manual.pdf", import.meta.url),join(consumer,"books","Örnek belge.pdf"));
  assert.match(installed("index","books"), /Complete: 1/);
  assert.match(installed("index","books"), /Unchanged: 1/);
  const hits = installed("search","books","timeoutMs");
  assert.match(hits.normalize("NFC"), /Örnek belge.pdf \| PDF page 2\s+😀 Ayar: timeoutMs = 30\./);
  assert.match(hits, /PDF page 3/);
  console.log("Offline consumer installation, launch methods, index, refresh and search passed");
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}

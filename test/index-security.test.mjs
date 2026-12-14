import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, link, lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { openIndex } from "../dist/index/storage.js";
import { windowsAclChecks } from "../dist/index/security.js";
import { ownFixture } from "./private-fixture.mjs";

const windows = process.platform === "win32";
async function fixture(t) {
  const base = windows ? process.env.LOCALAPPDATA : tmpdir();
  const dir = await realpath(await mkdtemp(join(base, "tracefolio-security-")));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "pdfs");
  const store = join(dir, "store");
  await mkdir(root);
  await mkdir(store, { mode: 0o700 });
  ownFixture(store);
  return { dir, root, store, path: join(store, "index.sqlite") };
}

test("rejects redirected index directories without creating files in the target", async t => {
  const { dir, store, root, path } = await fixture(t);
  const alias = join(dir, "alias");
  await symlink(store, alias, windows ? "junction" : "dir");
  await assert.rejects(openIndex(join(alias, "index.sqlite"), root), /Unsafe index directory/);
  await assert.rejects(lstat(path), { code: "ENOENT" });
});

test("rejects a directory symlink even when the database does not exist yet", async t => {
  const { dir, store, root } = await fixture(t);
  const prepared = windows && process.env.LOCALDOC_LINK_FIXTURE;
  const alias = prepared ? join(prepared, "root", "nested", "escape") : join(dir, "link");
  if (!prepared) await symlink(store, alias, "dir");
  assert.ok((await lstat(alias)).isSymbolicLink());
  await assert.rejects(openIndex(join(alias, "index.sqlite"), root), /Unsafe index directory/);
  await assert.rejects(lstat(join(prepared ? join(prepared, "root-other") : store, "index.sqlite")), { code: "ENOENT" });
});

test("rejects linked databases and sidecars before SQLite touches the other file", async t => {
  const { dir, root, path } = await fixture(t);
  const target = join(dir, "keep");
  await writeFile(target, "unchanged", { mode: 0o600 });
  ownFixture(target);
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    const entry = path + suffix;
    await link(target, entry);
    await assert.rejects(openIndex(path, root), /Unsafe index file/);
    await unlink(entry);
    if (!windows) {
      await symlink(target, entry);
      await assert.rejects(openIndex(path, root), /Unsafe index file/);
      await unlink(entry);
    }
    assert.equal(await readFile(target, "utf8"), "unchanged");
    await assert.rejects(lstat(path), { code: "ENOENT" });
  }
});

test("refuses non-files and foreign databases without replacing them", async t => {
  const { root, path } = await fixture(t);
  await mkdir(path);
  await assert.rejects(openIndex(path, root), /Unsafe index file/);
  await rm(path, { recursive: true });
  await writeFile(path, "", { mode: 0o600 });
  ownFixture(path);
  const foreign = new DatabaseSync(path);
  try {
    foreign.exec("CREATE TABLE customer_data(value TEXT); INSERT INTO customer_data VALUES ('keep')");
  } finally {
    foreign.close();
  }
  const bytes = await readFile(path);
  await assert.rejects(openIndex(path, root), /Unsupported index database/);
  assert.deepEqual(await readFile(path), bytes);
});

if (windows) {
  const powershell = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  test("private descriptors reject foreign and group owners and unsupported callback grants", () => {
    // Exercise the production policy on real .NET descriptors without assigning
    // a foreign owner to a file or requiring elevated test permissions.
    for (const [setup, code] of [
      ["$raw.Owner = $sid::new('S-1-5-32-544')", "INDEX_ACL_OWNER_ADMIN_GROUP"],
      ["$raw.Owner = $sid::new('S-1-5-32-545')", "INDEX_ACL_OWNER_INVALID"],
      ["$raw.DiscretionaryAcl.InsertAce(0, [Security.AccessControl.CommonAce]::new('None','AccessAllowed',1,$me,$true,$null))",
        "INDEX_ACL_UNSUPPORTED"],
    ]) {
      const script = `${windowsAclChecks}
        $kind = 'database'
        $raw = [Security.AccessControl.RawSecurityDescriptor]::new('O:' + $me.Value + 'D:(A;;FA;;;' + $me.Value + ')')
        Assert-Descriptor $raw $true
        ${setup}
        Assert-Descriptor $raw $true
      `;
      assert.throws(() => execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-Command", script],
        { encoding: "utf8", stdio: "pipe", windowsHide: true }), error =>
        error.status === 2 && error.stdout.trim() === `${code}:database`);
    }
  });

  test("a new database belongs to the user even with a group default owner", async t => {
    const { root, path } = await fixture(t);
    (await openIndex(path, root)).close();
    const result = execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-Command", `
      $acl = [IO.FileInfo]::new($env:FIXTURE_DB).GetAccessControl()
      $acl.GetOwner([Security.Principal.SecurityIdentifier]).Equals([Security.Principal.WindowsIdentity]::GetCurrent().User)
    `], { env: { ...process.env, FIXTURE_DB: path }, encoding: "utf8", windowsHide: true });
    assert.equal(result.trim(), "True");
    (await openIndex(path, root)).close();
  });

  const grant = (path, rights) => execFileSync(join(process.env.SystemRoot, "System32", "icacls.exe"),
    [path, "/grant", `*S-1-1-0:${rights}`], { windowsHide: true });

  test("refuses a broad inherited DACL and a parent granting delete-child", async t => {
    const { dir, root, path } = await fixture(t);
    grant(dir, "(OI)(CI)R");
    await assert.rejects(openIndex(path, root), { code: "INDEX_ACL_UNTRUSTED_GRANT", kind: "directory" });
    await assert.rejects(lstat(path), { code: "ENOENT" });
    const other = await fixture(t);
    grant(other.dir, "(DC)");
    await assert.rejects(openIndex(other.path, other.root), { code: "INDEX_ACL_UNSAFE_ANCESTOR", kind: "ancestor" });
    await assert.rejects(lstat(other.path), { code: "ENOENT" });
  });

  test("rechecks database ACL on reopen and fails closed without the ACL tool", async t => {
    const { root, dir, path } = await fixture(t);
    (await openIndex(path, root)).close();
    const before = await readFile(path);
    const system = process.env.SystemRoot;
    try {
      process.env.SystemRoot = dir;
      await assert.rejects(openIndex(path, root), { code: "INDEX_SECURITY_TOOL_FAILED" });
      assert.deepEqual(await readFile(path), before);
    } finally {
      process.env.SystemRoot = system;
    }
    grant(path, "R");
    await assert.rejects(openIndex(path, root), { code: "INDEX_ACL_UNTRUSTED_GRANT", kind: "database" });
    assert.deepEqual(await readFile(path), before);
  });
} else {
  test("private SQLite creation and rechecking directory, file and parent permissions", async t => {
    const { dir, root, store, path } = await fixture(t);
    (await openIndex(path, root)).close();
    const before = await readFile(path);
    assert.equal((await lstat(path)).mode & 0o777, 0o600);
    for (const [target, mode, restore] of [[store, 0o750, 0o700], [path, 0o644, 0o600], [dir, 0o777, 0o700]]) {
      await chmod(target, mode);
      await assert.rejects(openIndex(path, root), /Unsafe index permissions/);
      await chmod(target, restore);
      assert.deepEqual(await readFile(path), before);
    }
  });
}

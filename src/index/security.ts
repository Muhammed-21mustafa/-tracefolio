import { execFile } from "node:child_process";
import { lstat, mkdir, open } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, normalize } from "node:path";
import { promisify } from "node:util";
import { checkedRoot } from "../files/discovery.js";
import { checkSeparation } from "./location.js";

const execute = promisify(execFile);
const suffixes = ["", "-journal", "-wal", "-shm"];

async function inspect(path: string) {
  try {
    return await lstat(path, { bigint: true });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

function ancestors(path: string) {
  const paths = [path];
  for (let p = path; dirname(p) !== p; p = dirname(p)) paths.unshift(dirname(p));
  return paths;
}

// Detect aliases on case-insensitive and Unicode-normalizing volumes without
// changing the bytes used for document IDs. Check before creating anything.
async function checkTree(root: string, app: string, parent: string, existing: boolean) {
  checkSeparation(root, app);
  const rootStat = await lstat(root, { bigint: true });
  const dirs = ancestors(parent);
  for (const dir of dirs) {
    const info = await inspect(dir);
    if (!info) {
      if (existing) throw missingIndex();
      break;
    }
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("Unsafe index directory");
    if (info.dev === rootStat.dev && info.ino === rootStat.ino) throw new Error("Index overlaps PDF root");
    if (dir === app) {
      for (const prefix of ancestors(root)) {
        const other = await lstat(prefix, { bigint: true });
        if (other.dev === info.dev && other.ino === info.ino) throw new Error("Index overlaps PDF root");
      }
    }
  }
  return dirs;
}

async function checkPosix(path: string, privateEntry: boolean, file: boolean) {
  const info = await lstat(path);
  const uid = process.geteuid?.();
  if (uid === undefined || (info.uid !== uid && (privateEntry || info.uid !== 0))) {
    throw new Error("Unsafe index owner");
  }
  if (file ? !info.isFile() || info.nlink !== 1 : !info.isDirectory()) throw new Error("Unsafe index entry");
  // A sticky system temp directory protects existing, owned children.
  const unsafeAncestor = (info.mode & 0o022) !== 0 && !(info.mode & 0o1000);
  if (privateEntry ? (info.mode & 0o077) !== 0 : unsafeAncestor) {
    throw new Error("Unsafe index permissions");
  }
  if (process.platform === "darwin") {
    const { stdout } = await execute("/bin/ls", ["-lde", path], { timeout: 5000, env: { LC_ALL: "C" } });
    // macOS ACLs can grant access beyond the POSIX bits. Refuse extra grants.
    if (stdout.split("\n").slice(1).some(line => /\ballow\b/.test(line)
      && (privateEntry || /write|add_file|add_subdirectory|delete|chown/.test(line)))) {
      throw new Error("Unsafe index ACL");
    }
  }
}

// Fixed Windows PowerShell program. Paths are data, never script arguments.
// Accept a narrow DACL instead of attempting to emulate Windows AccessCheck.
export const windowsAclChecks = `
$ErrorActionPreference = 'Stop'
$sid = [Security.Principal.SecurityIdentifier]
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User
$trusted = @($me.Value, 'S-1-5-18', 'S-1-5-32-544')
$installer = 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'
function Reject-Entry($code) {
  Write-Output ($code + ':' + $kind)
  exit 2
}
function Assert-Descriptor($raw, $privateEntry) {
  $owner = $raw.Owner.Value
  if ($privateEntry -and $owner -eq 'S-1-5-32-544') { Reject-Entry 'INDEX_ACL_OWNER_ADMIN_GROUP' }
  if ($privateEntry -and $owner -ne $me.Value) { Reject-Entry 'INDEX_ACL_OWNER_INVALID' }
  if ($owner -notin $trusted -and $owner -ne $installer) { Reject-Entry 'INDEX_ACL_OWNER_INVALID' }
  if ($null -eq $raw.DiscretionaryAcl) { Reject-Entry 'INDEX_ACL_UNSUPPORTED' }
  foreach ($ace in $raw.DiscretionaryAcl) {
    if ($ace.AceType -eq 'AccessDenied') { continue }
    if ($ace.AceType -ne 'AccessAllowed') { Reject-Entry 'INDEX_ACL_UNSUPPORTED' }
    if ($ace.SecurityIdentifier.Value -in $trusted) { continue }
    if ($privateEntry) { Reject-Entry 'INDEX_ACL_UNTRUSTED_GRANT' }
    if ([int]$ace.AceFlags -band [int][Security.AccessControl.AceFlags]::InheritOnly) { continue }
    # DELETE, DELETE_CHILD, WRITE_DAC, WRITE_OWNER, GENERIC_WRITE/ALL.
    if ($ace.AccessMask -band 0x500D0040) { Reject-Entry 'INDEX_ACL_UNSAFE_ANCESTOR' }
  }
}
function Assert-PrivateEntry($item, $privateEntry) {
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { Reject-Entry 'INDEX_REPARSE_POINT' }
  $acl = $item.GetAccessControl()
  $raw = [Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(),0)
  Assert-Descriptor $raw $privateEntry
}
`;

const windowsPolicy = windowsAclChecks + String.raw`
$privateEntry = $false
foreach ($path in ($env:TRACEFOLIO_DIRS -split '\|')) {
  if ($path -ceq $env:TRACEFOLIO_APP) { $privateEntry = $true }
  $kind = if ($privateEntry) { 'directory' } else { 'ancestor' }
  $dir = [IO.DirectoryInfo]::new($path)
  if (!$dir.Exists) {
    if ($env:TRACEFOLIO_CREATE -ne 'directories') { throw 'missing' }
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $acl.SetAccessRuleProtection($true,$false)
    $acl.SetOwner($me)
    foreach ($id in $trusted) {
      $rule = [Security.AccessControl.FileSystemAccessRule]::new(
        $sid::new($id),'FullControl','ContainerInherit,ObjectInherit','None','Allow')
      $acl.AddAccessRule($rule)
    }
    $dir.Create($acl)
    $dir.Refresh()
  }
  Assert-PrivateEntry $dir $privateEntry
}
if (!$privateEntry) { throw 'invalid private path' }
if ($env:TRACEFOLIO_CREATE -eq 'database') {
  # The access token's default owner may be Administrators. Supply the user
  # at exclusive creation, never take ownership of an existing file.
  $security = [Security.AccessControl.FileSecurity]::new()
  $security.SetOwner($me)
  $security.SetAccessRuleProtection($true,$false)
  foreach ($id in $trusted) {
    $security.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
      $sid::new($id),'FullControl','Allow'))
  }
  $stream = [IO.FileStream]::new($env:TRACEFOLIO_DB, [IO.FileMode]::CreateNew,
    [Security.AccessControl.FileSystemRights]::FullControl, [IO.FileShare]::None,
    4096, [IO.FileOptions]::None, $security)
  $stream.Dispose()
}
foreach ($suffix in @('', '-journal', '-wal', '-shm')) {
  $kind = if ($suffix) { 'sidecar' } else { 'database' }
  $file = [IO.FileInfo]::new($env:TRACEFOLIO_DB + $suffix)
  if ($file.Exists) { Assert-PrivateEntry $file $true }
  elseif (!$suffix -and $env:TRACEFOLIO_CREATE -eq 'database') { throw 'missing database' }
}
'verified'
`;

function securityError(code: string, kind = "tool") {
  return Object.assign(new Error(`Windows index ACL check failed (${code}, ${kind})`), { code, kind });
}

async function checkWindows(dirs: string[], app: string, path: string, create: "directories" | "database" | "none") {
  const system = process.env.SystemRoot;
  if (!system || !/^[a-z]:\\/i.test(system) || normalize(system) !== system) {
    throw securityError("INDEX_SECURITY_TOOL_FAILED");
  }
  const tool = join(system, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  let rejection: string;
  try {
    const { stdout } = await execute(tool, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", windowsPolicy], {
      windowsHide: true, timeout: 15000, maxBuffer: 16384,
      env: { ...process.env, TRACEFOLIO_DIRS: dirs.join("|"), TRACEFOLIO_APP: app,
        TRACEFOLIO_DB: path, TRACEFOLIO_CREATE: create },
    });
    if (stdout.trim() === "verified") return;
    rejection = "";
  } catch (error) {
    // Do not expose script diagnostics containing local paths.
    if (!(error instanceof Error && "code" in error && error.code === 2 &&
      "stdout" in error && typeof error.stdout === "string")) {
      throw securityError("INDEX_SECURITY_TOOL_FAILED");
    }
    rejection = error.stdout.trim();
  }
  const match = /^(INDEX_(?:REPARSE_POINT|ACL_(?:OWNER_ADMIN_GROUP|OWNER_INVALID|UNSUPPORTED|UNTRUSTED_GRANT|UNSAFE_ANCESTOR))):(ancestor|directory|database|sidecar)$/.exec(rejection);
  if (match?.[1] && match[2]) throw securityError(match[1], match[2]);
  throw securityError("INDEX_SECURITY_TOOL_OUTPUT");
}

function missingIndex() {
  return Object.assign(new Error("No index found. Index the PDF folder first."), { code: "INDEX_MISSING" });
}

async function checkStore(path: string, root: string, applicationDirectory: string | undefined, mode: "read" | "write") {
  if (!isAbsolute(path) || basename(path) !== "index.sqlite" || normalize(path) !== path
    || (process.platform === "win32" && (!/^[a-z]:\\/i.test(path)
      || /[:|<>?*"\p{Cc}]|[. ]\\/u.test(path.slice(2))))) {
    throw new Error("Expected an absolute index.sqlite path");
  }
  const parent = dirname(path);
  const app = applicationDirectory ?? parent;
  const dirs = await checkTree(root, app, parent, mode === "read");
  const start = dirs.indexOf(app);
  if (start < 0) throw new Error("Invalid index directory");
  const createDirectories = mode === "write" && applicationDirectory !== undefined;
  if (process.platform === "win32") {
    await checkWindows(dirs, app, path, createDirectories ? "directories" : "none");
  } else {
    for (const [i, dir] of dirs.entries()) {
      if (createDirectories && !(await inspect(dir))) {
        try {
          await mkdir(dir, { mode: 0o700 });
        } catch (error) {
          if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
        }
      }
      await checkPosix(dir, i >= start, false);
    }
  }
  const canonical = await checkedRoot(parent);
  checkSeparation(root, canonical);
  if (await checkedRoot(root) !== root) throw new Error("Index root changed");
  let databaseExists = false;
  let sidecarExists = false;
  for (const suffix of suffixes) {
    const file = path + suffix;
    const info = await inspect(file);
    if (!info) continue;
    if (!info.isFile() || info.nlink !== 1n) throw new Error("Unsafe index file");
    if (process.platform !== "win32") await checkPosix(file, true, true);
    if (suffix === "") databaseExists = true;
    else sidecarExists = true;
  }
  if (mode === "read") {
    if (sidecarExists) throw Object.assign(new Error("Index has SQLite sidecars. Retry after writer maintenance."),
      { code: "INDEX_UNAVAILABLE" });
    if (!databaseExists) throw missingIndex();
  }
}

export async function checkExistingStore(path: string, root: string, app: string) {
  await checkStore(path, root, app, "read");
}

export async function prepareStore(path: string, root: string, applicationDirectory?: string) {
  await checkStore(path, root, applicationDirectory, "write");
  // SQLite's default creation mode depends on umask. Reserve a private file.
  if (!(await inspect(path))) {
    if (process.platform === "win32") {
      const parent = dirname(path);
      await checkWindows(ancestors(parent), applicationDirectory ?? parent, path, "database");
      const info = await lstat(path);
      if (!info.isFile() || info.nlink !== 1) throw new Error("Unsafe index file");
    } else {
      const handle = await open(path, "wx", 0o600);
      await handle.close();
      await checkPosix(path, true, true);
    }
  }
}

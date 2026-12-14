import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Only for newly created test entries. An elevated token can default to
// group ownership even when the ACL grants the current user full control.
export function ownFixture(path) {
  if (process.platform !== "win32") return;
  const system = join(process.env.SystemRoot, "System32");
  const user = execFileSync(join(system, "whoami.exe"), ["/user", "/fo", "csv", "/nh"],
    { windowsHide: true, encoding: "utf8" });
  const sid = user.match(/"(S-1-[0-9-]+)"\s*$/)?.[1];
  if (!sid) throw new Error("Missing fixture user SID");
  execFileSync(join(system, "icacls.exe"), [path, "/setowner", `*${sid}`], { windowsHide: true, stdio: "ignore" });
}

import assert from "node:assert/strict";
import { fork, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, statfsSync } from "node:fs";
import { release, tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";

const self = fileURLToPath(import.meta.url);
const scalar = (db, sql) => Object.values(db.prepare(sql).get())[0];

function using(file, run, readOnly = false) {
  const db = new DatabaseSync(file, { readOnly, allowExtension: false });
  try {
    db.exec("PRAGMA busy_timeout=80; PRAGMA foreign_keys=ON");
    return run(db);
  } finally {
    db.close();
  }
}

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "sqlite-ışık "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "réseau.db");
  using(file, db => {
    assert.equal(scalar(db, "PRAGMA journal_mode=DELETE"), "delete");
    db.exec(`PRAGMA synchronous=FULL;
      CREATE TABLE items(id INTEGER PRIMARY KEY, body TEXT, pad BLOB);
      CREATE TABLE refs(id INTEGER REFERENCES items(id));
      CREATE VIRTUAL TABLE terms USING fts5(body, tokenize='unicode61 remove_diacritics 0');
      BEGIN;
      WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<128)
      INSERT INTO items SELECT i,'original',zeroblob(4096) FROM n;
      INSERT INTO terms(rowid,body) SELECT id,body FROM items;
      COMMIT;`);
  });
  return { dir, file };
}

function change(db) {
  db.exec("PRAGMA synchronous=FULL");
  assert.equal(scalar(db, "PRAGMA synchronous"), 2);
  assert.equal(scalar(db, "PRAGMA journal_mode"), "delete");
  db.exec(`BEGIN IMMEDIATE;
    UPDATE terms SET body='replacement';
    UPDATE items SET body='replacement',pad=zeroblob(4100);`);
}

function verify(db, word) {
  assert.equal(scalar(db, "PRAGMA integrity_check"), "ok");
  db.exec("INSERT INTO terms(terms) VALUES('integrity-check')");
  const ids = Array.from({ length: 128 }, (_, i) => i+1);
  const rows = db.prepare("SELECT id,body,pad=zeroblob(?) AS valid FROM items ORDER BY id")
    .all(word === "original" ? 4096 : 4100);
  assert.deepEqual(rows.map(r => [r.id,r.body,r.valid]), ids.map(i => [i,word,1]));
  assert.equal(scalar(db, "SELECT count(*) FROM terms"), ids.length);
  const match = db.prepare("SELECT rowid,body FROM terms WHERE terms MATCH ? ORDER BY rowid");
  assert.deepEqual(match.all(word).map(r => [r.rowid,r.body]), ids.map(i => [i,word]));
  assert.deepEqual(match.all(word === "original" ? "replacement" : "original"), []);
}

function child(file, action) {
  const result = spawnSync(process.execPath, [self, action, file], {
    encoding: "utf8", timeout: 15000,
  });
  if (result.error) throw new Error("Doğrulanmadı: child unavailable", { cause: result.error });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function contender(file, action) {
  const start = performance.now();
  try {
    const value = using(file, db => {
      if (action === "read") return scalar(db,"SELECT body FROM items WHERE id=1");
      db.exec("BEGIN IMMEDIATE; UPDATE items SET body='retry' WHERE id=1; COMMIT");
      return "committed";
    });
    return { value, ms: performance.now()-start };
  } catch (error) {
    if (error.errcode !== 5) throw error;
    return { value: "SQLITE_BUSY", code: 5, ms: performance.now()-start };
  }
}

function permissions(t, paths) {
  for (const path of paths) {
    if (process.platform === "win32") {
      const acl = spawnSync("icacls", [path], { encoding: "utf8", timeout: 5000 });
      assert.equal(acl.status, 0, "Doğrulanmadı: ACL unavailable");
      const rights = acl.stdout.split(/\r?\n/).map(line => line.match(/:\(.*$/)?.[0]).filter(Boolean);
      assert.ok(rights.length, "Doğrulanmadı: no ACL entries");
      t.diagnostic("ACL rights (principals omitted): " + rights.join(" "));
    } else {
      const mode = statSync(path).mode & 0o777;
      t.diagnostic("mode " + mode.toString(8));
      assert.equal(mode & 0o077, 0);
    }
  }
}

// Inspect raw files without triggering SQLite recovery. Check a real preimage.
function spill(file, baseline) {
  const journal = readFileSync(file + "-journal");
  assert.ok(journal.length > 512);
  assert.equal(journal.subarray(0,8).toString("hex"), "d9d505f920a163d7");
  assert.ok(journal.readUInt32BE(8) > 0);
  const sector = journal.readUInt32BE(20);
  const size = journal.readUInt32BE(24);
  assert.ok(sector >= 28 && size >= 512 && journal.length >= sector+size+8);
  const page = journal.readUInt32BE(sector);
  assert.ok(page >= 1 && page*size <= baseline.length);
  assert.ok(journal.subarray(sector+4,sector+4+size)
    .equals(baseline.subarray((page-1)*size,page*size)));
  assert.ok(!readFileSync(file).equals(baseline));
  return journal.length;
}

async function interrupt(t, file) {
  const baseline = readFileSync(file);
  const writer = fork(self, ["spill", file], { execArgv: [] });
  const exited = once(writer, "exit");
  try {
    const [signal] = await Promise.race([
      once(writer, "message", { signal: AbortSignal.timeout(15000) }),
      exited.then(() => { throw new Error("writer exited early"); }),
    ]);
    assert.equal(signal, "uncommitted");
    t.diagnostic("journal before kill: " + spill(file, baseline));
    assert.ok(writer.kill("SIGKILL"));
    const [code, reason] = await exited;
    assert.ok(reason === "SIGKILL" || (process.platform === "win32" && code !== 0));
    t.diagnostic("journal after exit: " + spill(file, baseline));
  } catch (cause) {
    throw new Error("Doğrulanmadı: interrupted spill preconditions missing", { cause });
  } finally {
    if (writer.exitCode === null && writer.signalCode === null) writer.kill("SIGKILL");
    await exited;
  }
}

const [action, target] = process.argv.slice(2);
if (action === "spill") {
  const db = new DatabaseSync(target);
  db.exec("PRAGMA cache_size=8; PRAGMA cache_spill=ON");
  change(db);
  process.on("disconnect", () => { db.close(); process.exit(1); });
  process.send("uncommitted");
} else if (action === "recover") {
  using(target, db => {
    verify(db, "original");
    assert.ok(!existsSync(target + "-journal"));
    change(db);
    db.exec("COMMIT");
  });
  using(target, db => verify(db, "replacement"));
  console.log("true");
} else if (action === "read" || action === "write") {
  console.log(JSON.stringify(contender(target, action)));
} else {
  process.umask(0o077);
  test("runtime, settings, permissions and read-only access", t => {
    const { dir,file } = fixture(t);
    using(file, db => {
      t.diagnostic(JSON.stringify({ node: process.version, sqlite: scalar(db,"SELECT sqlite_version()"),
        os: process.platform, release: release(), arch: process.arch, fsType: statfsSync(dir).type,
        options: db.prepare("PRAGMA compile_options").all().map(r => r.compile_options) }));
      assert.equal(scalar(db,"PRAGMA foreign_keys"),1);
      assert.throws(() => db.enableLoadExtension(true), /extension/i);
      change(db);
      permissions(t,[dir,file,file+"-journal"]);
      db.exec("ROLLBACK");
    });
    using(file, db => {
      assert.equal(scalar(db,"SELECT count(*) FROM items"),128);
      assert.throws(() => db.exec("DELETE FROM items"), e => e.errcode === 8);
    }, true);
  });

  const samples = [
    ["TR","ışık","isik"], ["EN","timeout","timeouts"], ["DE","Straße","Strasse"],
    ["FR","réseau","reseau"], ["ES","año","ano"],
  ];
  for (const [language,word,other] of samples) {
    test(language+" Unicode storage", t => {
      const {file} = fixture(t);
      const values = [word,other,word.normalize("NFD"),"İ i I ı 😀"];
      using(file, db => {
        db.exec("CREATE TABLE samples(value TEXT)");
        for (const value of values) db.prepare("INSERT INTO samples VALUES(?)").run(value);
      });
      using(file, db => assert.deepEqual(db.prepare("SELECT value FROM samples ORDER BY rowid")
        .all().map(r=>r.value),values));
    });
    test(language+" raw FTS5 retrieval", () => using(":memory:", db => {
      const search = corpus(db, samples.flatMap(([,a,b]) => [a,b]));
      for (const q of [word,other]) assert.deepEqual(search(q).map(r=>r.body),[q]);
    }));
  }

  function corpus(db, words) {
    db.exec("CREATE VIRTUAL TABLE s USING fts5(body, tokenize='unicode61 remove_diacritics 0')");
    for (const word of words) db.prepare("INSERT INTO s(body) VALUES(?)").run(word);
    const query = db.prepare("SELECT rowid,body,bm25(s) AS score FROM s WHERE s MATCH ? ORDER BY score");
    return word => query.all('"'+word+'"');
  }

  test("raw candidates before any product filtering", t => using(":memory:", db => {
    const words = ["İ","i","I","ı","réseau","re\u0301seau","HTTP 404","HTTP 500",
      "HTTP status 404","HTTP-404","2.4","2.40","2.4.1","2 4","connectionTimeoutMs",
      "connectiontimeoutms","connectionTimeoutMsExtra","C","C++","C#",".NET"];
    const search = corpus(db, words);
    for (const [i,word] of words.entries()) {
      const rows = search(word);
      assert.ok(rows.some(r => r.rowid === i+1));
      t.diagnostic(JSON.stringify([word, rows.map(r=>r.body)]));
    }
  }));

  test("BM25 separated frequencies and unordered ties", () => using(":memory:", db => {
    const search = corpus(db, ["key key key","key x x","tie x x","tie x x",...Array(8).fill("x x x")]);
    const rows = search("key");
    assert.deepEqual(rows.map(r=>r.rowid),[1,2]);
    assert.ok(rows.every(r=>Number.isFinite(r.score)) && rows[0].score < rows[1].score);
    const ties = search("tie");
    assert.deepEqual(ties.map(r=>r.rowid).sort(),[3,4]);
    assert.equal(ties[0].score,ties[1].score);
  }));

  for (const finish of ["COMMIT","ROLLBACK"]) {
    test(finish+" preserves table and FTS alignment", t => {
      const {file} = fixture(t);
      using(file, db => {
        change(db);
        if (finish === "ROLLBACK") assert.throws(() => db.exec("INSERT INTO refs VALUES(999)"), /FOREIGN KEY/);
        db.exec(finish);
      });
      using(file, db => verify(db, finish === "COMMIT" ? "replacement" : "original"));
    });
  }

  for (const lock of ["IMMEDIATE","EXCLUSIVE"]) {
    test(lock+" reader, competing writer and retry", t => {
      const {file} = fixture(t);
      function expect(operation, value) {
        const result = child(file,operation);
        t.diagnostic(JSON.stringify({operation,...result}));
        assert.equal(result.value,value);
      }
      using(file, db => {
        db.exec("PRAGMA cache_spill=OFF; BEGIN "+lock+"; UPDATE items SET body='pending' WHERE id=1");
        expect("write","SQLITE_BUSY");
        expect("read",lock === "IMMEDIATE" ? "original" : "SQLITE_BUSY");
        db.exec("ROLLBACK");
        expect("write","committed");
        expect("read","retry");
      });
    });
  }

  test("pre-commit process interruption and independent recovery", async t => {
    const {file} = fixture(t);
    await interrupt(t,file);
    assert.equal(child(file,"recover"),true);
  });
}

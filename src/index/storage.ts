import { execFile } from "node:child_process";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { promisify } from "node:util";
import { checkedRoot, type PdfCandidate } from "../files/discovery.js";
import type { PdfExtractionResult } from "../pdf/extract-text.js";
import { indexLocation } from "./location.js";
import { checkExistingStore, prepareStore } from "./security.js";

const APPLICATION_ID = 0x5452464c;
const SCHEMA_VERSION = 1;
const PROJECTION_VERSION = 1;

type DocumentState = Omit<PdfCandidate, "documentId"> & {
  documentId: string;
  digest: string | null;
  status: PdfExtractionResult["status"];
  reason: string | null;
  pageCount: number | null;
};

export type PreparedDocument = DocumentState & { pages: PdfExtractionResult["pages"] };
type Coverage = Record<DocumentState["status"], number>;

function scalar(db: DatabaseSync, sql: string): SQLOutputValue | undefined {
  return Object.values(db.prepare(sql).get() ?? {})[0];
}

function corruptIndex() {
  return Object.assign(new Error("Damaged or incomplete index. Rebuild separately."), { code: "INDEX_CORRUPT" });
}

function validateVersion(applicationId: SQLOutputValue | undefined, schemaVersion: SQLOutputValue | undefined) {
  if (applicationId !== APPLICATION_ID || schemaVersion !== SCHEMA_VERSION) {
    throw Object.assign(new Error("Unsupported index database. Use a compatible index or rebuild separately."),
      { code: "INDEX_INCOMPATIBLE" });
  }
}

function validateIdentity(db: DatabaseSync, root: string) {
  const meta = db.prepare("SELECT root, projection FROM index_meta WHERE id=1").get();
  if (!meta) throw corruptIndex();
  if (meta.root !== root) throw Object.assign(new Error("Index root mismatch"), { code: "INDEX_ROOT_MISMATCH" });
  if (meta.projection !== PROJECTION_VERSION) {
    throw Object.assign(new Error("Index projection requires a rebuild"), { code: "INDEX_INCOMPATIBLE" });
  }
}

function initialize(db: DatabaseSync, root: string): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    const applicationId = scalar(db, "PRAGMA application_id");
    const schemaVersion = scalar(db, "PRAGMA user_version");
    if (applicationId === 0 && schemaVersion === 0
      && scalar(db, "SELECT count(*) FROM sqlite_schema") === 0) {
      db.exec(`
        PRAGMA application_id=${APPLICATION_ID};
        PRAGMA user_version=${SCHEMA_VERSION};
        CREATE TABLE index_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          root TEXT NOT NULL,
          projection INTEGER NOT NULL,
          generation INTEGER NOT NULL CHECK (generation >= 0),
          completed_at TEXT
        ) STRICT;
        CREATE TABLE documents (
          document_id TEXT PRIMARY KEY NOT NULL,
          relative_path TEXT UNIQUE NOT NULL,
          document TEXT NOT NULL,
          digest TEXT,
          status TEXT NOT NULL CHECK (status IN ('complete','partial','failed')),
          reason TEXT,
          page_count INTEGER CHECK (page_count >= 1)
        ) STRICT;
        CREATE TABLE pages (
          page_id INTEGER PRIMARY KEY,
          document_id TEXT NOT NULL REFERENCES documents(document_id) ON DELETE CASCADE,
          physical_page INTEGER NOT NULL CHECK (physical_page >= 1),
          status TEXT NOT NULL CHECK (status IN ('text','no_extractable_text','failed')),
          reason TEXT,
          display_text TEXT,
          search_text TEXT,
          source_spans TEXT,
          UNIQUE (document_id, physical_page)
        ) STRICT;
        CREATE VIRTUAL TABLE page_fts USING fts5(
          search_text, tokenize='unicode61 remove_diacritics 0'
        );
      `);
      db.prepare("INSERT INTO index_meta VALUES (1, ?, ?, 0, NULL)").run(root, PROJECTION_VERSION);
    } else {
      validateVersion(applicationId, schemaVersion);
      validateIdentity(db, root);
    }
    db.exec("COMMIT");
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

type SqliteRow = Record<string, SQLOutputValue>;

function documentState(row: SqliteRow): DocumentState {
  const { document_id, relative_path, document, digest, status, reason, page_count } = row;
  if (typeof document_id !== "string" || typeof relative_path !== "string" || typeof document !== "string"
    || (digest !== null && (typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)))
    || (status !== "complete" && status !== "partial" && status !== "failed")
    || (reason !== null && typeof reason !== "string")
    || (page_count !== null && (typeof page_count !== "number" || !Number.isSafeInteger(page_count) || page_count < 1))) {
    throw new Error("Invalid index document metadata");
  }
  return { documentId: document_id, relativePath: relative_path, document, digest, status, reason, pageCount: page_count };
}

function publication(db: DatabaseSync) {
  const meta = db.prepare("SELECT generation, completed_at FROM index_meta WHERE id=1").get();
  const generation = meta?.generation;
  const completedAt = meta?.completed_at;
  if (typeof generation !== "number" || !Number.isSafeInteger(generation) || generation < 0
    || (generation === 0 ? completedAt !== null : typeof completedAt !== "string")) {
    throw Object.assign(new Error("Invalid index publication metadata"), { code: "INDEX_CORRUPT" });
  }
  return { generation, completedAt: typeof completedAt === "string" ? completedAt : null };
}

function storage(db: DatabaseSync, root: string) {
  const published = () => publication(db);
  return {
    root,
    searchMetadata(documentId?: string) {
      db.exec("BEGIN");
      try {
        const current = published();
        const coverage: Coverage = { complete: 0, partial: 0, failed: 0 };
        for (const row of db.prepare("SELECT status, count(*) AS count FROM documents GROUP BY status").all()) {
          if ((row.status !== "complete" && row.status !== "partial" && row.status !== "failed")
            || typeof row.count !== "number") throw new Error("Invalid index coverage");
          coverage[row.status] = row.count;
        }
        if (documentId && !db.prepare("SELECT 1 FROM documents WHERE document_id=?").get(documentId)) {
          throw new Error("Unknown document ID");
        }
        db.exec("COMMIT");
        return { ...current, coverage };
      } catch (error) {
        if (db.isTransaction) db.exec("ROLLBACK");
        throw error;
      }
    },

    verifyGeneration(expected: number) {
      if (published().generation !== expected) throw new Error("Index changed during search. Retry the query.");
    },

    // Scope by document before reading page text. A scoped scan visits each
    // page once, scoring literal candidates by rowid. FTS misses score zero,
    // after all (negative) BM25 scores, including Unicode fallback matches.
    *scanCandidates(expected: number, phrase: string | null, literal: string,
      name: string | null, documentId: string | null, maxRows: number,
      excluded: readonly number[] = [], window?: { after: number; folder: string }) {
      db.exec("BEGIN");
      try {
        if (published().generation !== expected) throw new Error("Index changed during search. Retry the query.");
        const scoped = !!window || name !== null || documentId !== null;
        const projection = `
          SELECT p.page_id, p.physical_page, d.relative_path,
            length(CAST(p.search_text AS BLOB)) AS bytes,
            CASE WHEN instr(p.search_text, ?) > 0 THEN p.search_text END AS literal_text,`;
        const eligible = "p.status='text' AND d.status IN ('complete','partial')";
        const docs = "CROSS JOIN documents d ON d.document_id=p.document_id";
        let sql: string;
        const params: (number | string)[] = [literal];
        if (scoped) {
          if (phrase === null) throw new Error("Scoped search requires a phrase");
          sql = `${projection}
            CASE WHEN instr(p.search_text, ?) > 0 THEN coalesce((
              SELECT bm25(page_fts) FROM page_fts
              WHERE rowid=p.page_id AND page_fts MATCH ?
            ), 0) ELSE 0 END AS score
            ${window ? "FROM pages p " + docs : "FROM documents d CROSS JOIN pages p ON p.document_id=d.document_id"}
            WHERE ${eligible}`;
          params.push(literal, phrase);
          if (documentId !== null) {
            sql += " AND d.document_id=?";
            params.push(documentId);
          }
          if (name !== null) {
            sql += " AND instr(d.document, ?) > 0";
            params.push(name);
          }
          if (window) {
            sql += " AND p.page_id > ?";
            params.push(window.after);
            if (window.folder) {
              sql += " AND instr('/' || d.relative_path, ?) > 0";
              params.push("/" + window.folder + "/");
            }
            sql += " ORDER BY p.page_id";
          } else sql += " ORDER BY d.relative_path, p.physical_page";
        } else if (phrase !== null) {
          sql = `${projection} bm25(page_fts) AS score
            FROM page_fts CROSS JOIN pages p ON p.page_id=page_fts.rowid
            ${docs} WHERE page_fts MATCH ? AND ${eligible}`;
          params.push(phrase);
        } else {
          sql = `${projection} 0 AS score FROM pages p ${docs} WHERE ${eligible}`;
          // One bounded parameter avoids a variable count limit and skips even
          // FTS case decoys before computing text size or testing the literal.
          if (excluded.length) {
            sql += " AND p.page_id NOT IN (SELECT value FROM json_each(?))";
            params.push(JSON.stringify(excluded));
          }
        }
        const rows = db.prepare(sql + " LIMIT ?").iterate(...params, maxRows + 1);
        for (const row of rows) {
          const { page_id, physical_page, relative_path, bytes, literal_text, score } = row;
          if (typeof page_id !== "number" || !Number.isSafeInteger(page_id)
            || typeof physical_page !== "number" || typeof relative_path !== "string"
            || typeof bytes !== "number" || typeof score !== "number"
            || (literal_text !== null && typeof literal_text !== "string")) throw corruptIndex();
          yield { pageId: page_id, page: physical_page, path: relative_path, bytes, text: literal_text, score };
        }
      } finally {
        // Also releases the read transaction on early termination, before any file I/O.
        db.exec("ROLLBACK");
      }
    },

    evidencePage(expected: number, pageId: number) {
      db.exec("BEGIN");
      try {
        if (published().generation !== expected) throw new Error("Index changed during search. Retry the query.");
        const row = db.prepare(`
          SELECT d.*, p.physical_page, p.display_text, p.search_text, p.source_spans
          FROM pages p JOIN documents d ON d.document_id=p.document_id
          WHERE p.page_id=? AND p.status='text' AND d.status IN ('complete','partial')
        `).get(pageId);
        if (!row) throw corruptIndex();
        const doc = documentState(row);
        const { physical_page, display_text, search_text, source_spans } = row;
        if (doc.digest === null || doc.pageCount === null
          || typeof physical_page !== "number" || !Number.isSafeInteger(physical_page)
          || physical_page < 1 || physical_page > doc.pageCount
          || typeof display_text !== "string" || typeof search_text !== "string"
          || typeof source_spans !== "string") throw corruptIndex();
        return { ...doc, digest: doc.digest, page: physical_page,
          displayText: display_text, searchText: search_text, sourceSpans: source_spans };
      } finally {
        db.exec("ROLLBACK");
      }
    },

    snapshot() {
      db.exec("BEGIN");
      try {
        const current = published();
        const documents = db.prepare("SELECT * FROM documents ORDER BY relative_path").all().map(documentState);
        const coverage: Coverage = { complete: 0, partial: 0, failed: 0 };
        for (const doc of documents) coverage[doc.status]++;
        db.exec("COMMIT");
        return { ...current, coverage, documents };
      } catch (error) {
        if (db.isTransaction) db.exec("ROLLBACK");
        throw error;
      }
    },

    publish(expectedGeneration: number, replaced: readonly PreparedDocument[], removed: readonly string[]) {
      db.exec("BEGIN IMMEDIATE");
      try {
        if (published().generation !== expectedGeneration) {
          db.exec("ROLLBACK");
          return null;
        }
        const deleteFts = db.prepare(
          "DELETE FROM page_fts WHERE rowid IN (SELECT page_id FROM pages WHERE document_id=?)",
        );
        const deleteDocument = db.prepare("DELETE FROM documents WHERE document_id=?");
        const insertDocument = db.prepare("INSERT INTO documents VALUES (?, ?, ?, ?, ?, ?, ?)");
        const insertPage = db.prepare(`
          INSERT INTO pages(document_id, physical_page, status, reason, display_text, search_text, source_spans)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        const insertFts = db.prepare("INSERT INTO page_fts(rowid, search_text) VALUES (?, ?)");
        function remove(id: string) {
          deleteFts.run(id);
          deleteDocument.run(id);
        }
        for (const id of removed) remove(id);
        for (const doc of replaced) {
          remove(doc.documentId);
          insertDocument.run(doc.documentId, doc.relativePath, doc.document, doc.digest,
            doc.status, doc.reason, doc.pageCount);
          for (const page of doc.pages) {
            if (page.status === "failed") {
              insertPage.run(doc.documentId, page.page, page.status, page.reason, null, null, null);
              continue;
            }
            const { lastInsertRowid } = insertPage.run(doc.documentId, page.page, page.status,
              null, page.displayText, page.searchText, JSON.stringify(page.searchSpans));
            if (page.status === "text" && page.searchText) insertFts.run(lastInsertRowid, page.searchText);
          }
        }

        const coverage: Coverage = { complete: 0, partial: 0, failed: 0 };
        for (const row of db.prepare("SELECT status, count(*) AS count FROM documents GROUP BY status").all()) {
          if ((row.status !== "complete" && row.status !== "partial" && row.status !== "failed")
            || typeof row.count !== "number") throw new Error("Invalid index coverage");
          coverage[row.status] = row.count;
        }
        const next = expectedGeneration + 1;
        if (!Number.isSafeInteger(next)) throw new Error("Index generation overflow");
        const completedAt = new Date().toISOString();
        db.prepare("UPDATE index_meta SET generation=?, completed_at=? WHERE id=1").run(next, completedAt);
        db.exec("COMMIT");
        return { generation: next, completedAt, coverage };
      } catch (error) {
        if (db.isTransaction) db.exec("ROLLBACK");
        throw error;
      }
    },

    close() {
      db.close();
    },
  };
}

export type IndexStorage = ReturnType<typeof storage>;
export type IndexReader = Pick<IndexStorage, "root" | "searchMetadata" | "verifyGeneration" | "scanCandidates" | "evidencePage" | "close">;

function unavailableIndex() {
  return Object.assign(new Error("Index unavailable. Retry after the writer finishes or recovers the index."),
    { code: "INDEX_UNAVAILABLE" });
}

// Even a read-only SQLite open can create WAL sidecars. Read only the file
// signature and format bytes first. Closing a raw descriptor in this process
// could release another SQLite connection's POSIX locks on the same file.
async function checkRollbackHeader(path: string) {
  const probe = `
    const fs = require("node:fs");
    const fd = fs.openSync(process.argv[1], fs.constants.O_RDONLY |
      (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile() || stat.nlink !== 1) process.exitCode = 1;
      else {
        const header = Buffer.alloc(20);
        const n = fs.readSync(fd, header, 0, header.length, 0);
        process.stdout.write(header.subarray(0, n));
      }
    } finally { fs.closeSync(fd); }
  `;
  let header: Buffer;
  try {
    const result = await promisify(execFile)(process.execPath, ["--input-type=commonjs", "-e", probe, path],
      { encoding: "buffer", timeout: 10000, maxBuffer: 4096, windowsHide: true });
    header = result.stdout;
  } catch {
    throw unavailableIndex();
  }
  if (header.length !== 20 || !header.subarray(0, 16).equals(Buffer.from("SQLite format 3\0"))) throw corruptIndex();
  if (header[18] !== 1 || header[19] !== 1) throw unavailableIndex();
}

export async function openRootIndexReadOnly(allowedRoot: string): Promise<IndexReader & {
  viewerDocument(id: string): DocumentState;
  reviewPages(id: string): { pageId: number; text: boolean }[];
  listDocuments(offset: number, issuesOnly?: boolean): Pick<DocumentState, "documentId" | "relativePath" | "status" | "pageCount" | "reason">[];
}> {
  const { root, app, path } = await indexLocation(allowedRoot);
  await checkExistingStore(path, root, app);
  await checkRollbackHeader(path);
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
    db.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=100; BEGIN");
    if (scalar(db, "PRAGMA journal_mode") !== "delete") throw unavailableIndex();
    validateVersion(scalar(db, "PRAGMA application_id"), scalar(db, "PRAGMA user_version"));
    const tables = db.prepare(`
      SELECT name, type FROM pragma_table_list
      WHERE schema='main' AND name IN ('index_meta','documents','pages','page_fts')
    `).all();
    for (const name of ["index_meta", "documents", "pages", "page_fts"]) {
      if (!tables.some(row => row.name === name && row.type === (name === "page_fts" ? "virtual" : "table"))) {
        throw corruptIndex();
      }
    }
    validateIdentity(db, root);
    if (publication(db).generation === 0) {
      throw Object.assign(new Error("Index has not been published. Refresh it first."), { code: "INDEX_UNPUBLISHED" });
    }
    db.exec("COMMIT");
    const reader = db;
    const { searchMetadata, scanCandidates, evidencePage, verifyGeneration, close } = storage(db, root);
    return {
      root, searchMetadata, scanCandidates, evidencePage, verifyGeneration, close,
      viewerDocument(id) {
        const row = reader.prepare("SELECT * FROM documents WHERE document_id=?").get(id);
        if (!row) throw corruptIndex();
        return documentState(row);
      },
      reviewPages(id) {
        const rows = reader.prepare("SELECT page_id, status FROM pages WHERE document_id=? ORDER BY physical_page LIMIT 501").all(id);
        return rows.map(({ page_id, status }) => {
          if (typeof page_id !== "number" || !Number.isSafeInteger(page_id)) throw corruptIndex();
          return { pageId: page_id, text: status === "text" };
        });
      },
      listDocuments(offset, issuesOnly = false) {
        if (!Number.isSafeInteger(offset) || offset < 0) throw new RangeError("Invalid document offset");
        const scope = issuesOnly ? " WHERE status IN ('failed','partial')" : "";
        return reader.prepare("SELECT * FROM documents" + scope + " ORDER BY relative_path LIMIT 50 OFFSET ?")
          .all(offset).map(documentState).map(({ documentId, relativePath, status, pageCount, reason }) =>
            ({ documentId, relativePath, status, pageCount, reason }));
      },
    };
  } catch (error) {
    db?.close();
    if (error instanceof Error && "code" in error && error.code === "ERR_SQLITE_ERROR"
      && "errcode" in error && typeof error.errcode === "number") {
      const primary = error.errcode & 0xff;
      if ([11, 26].includes(primary)) throw corruptIndex(); // CORRUPT, NOTADB
      if ([5, 6, 8, 14].includes(primary)) throw unavailableIndex(); // BUSY, LOCKED, READONLY, CANTOPEN
    }
    throw error;
  }
}

// Internal explicit path for callers with an existing private directory.
export async function openIndex(databasePath: string, allowedRoot: string): Promise<IndexStorage> {
  const root = await checkedRoot(allowedRoot);
  await prepareStore(databasePath, root);
  return openWriter(databasePath, root);
}

export async function openRootIndex(allowedRoot: string): Promise<IndexStorage> {
  const { root, app, path } = await indexLocation(allowedRoot);
  await prepareStore(path, root, app);
  return openWriter(path, root);
}

function openWriter(path: string, root: string): IndexStorage {
  const db = new DatabaseSync(path, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=100; PRAGMA synchronous=FULL");
    initialize(db, root);
    if (scalar(db, "PRAGMA journal_mode=DELETE") !== "delete") throw new Error("Unsupported journal mode");
    return storage(db, root);
  } catch (error) {
    db.close();
    throw error;
  }
}

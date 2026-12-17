import { refreshIndex } from "../index/refresh.js";
import { openRootIndex } from "../index/storage.js";
import { terminalText } from "./output.js";

const PREPARATION_BYTES = 64 * 1024 * 1024;

export async function indexCommand(root: string): Promise<number> {
  const db = await openRootIndex(root);
  try {
    const result = await refreshIndex(db, { preparationBytes: PREPARATION_BYTES });
    if (!result.published) {
      if (result.status === "conflict") {
        console.error("Index changed during refresh. Nothing published by this run. Retry indexing.");
        return 1;
      }
      console.error("Indexing incomplete. The 64 MiB preparation budget was exceeded.");
      console.error("No changes published. Any previous index was preserved. Try a smaller folder.");
      return 3;
    }

    const { complete, partial, failed } = result.coverage;
    const snapshot = db.snapshot();
    console.log(result.status === "ok" ? "Index ready." : "Partial index published.");
    console.log(`PDFs found: ${complete + partial + failed} | Complete: ${complete} | Partial: ${partial} | Failed: ${failed}`);
    console.log(`New or updated: ${complete - result.unchanged} complete | Unchanged: ${result.unchanged} | Removed: ${result.removed}`);
    if (snapshot.generation === result.generation) {
      const pages = snapshot.documents.reduce((sum, doc) => sum + (doc.pageCount ?? 0), 0);
      console.log(`Physical pages in complete and partial PDFs: ${pages}`);
      const problems = snapshot.documents.filter(doc => doc.status !== "complete");
      for (const doc of problems.slice(0, 5)) {
        const reason = doc.reason === "page_count_limit" ? "exceeds the 500-page processing budget"
          : doc.reason === "encrypted_pdf" ? "password protected" : "could not fully read or extract";
        console.error(`${terminalText(doc.relativePath)} — ${reason}`);
      }
      if (problems.length > 5) console.error(`Additional affected PDFs: ${problems.length - 5}`);
    }
    if (result.status === "ok") return 0;
    console.error("Indexing incomplete. Some documents or pages are unavailable.");
    return 3;
  } finally {
    db.close();
  }
}

import { openRootIndexReadOnly } from "../index/storage.js";
import { searchIndex } from "../search/search.js";
import { terminalText } from "./output.js";

const warningText = {
  partial_index: "Some documents or pages could not be indexed.",
  unverified_source: "Changed or unavailable sources were excluded. Run tracefolio index <folder> again.",
  search_budget: "Search limit reached. Additional matches may exist.",
  excerpt_budget: "Some matches exceeded the excerpt limit.",
};

export async function searchCommand(root: string, query: string): Promise<number> {
  const db = await openRootIndexReadOnly(root);
  try {
    const result = await searchIndex(db, { query });
    if (result.status === "no_matches") {
      console.log("No verified matches found in the last published index.");
      return 0;
    }
    if (result.status === "incomplete") {
      console.error("Search incomplete.");
      for (const warning of result.warnings) console.error(warningText[warning]);
    }
    console.log(`Verified results shown: ${result.hits.length}`);
    if (result.limitReached) console.log("Result limit reached. Additional matches may exist.");
    for (const hit of result.hits) {
      console.log(`\n[${hit.rank}] ${terminalText(hit.relativePath)} | PDF page ${hit.page}`);
      console.log(`    ${terminalText(hit.excerpt)}`);
    }
    return result.status === "incomplete" ? 3 : 0;
  } finally {
    db.close();
  }
}

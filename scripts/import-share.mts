// npm run import:share -- --listing <listing.json> --map <games.json> [--only "Title" ...]
import { createWriteStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import { importShare, type ShareFile } from "../src/lib/import-share";
import { openLibrary } from "../src/lib/library";

const { values: v } = parseArgs({ options: { listing: { type: "string" }, map: { type: "string" }, only: { type: "string", multiple: true } } });
if (!v.listing || !v.map) {
  console.error('Usage: npm run import:share -- --listing <listing.json> --map <games.json> [--only "Game title"]');
  process.exit(1);
}
const dataDir = path.resolve(process.env.DATA_DIR ?? "data");
const files: ShareFile[] = JSON.parse(await readFile(v.listing, "utf8"));
const map = JSON.parse(await readFile(v.map, "utf8"));
const library = await openLibrary(dataDir);
try {
  const report = await importShare({
    files, map, library, dataDir, only: v.only, log: console.log,
    download: async (file, to) => {
      if (!file.url) throw new Error("The listing has no download link for this file.");
      const r = await fetch(file.url, { signal: AbortSignal.timeout(30 * 60_000) });
      if (!r.ok || !r.body) throw new Error(`The download was refused (${r.status}). The link may have expired; make a new listing.`);
      await pipeline(Readable.fromWeb(r.body as Parameters<typeof Readable.fromWeb>[0]), createWriteStream(to));
    },
  });
  await writeFile(path.join(dataDir, "import-report.json"), JSON.stringify(report, null, 2));
  console.log(`Loaded ${report.loaded} files. Skipped ${report.copies} exact copies and ${report.notArt} files that are not marketing material.`);
  if (report.unassigned.length) console.log(`${report.unassigned.length} files belong to no game in the map.`);
  if (report.lost.length) console.log(`${report.lost.length} files could not be read from damaged zips.`);
  if (report.failed.length) console.log(`${report.failed.length} files failed. Run the same command again to retry them.`);
  console.log(`Details: ${path.join(dataDir, "import-report.json")}`);
  process.exitCode = report.failed.length ? 1 : 0;
} finally { await library.close(); }

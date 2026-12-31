// npm run import:brand -- <folder holding brand.json and its files>
import path from "node:path";
import { saveBrand } from "../src/lib/brand";

const from = process.argv[2];
if (!from) {
  console.error("Usage: npm run import:brand -- <folder holding brand.json and its files>");
  process.exit(1);
}
try {
  const b = await saveBrand(path.resolve(from), path.resolve(process.env.DATA_DIR ?? "data"));
  console.log(`Loaded ${b.name}: ${b.markets.map((m) => m.name).join(", ")}`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}

// npm run import:ads -- <partner> <Frame.io share folder link>... [--fixes <file.json>]
// Lists every finished ad in the folders and keeps a small preview of each. The full files stay in Frame.io.
// Run it again to pick up new ads; previews already here are kept. Opens the share in Chrome, as any visitor would.
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { saveAds } from "../src/lib/ads";
import { parseFixes, toAd, type Found, type ShareFile } from "../src/lib/import-ads";

const args = process.argv.slice(2), at = args.indexOf("--fixes");
const fixes = parseFixes(at < 0 ? {} : JSON.parse(await readFile(args.splice(at, 2)[1], "utf8")));
const [partner, ...links] = args;
if (!partner || !links.length) {
  console.error("Usage: npm run import:ads -- <partner> <Frame.io share folder link>... [--fixes <file.json>]");
  process.exit(1);
}
const dataDir = path.resolve(process.env.DATA_DIR ?? "data"), previews = path.join(dataDir, "ads", partner, "previews");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const walk = (o: any, f: (o: any) => void): void => { if (o && typeof o === "object") { f(o); for (const v of Object.values(o)) walk(v, f); } };

const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" }), ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {}) });
type Job = { share: string; id: string; root: string; folders: string[]; count: number | null; tries: number };
const jobs: Job[] = links.map((l) => {
  const m = /^(https:\/\/next\.frame\.io\/share\/[\w-]+\/)([\w-]+)$/.exec(l.split("?")[0]);
  if (!m) throw new Error(`"${l}" is not a link to a folder in a Frame.io share.`);
  return { share: m[1], id: m[2], root: "", folders: [], count: null, tries: 0 };
});
const found = new Map<string, Found>(), short: string[] = [];
let busy = 0, opened = 0;

async function open(j: Job) {
  const seen = new Map<string, any>(), page = await browser.newPage({ viewport: { width: 1500, height: 3000 } });
  const inside = () => [...seen.values()].filter((o) => o.parent?.id === j.id);
  page.on("response", async (r) => {
    if (r.url().includes("/graphql")) try { walk(JSON.parse(await r.text()), (o) => { if (o.id && o.name && /Asset$/.test(o.__typename ?? "")) seen.set(o.id, { ...seen.get(o.id), ...o }); }); } catch { /* a reply that is not a listing */ }
  });
  await page.goto(j.share + j.id, { waitUntil: "domcontentloaded" }).catch(() => {});
  // Long folders load as they scroll. A link's own folder says on the page what it is called and how many folders it holds.
  let text = "", told = 0;
  const folders = () => inside().filter((o) => o.__typename === "FolderAsset").length;
  // Names come first and preview links a moment later, so a file only counts once it has both.
  const whole = () => inside().filter((o) => o.__typename === "FolderAsset" || o.filetype === "application/zip" || o.media?.imageTranscodes || o.media?.videoTranscodes).length;
  for (let i = 0, idle = 0, last = -1; j.count === null ? idle < 75 && !(told && folders() >= told && idle > 8) : i < 45 && whole() < j.count; i++) {
    await wait(400);
    if (i > 10) { await page.mouse.move(700, 1500); await page.mouse.wheel(0, i % 8 ? 2500 : -1500); }
    if (!j.root && !told) { text = await page.innerText("body").catch(() => ""); told = Number(/\n([\d,]+) Folders?\b/.exec(text)?.[1].replace(",", "") ?? 0); }
    idle = whole() === last ? idle + 1 : 0;
    last = whole();
  }
  await wait(400);
  await page.close();
  const root = j.root || /\n\s*([^\n]+?)\s*\n\s*Download All/.exec(text)?.[1] || "Ads", items = inside();
  if (!j.root) console.log(`${root}: ${folders()} folders`);
  if (folders() < told) short.push(`${root}: ${folders()} of ${told} folders`);
  if (j.count !== null && whole() < j.count) {
    if (j.tries < 2) return void jobs.push({ ...j, tries: j.tries + 1 });
    if (items.length < j.count) short.push(`${j.folders.join("/")}: ${items.length} of ${j.count}`);
  }
  for (const o of items) {
    if (o.__typename === "FolderAsset") { if (o.itemCount !== 0) jobs.push({ share: j.share, id: o.id, root, folders: [...j.folders, o.name], count: o.itemCount ?? null, tries: 0 }); continue; }
    const ad = toAd(o as ShareFile, root, j.folders.length ? j.folders : [root], j.share, fixes);
    if (ad) found.set(o.id, ad);
  }
  if (++opened % 25 === 0) console.log(`${opened} folders opened, ${found.size} ads found`);
}
await Promise.all(Array.from({ length: 8 }, async () => {
  for (;;) { const j = jobs.shift(); if (j) { busy++; try { await open(j); } finally { busy--; } } else if (busy) await wait(300); else return; }
}));
await browser.close();
if (!found.size) throw new Error("No ads found. Check the links.");
console.log(`${found.size} ads found. Getting previews.`);

await mkdir(previews, { recursive: true });
const have = new Set(await readdir(previews)), failed: string[] = [];
async function fetched(url: string): Promise<Buffer> {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url); if (r.ok) return Buffer.from(await r.arrayBuffer()); throw new Error(`answered ${r.status}`); } catch (e) { if (i === 2) throw e; await wait(1000 * (i + 1)); }
  }
}
async function keep(name: string, data: Buffer) { await writeFile(path.join(previews, `${name}.part`), data); await rename(path.join(previews, `${name}.part`), path.join(previews, name)); }
async function picture(s: NonNullable<Found["still"]>) {
  let img = sharp(await fetched(s.url));
  if (s.tiles) {
    const { width, height } = await img.metadata(), w = Math.floor(width / s.tiles[0]), h = Math.floor(height / s.tiles[1]), t = s.tile ?? 0;
    img = img.extract({ left: (t % s.tiles[0]) * w, top: Math.floor(t / s.tiles[0]) * h, width: w, height: h });
  }
  return img.resize({ width: 480, height: 860, fit: "inside", withoutEnlargement: true }).webp({ quality: 72 }).toBuffer();
}
const queue = [...found.values()];
let done = 0;
await Promise.all(Array.from({ length: 10 }, async () => {
  for (let f; (f = queue.shift()); ) {
    if (f.still && !have.has(f.ad.still)) try { await keep(f.ad.still, await picture(f.still)); } catch (e) { failed.push(`${f.ad.name}: ${e}`); f.ad.still = ""; }
    if (f.clip && !have.has(f.ad.clip)) try { await keep(f.ad.clip, await fetched(f.clip)); } catch (e) { failed.push(`${f.ad.name}: ${e}`); f.ad.clip = ""; }
    if (++done % 250 === 0) console.log(`${done} of ${found.size} previews done`);
  }
}));
await saveAds(dataDir, partner, [...found.values()].map((f) => f.ad));
const used = new Set([...found.values()].flatMap((f) => [f.ad.still, f.ad.clip]));
if (!short.length && !failed.length) for (const f of have) if (!used.has(f)) await rm(path.join(previews, f));
for (const l of [...short.map((s) => `Not every file could be listed in ${s}`), ...failed.map((s) => `No preview for ${s}`)]) console.warn(l);
console.log(`Loaded ${found.size} ads for ${partner}, ${[...found.values()].filter((f) => !f.ad.still).length} without a preview.`);

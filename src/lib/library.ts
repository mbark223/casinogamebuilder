import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { PGlite } from "@electric-sql/pglite";
import yazl from "yazl";
import { BUILT_SCHEMA } from "./built-schema";
import { cleanAssetPath, slugify, type Category } from "./plan";
import { probe } from "./probe";
import { readiness, type Readiness, type ReadinessAsset } from "./readiness";
import { DiskStorage, type Storage } from "./storage";

// Games and kits know nothing about operators, so any operator can use them later.
const SCHEMA = `
create table if not exists providers (
  id uuid primary key, slug text not null unique, name text not null
);
create table if not exists games (
  id uuid primary key,
  provider_id uuid not null references providers(id),
  slug text not null unique,
  title text not null,
  usage_rights text not null default '',
  placeholder boolean not null default false,
  kit_extra jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists assets (
  id uuid primary key,
  game_id uuid not null references games(id) on delete cascade,
  path text not null,
  category text not null,
  kind text not null,
  mime text not null,
  bytes bigint not null,
  storage_key text not null,
  thumb_key text,
  width int, height int, transparent boolean, duration double precision,
  is_background boolean not null default false,
  problem text,
  created_at timestamptz not null default now(),
  unique (game_id, path)
);
create table if not exists clips (
  id uuid primary key,
  game_id uuid not null references games(id) on delete cascade,
  source text not null, model text not null, prompt text not null, shape text not null,
  seconds int not null, resolution text not null, usd double precision not null,
  status text not null default 'waiting',
  request_id text, error text, storage_key text, bytes bigint,
  created_at timestamptz not null default now()
);`;

export class UserError extends Error {}

export type Asset = ReadinessAsset & { id: string; mime: string; bytes: number; hasThumb: boolean; problem: string | null };
export type Game = {
  id: string; slug: string; title: string; provider: string; providerSlug: string;
  usageRights: string; placeholder: boolean; assets: Asset[]; readiness: Readiness[];
};
export type GameInput = { provider: string; title: string; usageRights?: string; placeholder?: boolean; extra?: Record<string, unknown> };

export type NewClip = { id: string; gameId: string; source: string; model: string; prompt: string; shape: string; seconds: number; resolution: string; usd: number };
export type Clip = NewClip & { status: "waiting" | "ready" | "failed"; requestId: string | null; error: string | null; bytes: number | null; createdAt: string };
type ClipRow = { id: string; game_id: string; source: string; model: string; prompt: string; shape: string; seconds: number; resolution: string; usd: number; status: Clip["status"]; request_id: string | null; error: string | null; storage_key: string | null; bytes: number | string | null; created_at: Date };
const toClip = (r: ClipRow): Clip => ({
  id: r.id, gameId: r.game_id, source: r.source, model: r.model, prompt: r.prompt, shape: r.shape, seconds: r.seconds, resolution: r.resolution, usd: r.usd,
  status: r.status, requestId: r.request_id, error: r.error, bytes: r.bytes === null ? null : Number(r.bytes), createdAt: new Date(r.created_at).toISOString(),
});

type GameRow = { id: string; slug: string; title: string; provider: string; provider_slug: string; usage_rights: string; placeholder: boolean; kit_extra: Record<string, unknown> };
type AssetRow = {
  id: string; game_id: string; path: string; category: Category; kind: Asset["kind"]; mime: string; bytes: number | string; storage_key: string; thumb_key: string | null;
  width: number | null; height: number | null; transparent: boolean | null; duration: number | null; is_background: boolean; problem: string | null;
};

const GAME_SELECT = `select g.*, p.name as provider, p.slug as provider_slug from games g join providers p on p.id = g.provider_id`;
const looksLikeBackground = (file: string) => /(^|[^a-z])(bg|bkg|backgrounds?|backdrop)([^a-z]|$)/i.test(file.replace(/([a-z])([A-Z])/g, "$1 $2"));

const toAsset = (r: AssetRow): Asset => ({
  id: r.id, path: r.path, category: r.category, kind: r.kind, mime: r.mime, bytes: Number(r.bytes), width: r.width, height: r.height,
  transparent: r.transparent, duration: r.duration, isBackground: r.is_background, problem: r.problem, hasThumb: !!r.thumb_key,
});
const toGame = (r: GameRow, rows: AssetRow[]): Game => {
  const assets = rows.map(toAsset);
  return { id: r.id, slug: r.slug, title: r.title, provider: r.provider, providerSlug: r.provider_slug, usageRights: r.usage_rights, placeholder: r.placeholder, assets, readiness: readiness(assets) };
};

export class Library {
  constructor(private db: PGlite, private storage: Storage, private tempDir: string) {}

  async rows<T>(sql: string, params: unknown[] = []) { return (await this.db.query<T>(sql, params)).rows; }

  async saveGame(input: GameInput): Promise<{ id: string; slug: string }> {
    const provider = input.provider.trim(), title = input.title.trim();
    const providerSlug = slugify(provider), titleSlug = slugify(title);
    if (!providerSlug) throw new UserError("Add the provider's name.");
    if (!titleSlug) throw new UserError("Add the game's title.");
    const slug = `${providerSlug}--${titleSlug}`;
    const placeholder = input.placeholder ?? false;

    return this.db.transaction(async (tx) => {
      const existing = (await tx.query<{ id: string; placeholder: boolean }>("select id, placeholder from games where slug = $1", [slug])).rows[0];
      if (existing) {
        if (existing.placeholder !== placeholder) {
          throw new UserError(`${title} already has a ${existing.placeholder ? "placeholder" : "real"} kit. Delete it before uploading a ${placeholder ? "placeholder" : "real"} one.`);
        }
        await tx.query(
          `update games set usage_rights = coalesce(nullif($2, ''), usage_rights), kit_extra = kit_extra || $3::jsonb, updated_at = now() where id = $1`,
          [existing.id, input.usageRights?.trim() ?? "", JSON.stringify(input.extra ?? {})]);
        return { id: existing.id, slug };
      }
      await tx.query("insert into providers (id, slug, name) values ($1, $2, $3) on conflict (slug) do nothing", [randomUUID(), providerSlug, provider]);
      const id = randomUUID();
      await tx.query(
        `insert into games (id, provider_id, slug, title, usage_rights, placeholder, kit_extra)
         values ($1, (select id from providers where slug = $2), $3, $4, $5, $6, $7::jsonb)`,
        [id, providerSlug, slug, title, input.usageRights?.trim() ?? "", placeholder, JSON.stringify(input.extra ?? {})]);
      return { id, slug };
    });
  }

  async saveAsset(gameId: string, rawPath: string, body: Readable): Promise<Asset> {
    const clean = cleanAssetPath(rawPath);
    if (!clean) throw new UserError("This file is not in one of the kit folders.");
    const [game] = await this.rows<{ id: string }>("select id from games where id = $1", [gameId]);
    if (!game) throw new UserError("This game is no longer in the library.");

    const temp = path.join(this.tempDir, randomUUID() + path.posix.extname(clean.path));
    try {
      const hash = createHash("sha256");
      let bytes = 0;
      await pipeline(body, new Transform({ transform(chunk, _e, done) { hash.update(chunk); bytes += chunk.length; done(null, chunk); } }), createWriteStream(temp));
      const info = await probe(temp, clean.path);
      const key = `${gameId}/${hash.digest("hex")}`;
      const thumbKey = info.thumb ? `${key}.thumb.webp` : null;
      await this.storage.putFile(key, temp);
      if (info.thumb) await this.storage.putBytes(thumbKey!, info.thumb);

      const [old] = await this.rows<AssetRow>("select * from assets where game_id = $1 and path = $2", [gameId, clean.path]);
      const [saved] = await this.rows<AssetRow>(
        `insert into assets (id, game_id, path, category, kind, mime, bytes, storage_key, thumb_key, width, height, transparent, duration, is_background, problem)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         on conflict (game_id, path) do update set kind = excluded.kind, mime = excluded.mime, bytes = excluded.bytes, storage_key = excluded.storage_key,
           thumb_key = excluded.thumb_key, width = excluded.width, height = excluded.height, transparent = excluded.transparent,
           duration = excluded.duration, problem = excluded.problem
         returning *`,
        [randomUUID(), gameId, clean.path, clean.category, info.kind, info.mime, bytes, key, thumbKey, info.width, info.height, info.transparent, info.duration,
          clean.category === "key-art" && looksLikeBackground(clean.path), info.problem]);
      if (old) await this.dropUnused(old);
      return toAsset(saved);
    } finally {
      await rm(temp, { force: true });
    }
  }

  private async dropUnused(asset: AssetRow) {
    const [used] = await this.rows("select 1 from assets where storage_key = $1 limit 1", [asset.storage_key]);
    if (used) return;
    await this.storage.remove(asset.storage_key);
    if (asset.thumb_key) await this.storage.remove(asset.thumb_key);
  }

  /** Path to content hash, to spot files that are already in a kit. */
  async assetHashes(gameId: string): Promise<Map<string, string>> {
    const found = await this.rows<{ path: string; storage_key: string }>("select path, storage_key from assets where game_id = $1", [gameId]);
    return new Map(found.map((a) => [a.path, a.storage_key.split("/")[1]]));
  }

  /** Files assets under new paths, all or none. The stored files stay where they are. */
  async moveAssets(moves: { id: string; path: string }[]) {
    await this.db.transaction(async (tx) => {
      for (const m of moves) {
        const clean = cleanAssetPath(m.path);
        if (!clean) throw new UserError("This file is not in one of the kit folders.");
        await tx.query("update assets set path = $2, category = $3 where id = $1", [m.id, clean.path, clean.category]);
      }
    });
  }

  async deleteAsset(id: string) {
    const [gone] = await this.rows<AssetRow>("delete from assets where id = $1 returning *", [id]);
    if (gone) await this.dropUnused(gone);
  }

  async setBackground(id: string, on: boolean) {
    await this.db.query("update assets set is_background = $2 where id = $1 and category = 'key-art'", [id, on]);
  }

  async deleteGame(id: string) {
    const [gone] = await this.rows<{ provider_id: string }>("delete from games where id = $1 returning provider_id", [id]);
    if (!gone) return;
    await this.db.query("delete from providers p where id = $1 and not exists (select 1 from games where provider_id = p.id)", [gone.provider_id]);
    await this.storage.removeAll(id);
  }

  async listProviders() { return this.rows<{ slug: string; name: string }>("select slug, name from providers order by lower(name)"); }

  /** Leaves out "other" files, which can run to thousands and do not affect readiness. */
  async listGames({ search = "", provider = "" }: { search?: string; provider?: string } = {}): Promise<Game[]> {
    const games = await this.rows<GameRow>(
      `${GAME_SELECT} where ($1 = '' or strpos(lower(g.title), lower($1)) > 0 or strpos(lower(p.name), lower($1)) > 0) and ($2 = '' or p.slug = $2)
       order by lower(g.title)`, [search.trim(), provider]);
    const assets = await this.rows<AssetRow>("select * from assets where game_id = any($1::uuid[]) and category <> 'other' order by path", [games.map((g) => g.id)]);
    const byGame = Map.groupBy(assets, (a) => a.game_id);
    return games.map((g) => toGame(g, byGame.get(g.id) ?? []));
  }

  async getGame(slug: string): Promise<Game | null> {
    const [g] = await this.rows<GameRow>(`${GAME_SELECT} where g.slug = $1`, [slug]);
    return g ? toGame(g, await this.rows<AssetRow>("select * from assets where game_id = $1 order by path", [g.id])) : null;
  }

  async gameById(id: string): Promise<Game | null> {
    const [g] = await this.rows<{ slug: string }>("select slug from games where id::text = $1", [id]);
    return g ? this.getGame(g.slug) : null;
  }

  async readAsset(id: string) {
    const [a] = await this.rows<AssetRow>("select * from assets where id = $1", [id]);
    return a ? {
      asset: toAsset(a),
      open: (range?: { start: number; end: number }) => this.storage.open(a.storage_key, range),
      local: () => this.storage.local(a.storage_key),
      openThumb: a.thumb_key ? () => this.storage.open(a.thumb_key!) : null,
    } : null;
  }

  async zipKit(slug: string): Promise<Readable | null> {
    const [g] = await this.rows<GameRow>(`${GAME_SELECT} where g.slug = $1`, [slug]);
    if (!g) return null;
    const assets = await this.rows<AssetRow>("select * from assets where game_id = $1 order by path", [g.id]);
    const folder = `${g.provider_slug}/${slugify(g.title)}`;
    const zip = new yazl.ZipFile();
    const kit = { ...g.kit_extra, title: g.title, provider: g.provider, usageRights: g.usage_rights, ...(g.placeholder ? { placeholder: true } : {}) };
    zip.addBuffer(Buffer.from(JSON.stringify(kit, null, 2)), `${folder}/kit.json`);
    // Kit files are already compressed formats, so store them as they are.
    for (const a of assets) {
      zip.addReadStreamLazy(`${folder}/${a.path}`, { compress: false, size: Number(a.bytes) }, (cb) => cb(null, this.storage.open(a.storage_key)));
    }
    zip.end();
    const out = zip.outputStream as Readable;
    zip.on("error", (e) => out.destroy(e as Error));
    return out;
  }

  async addClip(c: NewClip): Promise<Clip> {
    return toClip((await this.rows<ClipRow>(
      `insert into clips (id, game_id, source, model, prompt, shape, seconds, resolution, usd) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
      [c.id, c.gameId, c.source, c.model, c.prompt, c.shape, c.seconds, c.resolution, c.usd]))[0]);
  }

  async updateClip(id: string, c: { status?: Clip["status"]; requestId?: string; error?: string }): Promise<Clip> {
    return toClip((await this.rows<ClipRow>(
      "update clips set status = coalesce($2, status), request_id = coalesce($3, request_id), error = coalesce($4, error) where id = $1 returning *",
      [id, c.status ?? null, c.requestId ?? null, c.error ?? null]))[0]);
  }

  async listClips(gameId: string) { return (await this.rows<ClipRow>("select * from clips where game_id = $1 order by created_at desc", [gameId])).map(toClip); }

  async saveClip(id: string, body: Readable) {
    const [c] = await this.rows<ClipRow>("select * from clips where id = $1", [id]);
    if (!c) return;
    const temp = path.join(this.tempDir, randomUUID() + ".mp4"), key = `${c.game_id}/clips/${id}.mp4`;
    let bytes = 0;
    try {
      await pipeline(body, new Transform({ transform(chunk, _e, done) { bytes += chunk.length; done(null, chunk); } }), createWriteStream(temp));
      await this.storage.putFile(key, temp);
      await this.db.query("update clips set status = 'ready', storage_key = $2, bytes = $3 where id = $1", [id, key, bytes]);
    } finally { await rm(temp, { force: true }); }
  }

  async readClip(id: string) {
    const [c] = await this.rows<ClipRow>("select * from clips where id = $1 and status = 'ready'", [id]);
    return c ? { clip: toClip(c), open: (range?: { start: number; end: number }) => this.storage.open(c.storage_key!, range) } : null;
  }

  /** A clip that is still being made stays until it ends, because it may already be paid for. */
  async deleteClip(id: string) {
    const [c] = await this.rows<ClipRow>("delete from clips where id = $1 and status <> 'waiting' returning *", [id]);
    if (c?.storage_key) await this.storage.remove(c.storage_key);
  }

  close() { return this.db.close(); }
}

/** The database allows one program at a time, so the app and the importer must not both have it open. */
async function claim(dataDir: string) {
  const file = path.join(dataDir, "in-use");
  const pid = Number(await readFile(file, "utf8").catch(() => ""));
  if (pid && pid !== process.pid) {
    let running = true;
    try { process.kill(pid, 0); } catch (e) { running = (e as NodeJS.ErrnoException).code === "EPERM"; }
    if (running) throw new Error(`The library is already open in another program (process ${pid}). Stop the app or the import first. If nothing is running, delete ${file}.`);
  }
  await writeFile(file, String(process.pid));
}

export async function openLibrary(dataDir: string): Promise<Library> {
  await mkdir(dataDir, { recursive: true });
  await claim(dataDir);
  const temp = path.join(dataDir, "tmp");
  await rm(temp, { recursive: true, force: true });
  await mkdir(temp, { recursive: true });
  await mkdir(path.join(dataDir, "files"), { recursive: true });
  const db = await PGlite.create(path.join(dataDir, "db"));
  await db.exec(SCHEMA);
  await db.exec(BUILT_SCHEMA);
  return new Library(db, new DiskStorage(path.join(dataDir, "files")), temp);
}

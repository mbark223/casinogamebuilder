"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { planKits, slugify, type PlannedKit } from "@/lib/plan";

type Kit = PlannedKit & {
  include: boolean; usageRights: string; placeholder: boolean; extra: Record<string, unknown>; note: string;
  state: "review" | "uploading" | "done" | "failed"; sent: number; errors: string[]; slug: string;
};
type Picked = { path: string; file: File };

const PARALLEL = 3;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

async function readKit(plan: PlannedKit, files: Map<string, File>): Promise<Kit> {
  const kit: Kit = { ...plan, include: true, usageRights: "", placeholder: false, extra: {}, note: plan.kitJson ? "" : "No kit.json, so names come from the folders.", state: "review", sent: 0, errors: [], slug: "" };
  if (!plan.kitJson) return kit;
  try {
    const { title, provider, usageRights, usage_rights, placeholder, ...extra } = JSON.parse(await files.get(plan.kitJson)!.text());
    return { ...kit, title: str(title) || kit.title, provider: str(provider) || kit.provider, usageRights: str(usageRights) || str(usage_rights), placeholder: placeholder === true, extra };
  } catch {
    return { ...kit, note: "kit.json could not be read, so names come from the folders." };
  }
}

async function walk(entry: FileSystemEntry): Promise<Picked[]> {
  if (entry.isFile) {
    const file = await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no));
    return [{ path: entry.fullPath.slice(1), file }];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const out: Picked[] = [];
  // readEntries returns at most 100 at a time.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
    if (!batch.length) return out;
    for (const e of batch) out.push(...(await walk(e)));
  }
}

async function send(url: string, init: RequestInit) {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "The upload failed.");
  return body;
}

export function Uploader({ existing }: { existing: string[] }) {
  const [kits, setKits] = useState<Kit[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const files = useRef(new Map<string, File>());
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.setAttribute("webkitdirectory", ""); }, []);
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [busy]);

  const patch = (root: string, change: Partial<Kit> | ((k: Kit) => Partial<Kit>)) =>
    setKits((all) => all.map((k) => (k.root === root ? { ...k, ...(typeof change === "function" ? change(k) : change) } : k)));

  async function review(picked: Picked[]) {
    files.current = new Map(picked.map((p) => [p.path, p.file]));
    const plan = planKits(picked.map((p) => p.path));
    setSkipped(plan.skipped);
    setKits(await Promise.all(plan.kits.map((k) => readKit(k, files.current))));
    setMessage(plan.kits.length ? "" : "No kits found in that folder. A kit is a game folder holding at least one of: logo, key-art, symbols, reel, audio, recordings.");
  }

  async function upload() {
    setBusy(true);
    for (const kit of kits.filter((k) => k.include && k.state !== "done")) {
      patch(kit.root, { state: "uploading", sent: 0, errors: [] });
      try {
        const { provider, title, usageRights, placeholder, extra } = kit;
        const game = await send("/api/games", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider, title, usageRights, placeholder, extra }) });
        const queue = [...kit.files];
        const errors: string[] = [];
        await Promise.all(Array.from({ length: PARALLEL }, async () => {
          for (let f = queue.shift(); f; f = queue.shift()) {
            try {
              await send(`/api/games/${game.id}/files?path=${encodeURIComponent(f.path)}`, { method: "PUT", body: files.current.get(f.source) });
            } catch (e) { errors.push(`${f.path}: ${(e as Error).message}`); }
            patch(kit.root, (k) => ({ sent: k.sent + 1 }));
          }
        }));
        patch(kit.root, { state: errors.length ? "failed" : "done", errors, slug: game.slug });
      } catch (e) {
        patch(kit.root, { state: "failed", errors: [(e as Error).message] });
      }
    }
    setBusy(false);
  }

  const slugOf = (k: Kit) => `${slugify(k.provider)}--${slugify(k.title)}`;
  const waiting = kits.filter((k) => k.include && k.state !== "done");
  const nameless = waiting.some((k) => !slugify(k.provider) || !slugify(k.title));
  const same = waiting.length !== new Set(waiting.map(slugOf)).size;
  const finished = kits.filter((k) => k.state === "done").length;

  return (
    <>
      <h1>Upload kits</h1>
      <div className={`drop${over ? " over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={async (e) => {
          e.preventDefault(); setOver(false);
          if (busy) return;
          const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry()).filter((x) => x !== null);
          try { await review((await Promise.all(entries.map(walk))).flat()); }
          catch { setMessage("That folder could not be read. Try choosing it with the button."); }
        }}>
        <p><b>Drop a folder here</b><br />One game&rsquo;s kit, a provider&rsquo;s folder, or a folder of providers.</p>
        <button className="button" disabled={busy} onClick={() => input.current?.click()}>Choose folder</button>
        <input ref={input} id="folder" type="file" multiple hidden onChange={(e) => {
          const picked = [...(e.target.files ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
          e.target.value = "";
          if (picked.length) void review(picked);
        }} />
      </div>
      {message && <p className="warn" role="alert">{message}</p>}
      {!kits.length && (
        <section className="layout">
          <h2>How a kit folder is laid out</h2>
          <pre>{`provider/game-title/
  kit.json      title, provider, usageRights
  logo/         game logo, transparent
  key-art/      hero art and backgrounds
  symbols/      reel symbols, transparent
  reel/         reel frame and layout
  audio/        spin, win and theme sounds
  recordings/   pre-approved gameplay recordings`}</pre>
        </section>
      )}
      {!!kits.length && (
        <section>
          <h2>{kits.length === 1 ? "1 kit found" : `${kits.length} kits found`}</h2>
          <ul className="kits">
            {kits.map((k) => {
              const locked = busy || k.state === "done";
              return (
                <li key={k.root} className={k.include ? "" : "off"}>
                  <label className="pick"><input type="checkbox" checked={k.include} disabled={locked} onChange={(e) => patch(k.root, { include: e.target.checked })} /><span className="sr">Upload {k.title}</span></label>
                  <label><span>Provider</span><input value={k.provider} disabled={locked} aria-invalid={k.include && !slugify(k.provider)} onChange={(e) => patch(k.root, { provider: e.target.value })} /></label>
                  <label><span>Game</span><input value={k.title} disabled={locked} aria-invalid={k.include && !slugify(k.title)} onChange={(e) => patch(k.root, { title: e.target.value })} /></label>
                  <div className="status">
                    {k.state === "review" && <p>{k.files.length} files{k.placeholder && <b className="flag">Placeholder</b>}</p>}
                    {k.state === "uploading" && <><progress value={k.sent} max={k.files.length || 1} /><p>{k.sent} of {k.files.length} files</p></>}
                    {k.state === "done" && <p>Uploaded. <Link href={`/games/${encodeURIComponent(k.slug)}`}>Open game</Link></p>}
                    {k.state === "failed" && <div className="warn" role="alert">{k.errors.map((e) => <p key={e}>{e}</p>)}</div>}
                    {k.state === "review" && existing.includes(slugOf(k)) && <p className="muted">Already in the library. New files are added, and files with the same name are replaced.</p>}
                    {k.state === "review" && k.note && <p className="muted">{k.note}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
          {!!skipped.length && (
            <details><summary>{skipped.length === 1 ? "1 file is" : `${skipped.length} files are`} outside the kit folders and will not be uploaded</summary>
              <ul>{skipped.slice(0, 200).map((s) => <li key={s}>{s}</li>)}</ul></details>
          )}
          {nameless && <p className="warn">Add a provider and a game name to every kit you are uploading.</p>}
          {same && <p className="warn">Two of these kits have the same provider and game name. Rename or untick one.</p>}
          {waiting.length > 0 && <button className="button" disabled={busy || nameless || same} onClick={upload}>{busy ? "Uploading" : kits.some((k) => k.state === "failed") ? "Try again" : waiting.length === 1 ? "Upload 1 kit" : `Upload ${waiting.length} kits`}</button>}
          {!busy && finished > 0 && <p role="status">{finished === 1 ? "1 kit" : `${finished} kits`} uploaded. <Link href="/">See all games</Link></p>}
        </section>
      )}
    </>
  );
}

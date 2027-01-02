"use client";
import { useEffect, useState } from "react";
import type { Clip } from "@/lib/library";
import { MODELS, MOVES, SHAPES } from "@/lib/motion";

type Props = { game: { id: string; slug: string; title: string }; blocked: boolean; askPaid: boolean; first: Clip[]; art: { id: string; name: string }[] };
const call = async (url: string, init?: RequestInit) => {
  const res = await fetch(url, init), body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? "That did not work. Try again.");
  return body;
};
const post = (url: string, body: unknown) => call(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export function Motion({ game, blocked, askPaid, first, art }: Props) {
  const [clips, setClips] = useState(first);
  const [order, setOrder] = useState({ assetId: art[0]?.id ?? "", model: MODELS[0].id, move: "alive", shape: "9:16", seconds: 5, resolution: "720p", direction: "" });
  const [price, setPrice] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [paidPassword, setPaidPassword] = useState("");
  const model = MODELS.find((m) => m.id === order.model)!;
  const waiting = clips.some((c) => c.status === "waiting");

  // Any change makes the shown price out of date.
  const set = (change: Partial<typeof order>) => { setOrder({ ...order, ...change }); setPrice(null); setError(""); };
  const pickModel = (id: string) => {
    const m = MODELS.find((x) => x.id === id)!;
    set({ model: id, seconds: Math.min(Math.max(order.seconds, m.seconds.min), m.seconds.max), resolution: m.resolutions.includes(order.resolution) ? order.resolution : m.resolutions[0] });
  };
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(""); try { await work(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };
  const reload = async () => setClips(await call(`/api/clips?game=${game.id}`));

  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => { reload().catch(() => {}); }, 5000);
    return () => clearInterval(t);
  }, [waiting]);

  return (
    <>
      <section className="motion">
        <div>
          <h2>Picture</h2>
          {art.length ? (
            <ul className="pictures">{art.map((a) => (
              <li key={a.id}><label title={a.name}><input type="radio" name="art" checked={order.assetId === a.id} onChange={() => set({ assetId: a.id })} />
                <img src={`/api/assets/${a.id}?thumb`} alt={a.name} loading="lazy" style={{ aspectRatio: order.shape.replace(":", " / ") }} /></label></li>
            ))}</ul>
          ) : <p>This kit has no key art with a solid background to animate.</p>}
          <p className="muted small">Pictures are shown cropped the way the clip will be.</p>
        </div>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => setPrice((await post("/api/clips/price", order)).usd)); }}>
          <h2>Clip</h2>
          <label><span>Movement</span><select value={order.move} onChange={(e) => set({ move: e.target.value })}>{MOVES.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
          <p className="muted small">{MOVES.find((m) => m.id === order.move)!.what}</p>
          <label><span>Shape</span><select value={order.shape} onChange={(e) => set({ shape: e.target.value })}>{SHAPES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label><span>Model</span><select value={order.model} onChange={(e) => pickModel(e.target.value)}>{MODELS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
          <p className="muted small">{model.note}</p>
          <div className="pair">
            <label><span>Seconds ({model.seconds.min} to {model.seconds.max})</span><input type="number" min={model.seconds.min} max={model.seconds.max} step={1} required value={order.seconds || ""} onChange={(e) => set({ seconds: Number(e.target.value) })} /></label>
            <label><span>Resolution</span><select value={order.resolution} onChange={(e) => set({ resolution: e.target.value })}>{model.resolutions.map((r) => <option key={r}>{r}</option>)}</select></label>
          </div>
          <label><span>Extra direction (optional)</span><input maxLength={500} value={order.direction} placeholder="The lanterns sway slightly" onChange={(e) => set({ direction: e.target.value })} /></label>
          <p className="muted small">Every clip is also told to keep the art, lettering and symbols exactly as they are, and to add no text, money or wins.</p>
          {price !== null && askPaid && <label><span>Password for paid clips</span><input type="password" autoComplete="off" value={paidPassword} onChange={(e) => setPaidPassword(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} /></label>}
          {price === null
            ? <button className="button" disabled={busy || blocked || !art.length}>{busy ? "Checking the price" : "Check the price"}</button>
            : <button type="button" className="button" disabled={busy || (askPaid && !paidPassword)} onClick={() => run(async () => { await post("/api/clips", { ...order, game: game.slug, agreedUsd: price, paidPassword }); setPrice(null); await reload(); })}>{busy ? "Starting" : `Make this clip for about $${price.toFixed(2)}`}</button>}
          {error && <p className="warn" role="alert">{error}</p>}
        </form>
      </section>
      <section>
        <h2>Clips <span className="muted">{clips.length || "none yet"}</span></h2>
        <ul className="files recordings">{clips.map((c) => (
          <li key={c.id}>
            {c.status === "ready" ? <div className="preview"><video src={`/api/clips/${c.id}`} controls loop muted playsInline preload="auto" /></div>
              : <div className="preview" role="status">{c.status === "waiting" ? "Being made" : "Not made"}</div>}
            <p className="name">{c.source.split("/").at(-1)}</p>
            <p className="muted">{c.model} · {c.shape} · {c.seconds} s · {c.resolution}{c.status !== "failed" && ` · about $${c.usd.toFixed(2)}`}</p>
            {c.error && <p className="warn">{c.error}</p>}
            {c.status === "ready" && <p className="muted">Made with AI from kit art. Check every frame before use.</p>}
            <details><summary>Instructions sent</summary><p className="prompt">{c.prompt}</p></details>
            {c.status !== "waiting" && <div className="actions">
              {c.status === "ready" ? <a href={`/api/clips/${c.id}?download`} download>Download</a> : <span />}
              <button disabled={busy} onClick={() => confirm("Delete this clip?") && run(async () => { await call(`/api/clips/${c.id}`, { method: "DELETE" }); await reload(); })}>Delete</button>
            </div>}
          </li>
        ))}</ul>
      </section>
    </>
  );
}

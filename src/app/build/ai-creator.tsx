"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AGES, AI_REMINDER, AI_MODELS, checkLook, checkScript, MAX_LOOK, MAX_SCRIPT, MOODS, PLACES, wordsThatFit } from "@/lib/persona";

type Props = { partner: string; brand: string; game: string; market: { id: string; name: string; offer: "required" | "never" }; connected: boolean; askPaid: boolean };
const post = async (url: string, body: unknown) => {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), back = await res.json().catch(() => null);
  if (!res.ok) throw new Error(back?.error ?? "That did not work. Try again.");
  return back;
};

/** Describe someone, write their words, then make the clip. The server keeps the spending limits. */
export function AiCreator({ partner, brand, game, market, connected, askPaid }: Props) {
  const router = useRouter();
  const [who, setWho] = useState({ look: "", age: AGES[1] as string, place: PLACES[0].id as string, mood: MOODS[0].id as string, model: AI_MODELS[0].id, seconds: 8, script: `Have you seen ${game}? It's on ${brand}. Open the app and take a look.` });
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [paidPassword, setPaidPassword] = useState("");
  const set = (part: Partial<typeof who>) => { setWho({ ...who, ...part }); setError(""); };
  const model = AI_MODELS.find((m) => m.id === who.model)!, never = market.offer === "never" ? market.name : null;
  const problems = [...checkLook(who.look), ...checkScript(who.script, who.seconds, never)];
  async function make() {
    setBusy(true); setError("");
    try { await post("/api/creators/ai", { ...who, partner, market: market.id, paidPassword }); router.refresh(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  if (!connected) return <p className="muted">To make a creator with AI, connect fal: put <code>FAL_KEY</code> in <code>.env.local</code> and restart the app.</p>;
  return (
    <div className="ai">
      <div className="two">
        <label><span>Age</span><select value={who.age} onChange={(e) => set({ age: e.target.value })}>{AGES.map((a) => <option key={a} value={a}>{a[0].toUpperCase() + a.slice(1)}</option>)}</select></label>
        <label><span>Place</span><select value={who.place} onChange={(e) => set({ place: e.target.value })}>{PLACES.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label><span>Manner</span><select value={who.mood} onChange={(e) => set({ mood: e.target.value })}>{MOODS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label><span>Model</span><select value={who.model} onChange={(e) => { const m = AI_MODELS.find((x) => x.id === e.target.value)!; set({ model: m.id, seconds: Math.min(m.seconds.max, who.seconds) }); }}>{AI_MODELS.map((m) => <option key={m.id} value={m.id}>{m.name}, {m.note}</option>)}</select></label>
      </div>
      <label><span>What they look like, if you want to say. Invent someone, never a real person</span><input value={who.look} maxLength={MAX_LOOK} placeholder="short graying hair, glasses, denim shirt" onChange={(e) => set({ look: e.target.value })} /></label>
      <label><span>What they say</span><textarea rows={3} value={who.script} maxLength={MAX_SCRIPT} onChange={(e) => set({ script: e.target.value })} /></label>
      <label className="short"><span>Length in seconds</span><input type="number" min={model.seconds.min} max={model.seconds.max} step={1} value={who.seconds} onChange={(e) => set({ seconds: Number(e.target.value) })} /></label>
      <p className="muted small">About {wordsThatFit(who.seconds)} words fit. The creator isn&apos;t a real player, so the words can&apos;t claim to have played or won. {AI_REMINDER}</p>
      {!!problems.length && <ul className="why warn">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {askPaid && <label className="short"><span>Password for paid clips</span><input type="password" autoComplete="off" value={paidPassword} onChange={(e) => setPaidPassword(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} /></label>}
      <p><button type="button" className="button quiet" disabled={busy || !!problems.length || (askPaid && !paidPassword)} onClick={make}>{busy ? "Starting…" : "Make the clip"}</button></p>
      {error && <p className="warn" role="alert">{error}</p>}
    </div>
  );
}

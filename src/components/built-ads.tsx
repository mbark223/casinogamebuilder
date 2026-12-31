"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SIZES } from "@/lib/ad-rules";
import type { Built } from "@/lib/built";

function Tile({ a, market, reuse }: { a: Built; market: string; reuse?: boolean }) {
  const router = useRouter(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const url = `/api/built/${a.id}`, s = SIZES[a.size], held = a.problems.length > 0;
  async function call(init: RequestInit) {
    setBusy(true); setError("");
    const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init }).catch(() => null);
    if (!res?.ok) setError((await res?.json().catch(() => null))?.error ?? "That did not work. Try again.");
    setBusy(false);
    router.refresh();
  }
  return (
    <li className={held ? "held" : ""}>
      <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={`${a.gameTitle}, ${market}, ${s.name}: ${a.input.headline}`} loading="lazy" /></a>
      <p><b>{s.name}</b> <span className="muted">{s.width} × {s.height}</span></p>
      <p className="muted">{reuse && `${a.gameTitle} · `}{a.input.places.join(", ") || market}{a.input.ends && ` · until ${a.input.ends}`}</p>
      {held ? <><p className="state no">Held back</p><ul className="why">{a.problems.map((p) => <li key={p}>{p}</li>)}</ul></>
        : <p className={`state ${a.approved ? "yes" : ""}`}>{a.approved ? "Approved" : "Passed the checks"}</p>}
      {!!a.notes.length && <ul className="why muted">{a.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      <div className="actions">
        {!held && (a.approved ? <><a href={`${url}?download`} download>Download</a><button disabled={busy} onClick={() => call({ method: "PATCH", body: JSON.stringify({ approved: false }) })}>Undo approval</button></>
          : <button disabled={busy} onClick={() => call({ method: "PATCH", body: JSON.stringify({ approved: true }) })}>Approve</button>)}
        {reuse && <Link href={`/build?set=${a.setId}`}>Reuse</Link>}
        <button disabled={busy} onClick={() => confirm("Delete this ad?") && call({ method: "DELETE" })}>Delete</button>
      </div>
      {error && <p className="warn" role="alert">{error}</p>}
    </li>
  );
}

export const BuiltAds = ({ ads, markets, reuse }: { ads: Built[]; markets: Record<string, string>; reuse?: boolean }) => (
  <ul className="built">{ads.map((a) => <Tile key={a.id} a={a} market={markets[a.market] ?? a.market} reuse={reuse} />)}</ul>
);

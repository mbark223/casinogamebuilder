"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AD_FORMATS, sizeOf } from "@/lib/ad-rules";
import type { Built } from "@/lib/built";

/** The files each ad network takes, kept in step with NETWORKS in playable.ts. */
const FILES = [["mraid", "ironSource, Unity, AppLovin"], ["moloco", "Moloco"], ["meta", "Meta"], ["snapchat", "Snapchat"]] as const;

function Preview({ a, url, alt }: { a: Built; url: string; alt: string }) {
  if (a.state !== "done") return <div className="wait" role="status">{a.state === "failed" ? "No video" : <><progress value={a.progress} aria-label={alt} />{a.progress ? `Making the video, ${Math.round(a.progress * 100)}%` : "Waiting for its turn"}</>}</div>;
  if (a.format === "playable") return <><iframe className="playable" src={url} title={alt} sandbox="allow-scripts" loading="lazy" /><p><a href={url} target="_blank" rel="noreferrer">Open it full size</a></p></>;
  if (a.format !== "static") return <video src={url} controls playsInline preload="metadata" aria-label={alt} />;
  return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={alt} loading="lazy" /></a>;
}

function Tile({ a, market, reuse }: { a: Built; market: string; reuse?: boolean }) {
  const router = useRouter(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const url = `/api/built/${a.id}`, s = sizeOf(a.size), held = a.problems.length > 0;
  async function call(init: RequestInit) {
    setBusy(true); setError("");
    const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init }).catch(() => null);
    if (!res?.ok) setError((await res?.json().catch(() => null))?.error ?? "That did not work. Try again.");
    setBusy(false);
    router.refresh();
  }
  /** Some networks turn a playable down, so ask for the file here and show the reason in place. */
  async function save(network: string) {
    setBusy(true); setError("");
    const res = await fetch(`${url}?download=${network}`).catch(() => null);
    if (res?.ok) {
      const link = document.createElement("a"), at = URL.createObjectURL(await res.blob());
      link.href = at; link.download = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "playable.html";
      link.click();
      setTimeout(() => URL.revokeObjectURL(at), 10_000);
    } else setError((await res?.text().catch(() => "")) || "That did not work. Try again.");
    setBusy(false);
  }
  return (
    <li className={held ? "held" : ""}>
      <Preview a={a} url={url} alt={`${a.gameTitle}, ${market}, ${s.name}: ${a.input.headline}`} />
      <p><b>{a.format === "static" || a.format === "playable" ? s.name : `${AD_FORMATS[a.format].name}, ${s.name}`}</b> <span className="muted">{s.about}</span></p>
      <p className="muted">{reuse && `${a.gameTitle} · `}{a.input.places.join(", ") || market}{a.input.ends && ` · until ${a.input.ends}`}</p>
      {held ? <><p className="state no">{a.state === "failed" ? "Not made" : "Held back"}</p><ul className="why">{a.problems.map((p) => <li key={p}>{p}</li>)}</ul></>
        : a.state === "done" && <p className={`state ${a.approved ? "yes" : ""}`}>{a.approved ? "Approved" : "Passed the checks"}</p>}
      {!!a.notes.length && <ul className="why muted">{a.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      <div className="actions">
        {!held && a.state === "done" && (a.approved ? <>{a.format === "playable" ? FILES.map(([id, name]) => <button key={id} disabled={busy} onClick={() => save(id)}>For {name}</button>) : <a href={`${url}?download`} download>Download</a>}<button disabled={busy} onClick={() => call({ method: "PATCH", body: JSON.stringify({ approved: false }) })}>Undo approval</button></>
          : <button disabled={busy} onClick={() => call({ method: "PATCH", body: JSON.stringify({ approved: true }) })}>Approve</button>)}
        {reuse && <Link href={`/build?set=${a.setId}`}>Reuse</Link>}
        <button disabled={busy} onClick={() => confirm("Delete this ad?") && call({ method: "DELETE" })}>Delete</button>
      </div>
      {error && <p className="warn" role="alert">{error}</p>}
    </li>
  );
}

export function BuiltAds({ ads, markets, reuse }: { ads: Built[]; markets: Record<string, string>; reuse?: boolean }) {
  const router = useRouter(), making = ads.some((a) => a.state === "making");
  useEffect(() => {
    if (!making) return;
    const timer = setInterval(() => router.refresh(), 2000);
    return () => clearInterval(timer);
  }, [making, router]);
  return <ul className="built">{ads.map((a) => <Tile key={a.id} a={a} market={markets[a.market] ?? a.market} reuse={reuse} />)}</ul>;
}

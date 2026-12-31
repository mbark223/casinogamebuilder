"use client";
import { useState } from "react";

type Row = { id: string; title: string; provider: string; ready: boolean; live: string[]; ran: string[] };

export function LiveTable({ partner, places, games }: { partner: string; places: string[]; games: Row[] }) {
  const [live, setLive] = useState(() => Object.fromEntries(games.map((g) => [g.id, g.live]))), [error, setError] = useState("");
  async function flip(g: Row, place: string, on: boolean) {
    const put = (yes: boolean) => setLive((l) => ({ ...l, [g.id]: yes ? [...l[g.id], place] : l[g.id].filter((p) => p !== place) }));
    put(on); setError("");
    const res = await fetch("/api/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ partner, gameId: g.id, place, on }) }).catch(() => null);
    if (!res?.ok) { put(!on); setError(`${g.title} in ${place} was not saved. Try again.`); }
  }
  return (
    <>
      {error && <p className="warn" role="alert">{error}</p>}
      <div className="scroll"><table className="live">
        <thead><tr><th scope="col">Game</th>{places.map((p) => <th scope="col" key={p}>{p}</th>)}</tr></thead>
        <tbody>{games.map((g) => (
          <tr key={g.id}>
            <th scope="row"><b>{g.title}</b><br /><span className="muted small">{g.provider}{!g.ready && " · kit not ready for statics"}{!!g.ran.length && ` · has run in ${g.ran.join(", ")}`}</span></th>
            {places.map((p) => <td key={p}><label className="tick"><input type="checkbox" checked={live[g.id].includes(p)} onChange={(e) => flip(g, p, e.target.checked)} /><span className="sr">{g.title} is live in {p}</span></label></td>)}
          </tr>))}</tbody>
      </table></div>
    </>
  );
}

"use client";
import { useRef, useState } from "react";

type Row = { id: string; title: string; provider: string; ready: boolean; live: string[]; ran: string[] };
type Cell = [gameId: string, place: string];
const key = ([id, place]: Cell) => `${id} ${place}`;

/** Ticked when all of its boxes are, and half ticked when only some are. */
function All({ cells, live, name, onChange }: { cells: Cell[]; live: Set<string>; name: string; onChange: (on: boolean) => void }) {
  const n = cells.filter((c) => live.has(key(c))).length, all = n === cells.length;
  return <label className="tick"><input type="checkbox" ref={(el) => { if (el) el.indeterminate = n > 0 && !all; }} checked={all} onChange={() => onChange(!all)} /><span className="sr">{name}</span></label>;
}

export function LiveTable({ partner, places, games }: { partner: string; places: string[]; games: Row[] }) {
  const [live, setLive] = useState(() => new Set(games.flatMap((g) => g.live.map((p) => key([g.id, p])))));
  const [error, setError] = useState(""), [last, setLast] = useState<{ cells: Cell[]; on: boolean } | null>(null);
  // Saved one after another, so that a quick second click can't be overtaken by the first.
  const line = useRef(Promise.resolve());
  const rows = (id: string): Cell[] => places.map((p) => [id, p]), column = (p: string): Cell[] => games.map((g) => [g.id, p]), every = games.flatMap((g) => rows(g.id));

  function set(wanted: Cell[], on: boolean, undo = false) {
    // Only boxes that really change are sent and can be undone, so undo never touches the ones ticked before.
    const cells = wanted.filter((c) => live.has(key(c)) !== on);
    if (!cells.length) return;
    const put = (yes: boolean) => setLive((l) => { const next = new Set(l); for (const c of cells) if (yes) next.add(key(c)); else next.delete(key(c)); return next; });
    put(on); setError(""); setLast(!undo && wanted.length > 1 ? { cells, on } : null);
    line.current = line.current.then(async () => {
      const res = await fetch("/api/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ partner, cells, on }) }).catch(() => null);
      if (res?.ok) return;
      const [id, place] = cells[0];
      put(!on); setLast(null);
      setError(`${cells.length === 1 ? `${games.find((g) => g.id === id)!.title} in ${place} was` : `Those ${cells.length} boxes were`} not saved. Try again.`);
    });
  }
  return (
    <>
      {error && <p className="warn" role="alert">{error}</p>}
      <div className="scroll"><table className="live">
        <thead><tr><th scope="col">Game</th><th scope="col">All places</th>{places.map((p) => <th scope="col" key={p}>{p}</th>)}</tr></thead>
        <tbody>
          <tr className="all">
            <th scope="row"><b>All games</b><br /><span className="muted small">Ticks or clears the whole column</span></th>
            <td><All cells={every} live={live} name="All games are live in all places" onChange={(on) => set(every, on)} /></td>
            {places.map((p) => <td key={p}><All cells={column(p)} live={live} name={`All games are live in ${p}`} onChange={(on) => set(column(p), on)} /></td>)}
          </tr>
          {games.map((g) => (
          <tr key={g.id}>
            <th scope="row"><b>{g.title}</b><br /><span className="muted small">{g.provider}{!g.ready && " · kit not ready for statics"}{!!g.ran.length && ` · has run in ${g.ran.join(", ")}`}</span></th>
            <td><All cells={rows(g.id)} live={live} name={`${g.title} is live in all places`} onChange={(on) => set(rows(g.id), on)} /></td>
            {places.map((p) => <td key={p}><label className="tick"><input type="checkbox" checked={live.has(key([g.id, p]))} onChange={(e) => set([[g.id, p]], e.target.checked)} /><span className="sr">{g.title} is live in {p}</span></label></td>)}
          </tr>))}</tbody>
      </table></div>
      <div className="undo" role="status">{last && <><span>{last.cells.length} {last.cells.length === 1 ? "box" : "boxes"} {last.on ? "ticked" : "cleared"}.</span> <button type="button" onClick={() => set(last.cells, !last.on, true)}>Undo</button></>}</div>
    </>
  );
}

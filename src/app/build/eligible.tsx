// Every live game against every format: a link to build it, or what its kit still needs.
import Link from "next/link";
import { AD_FORMATS, type AdFormat } from "@/lib/ad-rules";
import type { Game } from "@/lib/library";
import { list } from "@/lib/readiness";

const FORMATS = Object.keys(AD_FORMATS) as AdFormat[];
const of = (g: Game, f: AdFormat) => g.readiness.find((r) => r.format === f)!;
/** The counts in brackets are on the game's own page. */
const short = (missing: string[]) => list(missing.map((m) => m.replace(/ \(.*\)$/, "").replace(" of 10 seconds or more", "")));

export function Eligible({ partner, games, only }: { partner: string; games: Game[]; only: string }) {
  const real = games.filter((g) => !g.placeholder), picked = FORMATS.find((f) => f === only), shown = picked ? real.filter((g) => of(g, picked).ready) : real;
  const href = (more = "") => `/build?partner=${partner}${more}`;
  return (
    <section aria-labelledby="eligible">
      <h2 id="eligible">What each game can make</h2>
      <nav className="only" aria-label="Show games that can make">
        <Link href={href()} aria-current={picked ? undefined : "true"}>All games {real.length}</Link>
        {FORMATS.map((f) => <Link key={f} href={href(`&can=${f}`)} aria-current={picked === f ? "true" : undefined}>{AD_FORMATS[f].name} {real.filter((g) => of(g, f).ready).length}</Link>)}
      </nav>
      {shown.length ? <div className="scroll"><table className="eligible">
        <thead><tr><th scope="col">Game</th>{FORMATS.map((f) => <th scope="col" key={f}>{AD_FORMATS[f].name}</th>)}</tr></thead>
        <tbody>{shown.map((g) => (
          <tr key={g.id}>
            <th scope="row"><Link href={`/games/${g.slug}`}>{g.title}</Link><br /><span className="muted small">{g.provider}</span></th>
            {FORMATS.map((f) => { const r = of(g, f); return <td key={f}>{r.ready
              ? <Link className="can" href={href(`&game=${g.id}&format=${f}`)}>✓ Build<span className="sr"> {AD_FORMATS[f].name} for {g.title}</span></Link>
              : <span className="muted small">Needs {short(r.missing)}</span>}</td>; })}
          </tr>))}</tbody>
      </table></div> : <p className="empty">No live game has a kit for this yet.</p>}
    </section>
  );
}

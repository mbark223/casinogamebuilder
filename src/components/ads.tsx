import Link from "next/link";
import { AD_FORMATS, type Ad, type Campaign } from "@/lib/ads";

const when = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const facts = (a: Ad) => [a.width && `${a.width} × ${a.height}`, a.seconds && `${a.seconds} s`, a.place].filter(Boolean).join(" · ");

function Tile({ a, partner, market }: { a: Ad; partner: string; market: string }) {
  const url = (f: string) => `/api/ads/${partner}/${f}`, what = `${market} ${AD_FORMATS[a.format].toLowerCase()}`;
  return (
    <li className={a.warning ? "ad flagged" : "ad"}>
      <div className="preview">
        {a.clip ? <video src={url(a.clip)} poster={a.still ? url(a.still) : undefined} controls playsInline preload="none" aria-label={what} />
          : a.still ? <a href={a.link} target="_blank" rel="noreferrer"><img src={url(a.still)} alt={what} loading="lazy" /></a>
          : <a href={a.link} target="_blank" rel="noreferrer" className="file">No preview</a>}
      </div>
      <p><b>{market}</b> {AD_FORMATS[a.format]}</p>
      <p className="muted">{facts(a)}</p>
      {a.warning && <p className="warn">{a.warning}</p>}
      <p><a href={a.link} target="_blank" rel="noreferrer" title={a.name}>Open full ad</a></p>
    </li>
  );
}

/** Finished ads by campaign. `markets` names each market id from the partner's record. */
export function Campaigns({ list, partner, markets }: { list: Campaign[]; partner: string; markets: Record<string, string> }) {
  const order = Object.keys(markets), rank = (a: Ad) => (order.indexOf(a.market) + 1 || 99) * 10 + Object.keys(AD_FORMATS).indexOf(a.format);
  return list.map((c) => (
    <section key={c.campaign} className="campaign">
      <h3>{c.campaign}</h3>
      <p className="muted">{when(c.made)} · {c.ads.length === 1 ? "1 ad" : `${c.ads.length} ads`}{[...new Set(c.ads.flatMap((a) => a.games))].map((g) => <span key={g}> · <Link href={`/ads?partner=${partner}&game=${encodeURIComponent(g)}`}>{g}</Link></span>)}</p>
      <ul className="ads">{[...c.ads].sort((a, b) => rank(a) - rank(b)).map((a) => <Tile key={a.id} a={a} partner={partner} market={markets[a.market] ?? "Market not labeled"} />)}</ul>
    </section>
  ));
}

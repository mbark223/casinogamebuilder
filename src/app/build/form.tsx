"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { breakLines, plainLines, SIZES, type AdInput, type Layout, type SizeId } from "@/lib/ad-rules";

export type Pic = { id: string; name: string; tall: boolean; clear: boolean };
type Market = { id: string; name: string; offer: "required" | "never"; disclaimer: string; places: { name: string; live: boolean }[]; choices: { headline: string; terms: string; lines: string }[]; accents: string[] };
export type FormData = { partner: string; gameId: string; markets: Market[]; art: Record<"logo" | "background" | "screen" | "character", Pic[]>; symbols: number; from: AdInput | null };

function Pictures({ name, title, pics, value, set, none }: { name: string; title: string; pics: Pic[]; value: string; set: (id: string) => void; none?: string }) {
  if (!pics.length) return null;
  return (
    <fieldset className="pics"><legend>{title}</legend>
      <ul>
        {none && <li><label><input type="radio" name={name} checked={!value} onChange={() => set("")} /><span className="none">{none}</span></label></li>}
        {pics.map((p) => <li key={p.id}><label title={p.name}><input type="radio" name={name} checked={value === p.id} onChange={() => set(p.id)} /><img className={p.clear ? "clear" : ""} src={`/api/assets/${p.id}?thumb`} alt={p.name} loading="lazy" /></label></li>)}
      </ul>
    </fieldset>
  );
}

export function AdForm({ data }: { data: FormData }) {
  const router = useRouter(), f = data.from;
  const start = data.markets.find((m) => m.id === f?.market) ?? data.markets.find((m) => m.places.some((p) => p.live)) ?? data.markets[0];
  const fresh = (m: Market) => ({ market: m.id, places: m.places.filter((p) => p.live).map((p) => p.name), headline: m.choices[0]?.headline ?? "", lines: m.choices[0]?.lines ?? "", terms: m.choices[0]?.terms ?? "", code: "", cta: "" });
  const [copy, setCopy] = useState(() => (f ? { market: f.market, places: f.places, headline: f.headline, lines: f.lines, terms: f.terms, code: f.code, cta: f.cta } : fresh(start)));
  const [when, setWhen] = useState({ starts: f?.starts ?? "", ends: f?.ends ?? "" });
  const [sizes, setSizes] = useState<SizeId[]>(f?.sizes ?? ["square", "story"]);
  const [layout, setLayout] = useState<Layout | "auto">(f?.layout ?? "auto");
  const [art, setArt] = useState(f?.art ?? { logo: data.art.logo[0]?.id ?? "", background: data.art.background[0]?.id ?? "", screen: data.art.screen[0]?.id ?? "", character: data.art.screen.length ? "" : data.art.character[0]?.id ?? "" });
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const m = data.markets.find((x) => x.id === copy.market)!, needsOffer = m.offer === "required";
  const saved = m.choices.findIndex((c) => c.headline === copy.headline && c.terms === copy.terms);
  const change = (part: Partial<typeof copy>) => setCopy((c) => ({ ...c, ...part }));
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function build(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/built", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ partner: data.partner, gameId: data.gameId, ...copy, ...when, sizes, layout, art }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      router.push(`/build?set=${body.set}`);
      window.scrollTo({ top: 0 });
    } catch (x) { setError((x as Error).message || "That did not work. Try again."); } finally { setBusy(false); }
  }

  return (
    <form className="ad-form" onSubmit={build}>
      <section><h2>Market</h2>
        <div className="choices">{data.markets.map((x) => <label key={x.id}><input type="radio" name="market" checked={x.id === m.id} onChange={() => setCopy(fresh(x))} /> {x.name}</label>)}</div>
        <p className={needsOffer ? "rule" : "rule never"}>{needsOffer ? "Every ad needs an offer" : "Never use offer or reward wording"}</p>
        <fieldset className="choices"><legend>Where the ad runs</legend>{m.places.map((p) => <label key={p.name} className={p.live ? "" : "off"}><input type="checkbox" checked={copy.places.includes(p.name)} disabled={!p.live && !copy.places.includes(p.name)} onChange={() => change({ places: toggle(copy.places, p.name) })} /> {p.name}{!p.live && " (game not live)"}</label>)}</fieldset>
      </section>
      <section><h2>{needsOffer ? "Offer" : "Headline"}</h2>
        <div className="two">
          <div>
            <label><span>{needsOffer ? "Saved offers" : "Headlines in use"}</span><select value={saved} onChange={(e) => { const c = m.choices[Number(e.target.value)]; if (c) change(c); }}>
              {saved < 0 && <option value={-1}>Your own</option>}{m.choices.map((c, i) => <option key={c.headline} value={i}>{c.headline}</option>)}</select></label>
            <label><span>Headline</span><input value={copy.headline} maxLength={200} required onChange={(e) => change({ headline: e.target.value, lines: breakLines(e.target.value, m.accents) })} /></label>
            <label><span>Button text, if you want one</span><input value={copy.cta} maxLength={40} onChange={(e) => change({ cta: e.target.value })} /></label>
            {needsOffer && <label><span>Promo code, if there is one</span><input value={copy.code} maxLength={30} onChange={(e) => change({ code: e.target.value })} /></label>}
            <div className="two"><label><span>Starts</span><input type="date" value={when.starts} onChange={(e) => setWhen({ ...when, starts: e.target.value })} /></label><label><span>Ends</span><input type="date" value={when.ends} onChange={(e) => setWhen({ ...when, ends: e.target.value })} /></label></div>
          </div>
          <div>
            <label><span>How the headline breaks into lines</span><textarea rows={5} value={copy.lines} onChange={(e) => change({ lines: e.target.value, headline: plainLines(e.target.value).join(" ") === plainLines(copy.lines).join(" ") ? copy.headline : plainLines(e.target.value).join(" ") })} /></label>
            <p className="muted small">Put dashes around a line to make it small, -like this-. Put stars around a line to color it, *like this*.</p>
            {needsOffer ? <label><span>Terms, printed on the ad in full</span><textarea rows={9} value={copy.terms} required maxLength={3000} onChange={(e) => change({ terms: e.target.value })} /></label>
              : <><h4>Disclaimer, always printed</h4><p>{m.disclaimer}</p></>}
          </div>
        </div>
      </section>
      <section><h2>Pictures from the kit</h2>
        <Pictures name="screen" title="Game screenshot, shown on a phone" pics={data.art.screen} value={art.screen} set={(screen) => setArt({ ...art, screen })} none={data.symbols ? "None, use the reel symbols" : undefined} />
        {!data.art.screen.length && <p className="muted">This kit has no gameplay screenshots, so the ad shows the reel symbols instead of a phone.</p>}
        <Pictures name="background" title="Background" pics={data.art.background} value={art.background} set={(background) => setArt({ ...art, background })} />
        <Pictures name="logo" title="Game logo" pics={data.art.logo} value={art.logo} set={(logo) => setArt({ ...art, logo })} />
        <Pictures name="character" title="Character" pics={data.art.character} value={art.character} set={(character) => setArt({ ...art, character })} none="None" />
      </section>
      <section><h2>Sizes and layout</h2>
        <fieldset className="choices"><legend>Sizes</legend>{Object.entries(SIZES).map(([id, s]) => <label key={id}><input type="checkbox" checked={sizes.includes(id as SizeId)} onChange={() => setSizes(toggle(sizes, id as SizeId))} /> {s.name} <span className="muted">{s.width} × {s.height}</span></label>)}</fieldset>
        <fieldset className="choices"><legend>Layout</legend>{([["auto", "Fit the screenshot"], ["side", "Headline beside the phone"], ["panel", "Headline on the brand panel"]] as const).map(([id, name]) => <label key={id}><input type="radio" name="layout" checked={layout === id} onChange={() => setLayout(id)} /> {name}</label>)}</fieldset>
        <button className="button" disabled={busy || !sizes.length}>{busy ? "Building…" : sizes.length === 1 ? "Build 1 ad" : `Build ${sizes.length} ads`}</button>
        {error && <p className="warn" role="alert">{error}</p>}
      </section>
    </form>
  );
}

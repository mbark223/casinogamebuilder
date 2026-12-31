import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Copy } from "@/components/copy";
import { readBrand, type Market } from "@/lib/brand";
import { dataDir } from "@/lib/server";

type Props = { params: Promise<{ slug: string }> };
export const dynamic = "force-dynamic";
const load = async (p: Props) => (await readBrand(dataDir(), (await p.params).slug)) ?? notFound();
export async function generateMetadata(p: Props): Promise<Metadata> { return { title: (await load(p)).name }; }

const Copyable = ({ label, text }: { label: string; text: string }) => (
  <div className="copyable"><h4>{label}</h4><p>{text}</p><Copy text={text} what={label.toLowerCase()} /></div>
);

function MarketSection({ m, url }: { m: Market; url: (f: string) => string }) {
  const never = m.offer === "never";
  return (
    <article className="market" id={m.id} aria-labelledby={`${m.id}-name`}>
      <div className="market-text">
        <h3 id={`${m.id}-name`}>{m.name}</h3>
        {m.places !== m.name && <p className="muted">{m.places}</p>}
        <p className={never ? "rule never" : "rule"}>{never ? "Never use offer or reward wording" : "Every ad needs an offer"}</p>
        {m.offers.map((o) => (
          <div key={o.headline}>
            <Copyable label="Offer" text={o.headline} />
            <Copyable label="Terms for this offer" text={o.terms} />
            {o.note && <p className="muted small">{o.note}</p>}
          </div>
        ))}
        {!!m.headlines.length && <><h4>Headlines in use</h4><ul className="dots">{m.headlines.map((h) => <li key={h}>{h}</li>)}</ul></>}
        {m.disclaimer && <Copyable label="Disclaimer" text={m.disclaimer} />}
        {m.callout && <Copyable label="Help line" text={m.callout} />}
        {m.badge && <><h4>Regulator logo</h4><a className="logo-tile dark badge" href={`${url(m.badge)}?download`}><img src={url(m.badge)} alt={`${m.name} regulator logo`} /></a></>}
        {!!m.notes.length && <ul className="dots notes">{m.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      </div>
      <ul className="examples">
        {m.examples.map((e) => <li key={e.file}><a href={url(e.file)}><img src={url(e.file)} alt={`${m.name} ad for ${e.name}`} loading="lazy" /></a><p>{e.name}</p></li>)}
      </ul>
    </article>
  );
}

export default async function BrandPage(p: Props) {
  const b = await load(p);
  const url = (f: string) => `/api/brands/${b.slug}/${encodeURIComponent(f)}`;
  return (
    <>
      <h1>{b.name}</h1>
      <p className="muted lead">{b.source}</p>
      <section aria-labelledby="markets"><h2 id="markets">What each market&apos;s ads must say</h2>
        {b.markets.map((m) => <MarketSection key={m.id} m={m} url={url} />)}
      </section>
      {b.guides.map((g, i) => (
        <section key={g.title} aria-labelledby={`guide-${i}`}><h2 id={`guide-${i}`}>{g.title}</h2>
          <ul className="dots">{g.points.map((t) => <li key={t}>{t}</li>)}</ul>
          {!!g.examples.length && <ul className="clips">{g.examples.map((e) => (
            <li key={e.file}>{e.file.endsWith(".mp4") ? <video src={url(e.file)} controls playsInline preload="metadata" aria-label={e.name} /> : <img src={url(e.file)} alt="" loading="lazy" />}<p>{e.name}</p></li>
          ))}</ul>}
        </section>
      ))}
      {!!b.safeZones.length && <section aria-labelledby="zones"><h2 id="zones">Space to keep clear, in pixels</h2>
        <div className="scroll"><table><thead><tr><th scope="col">Where</th><th scope="col">Size</th><th scope="col">Top</th><th scope="col">Right</th><th scope="col">Bottom</th><th scope="col">Left</th></tr></thead>
          <tbody>{b.safeZones.map((z) => <tr key={z.where}><th scope="row">{z.where}</th><td>{z.size}</td><td>{z.top || "–"}</td><td>{z.right || "–"}</td><td>{z.bottom || "–"}</td><td>{z.left || "–"}</td></tr>)}</tbody></table></div>
      </section>}
      <section aria-labelledby="logos"><h2 id="logos">Logos</h2>
        <ul className="logos">{b.logos.map((l) => <li key={l.file}><a className={`logo-tile ${l.on}`} href={`${url(l.file)}?download`}><img src={url(l.file)} alt="" /></a><p><a href={`${url(l.file)}?download`}>{l.name}</a></p></li>)}</ul>
        <ul className="dots">{b.rules.map((r) => <li key={r}>{r}</li>)}</ul>
      </section>
      <section aria-labelledby="colors"><h2 id="colors">Colors</h2>
        <ul className="swatches">{b.colors.map((c) => <li key={c.hex}><span style={{ background: c.hex }} /><p>{c.name}<br /><code>{c.hex}</code></p></li>)}</ul>
      </section>
      <section aria-labelledby="fonts"><h2 id="fonts">Type</h2><dl className="fonts">{b.fonts.map((f) => <div key={f.use}><dt>{f.use}</dt><dd>{f.font}</dd></div>)}</dl></section>
      {!!b.open.length && <section aria-labelledby="open"><h2 id="open">Still to settle</h2><ul className="dots">{b.open.map((t) => <li key={t}>{t}</li>)}</ul></section>}
    </>
  );
}

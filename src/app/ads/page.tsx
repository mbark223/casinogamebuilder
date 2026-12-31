import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Campaigns } from "@/components/ads";
import { AD_FORMATS, countBy, filterAds, groupAds, listAds } from "@/lib/ads";
import { listBrands } from "@/lib/brand";
import { dataDir } from "@/lib/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ads" };
const PER_PAGE = 12;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function Ads({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams, f = { game: one(q.game), market: one(q.market), format: one(q.format) }, picked = one(q.partner);
  const partners = (await Promise.all((await listBrands(dataDir())).map(async (b) => ({ slug: b.slug, name: b.name, markets: Object.fromEntries(b.markets.map((m) => [m.id, m.name])), ads: await listAds(dataDir(), b.slug) })))).filter((p) => p.ads.length);
  if (!partners.length) return (
    <section className="empty"><h1>No ads yet</h1><p>Finished ads appear here by partner. Load them with <code>npm run import:ads</code>, as the README explains.</p></section>
  );
  const partner = partners.find((p) => p.slug === picked) ?? partners[0];
  const shown = filterAds(partner.ads, f), campaigns = groupAds(shown), pages = Math.max(1, Math.ceil(campaigns.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(one(q.page))) || 1));
  const to = (n: number) => `/ads?${new URLSearchParams({ partner: partner.slug, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), page: String(n) })}`;
  const markets = Object.fromEntries(countBy(partner.ads, (a) => [a.market])), games = countBy(partner.ads, (a) => a.games), formats = Object.fromEntries(countBy(partner.ads, (a) => [a.format]));
  const flagged = shown.filter((a) => a.warning).length;
  return (
    <>
      <h1>Ads by partner</h1>
      <ul className="partners">
        {partners.map((p) => <li key={p.slug}><Link href={`/ads?partner=${p.slug}`} aria-current={p.slug === partner.slug ? "page" : undefined}><b>{p.name}</b> <span>{p.ads.length.toLocaleString("en-US")} ads</span></Link></li>)}
      </ul>
      <Form action="/ads" className="filters wide" key={JSON.stringify([partner.slug, f])}>
        <input type="hidden" name="partner" value={partner.slug} />
        <label><span>Game</span><select name="game" defaultValue={f.game}><option value="">All games</option><option value="none">No game named</option>{games.map(([g, n]) => <option key={g} value={g}>{g} ({n})</option>)}</select></label>
        <label><span>Market</span><select name="market" defaultValue={f.market}><option value="">All markets</option>{Object.entries(partner.markets).filter(([id]) => markets[id]).map(([id, name]) => <option key={id} value={id}>{name} ({markets[id]})</option>)}{!!markets[""] && <option value="none">Not labeled ({markets[""]})</option>}</select></label>
        <label><span>Format</span><select name="format" defaultValue={f.format}><option value="">All formats</option>{Object.entries(AD_FORMATS).filter(([k]) => formats[k]).map(([k, name]) => <option key={k} value={k}>{name} ({formats[k]})</option>)}</select></label>
        <button className="button quiet">Show</button>
      </Form>
      <p className="count" role="status">{shown.length === 1 ? "1 ad" : `${shown.length.toLocaleString("en-US")} ads`} in {campaigns.length === 1 ? "1 campaign" : `${campaigns.length} campaigns`}, newest first{flagged ? `. ${flagged === 1 ? "1 needs" : `${flagged} need`} a check before running.` : "."}</p>
      {shown.length ? <Campaigns list={campaigns.slice((page - 1) * PER_PAGE, page * PER_PAGE)} partner={partner.slug} markets={partner.markets} /> : <p className="empty">No ads match. <Link href={`/ads?partner=${partner.slug}`}>Show all ads</Link></p>}
      {pages > 1 && <nav className="pages" aria-label="Pages">{page > 1 ? <Link href={to(page - 1)}>Newer campaigns</Link> : <span />}<span>Page {page} of {pages}</span>{page < pages ? <Link href={to(page + 1)}>Older campaigns</Link> : <span />}</nav>}
    </>
  );
}

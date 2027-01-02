import type { Metadata } from "next";
import Link from "next/link";
import { BuiltAds } from "@/components/built-ads";
import { AD_FORMATS, breakLines, placesOf, type AdFormat } from "@/lib/ad-rules";
import { listBrands } from "@/lib/brand";
import { artFor, canBuild, listBuilt, liveGames, usesStandInFont } from "@/lib/built";
import { listClips } from "@/lib/creators";
import { settings } from "@/lib/fal";
import type { Asset, Game } from "@/lib/library";
import { paidState } from "@/lib/paid";
import { plainSymbols, topSymbol } from "@/lib/playable";
import { list } from "@/lib/readiness";
import { dataDir, getLibrary, isId } from "@/lib/server";
import { AdForm, type FormData, type Pic } from "./form";
import { Eligible } from "./eligible";
import "./build.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Build ads" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
/** What a game's kit is ready for, so nobody has to open each game to find out. */
const can = (g: Game) => list((Object.keys(AD_FORMATS) as AdFormat[]).filter((id) => g.readiness.some((r) => r.format === id && r.ready)).map((id) => (id === "ugc" ? "UGC" : id)));
const pics = (a: Asset[]): Pic[] => a.slice(0, 18).map((x) => ({ id: x.id, name: x.path.split("/").at(-1)!, tall: x.height! > x.width!, clear: !!x.transparent }));

export default async function Build({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams, lib = await getLibrary(), brands = await listBrands(dataDir());
  if (!brands.length) return <section className="empty"><h1>No partner yet</h1><p>Ads are built for a partner. Load one with <code>npm run import:brand</code>, as the README explains.</p></section>;

  const setId = one(q.set), shown = isId(setId) ? await listBuilt(lib, { setId }) : [];
  const from = shown[0]?.input;
  const brand = brands.find((b) => b.slug === (from?.partner ?? one(q.partner))) ?? brands[0];
  const live = await liveGames(lib, brand.slug), games = await lib.listGames();
  const carried = games.filter((g) => live.has(g.id)), usable = carried.filter(canBuild);
  const picked = usable.find((g) => g.id === (from?.gameId ?? one(q.game)));
  const game = picked ? await lib.getGame(picked.slug) : null, clips = game ? await listClips(lib, brand.slug) : [];

  const steps = (
    <form action="/build" className="filters wide pick">
      <label><span>Partner</span><select name="partner" defaultValue={brand.slug}>{brands.map((b) => <option key={b.slug} value={b.slug}>{b.name}</option>)}</select></label>
      <label><span>Game</span><select name="game" defaultValue={game?.id ?? ""} key={game?.id}><option value="">Pick a game</option>{usable.map((g) => <option key={g.id} value={g.id}>{g.title} ({can(g)})</option>)}</select></label>
      <button className="button quiet">{game ? "Change" : "Continue"}</button>
    </form>
  );
  const notReady = carried.length - usable.length;
  const data: FormData | null = game && (() => {
    const art = artFor(game.assets), places = live.get(game.id) ?? [];
    return {
      partner: brand.slug, brand: brand.name, game: game.title, fal: !!settings().key && paidState() !== "not-set-up", askPaid: paidState() === "ask", gameId: game.id,
      markets: brand.markets.map((m) => ({
        id: m.id, name: m.name, offer: m.offer, disclaimer: m.disclaimer,
        places: placesOf(m).map((p) => ({ name: p, live: places.includes(p) })),
        choices: m.offer === "required" ? m.offers.map((o) => ({ headline: o.headline, terms: o.terms })) : m.headlines.map((h) => ({ headline: h, terms: "" })),
        accents: [m.name, brand.name.split(" ")[0]],
      })).map((m) => ({ ...m, choices: m.choices.map((x) => ({ ...x, lines: breakLines(x.headline, m.accents) })) })),
      art: { logo: pics(art.logos), background: pics(art.backgrounds), screen: pics(art.screens), character: pics(art.characters), symbol: pics(plainSymbols(art.symbols)) }, topSymbol: topSymbol(plainSymbols(art.symbols))?.id ?? "",
      recordings: art.recordings.map((a) => ({ id: a.id, name: a.path.split("/").at(-1)!, seconds: a.duration!, width: a.width!, height: a.height! })), clips,
      formats: (Object.keys(AD_FORMATS) as AdFormat[]).map((id) => { const r = game.readiness.find((x) => x.format === id)!; return { id, ready: r.ready, missing: list(r.missing) }; }),
      symbols: art.symbols.length, from: from ?? null, format: (Object.keys(AD_FORMATS) as AdFormat[]).find((f) => f === one(q.format)) ?? null,
    };
  })();

  const recent = shown.length ? [] : (await listBuilt(lib)).slice(0, 12);
  return (
    <>
      <div className="heading"><h1>Build ads</h1><Link className="button quiet" href={`/build/live?partner=${brand.slug}`}>Where games are live</Link></div>
      {steps}
      {!usable.length && <p className="notice">{carried.length
        ? `None of the ${carried.length} games marked live for ${brand.name} has a kit that is ready for an ad format.`
        : `No games are marked as live for ${brand.name} yet.`} <Link href={`/build/live?partner=${brand.slug}`}>Mark where games are live</Link> to start.</p>}
      {!!usable.length && !!notReady && !!game && <p className="muted small">{notReady === 1 ? "1 live game is" : `${notReady} live games are`} not listed because the kit is not ready for any ad format.</p>}
      {!!shown.length && <section aria-labelledby="result"><h2 id="result">{shown[0].gameTitle}, just built <span className="muted">{shown.length}</span></h2>
        {usesStandInFont(dataDir(), brand) && <p className="muted small">Text is set in Montserrat, a stand-in, until the partner&apos;s licensed fonts are added.</p>}
        <BuiltAds ads={shown} markets={Object.fromEntries(brand.markets.map((m) => [m.id, m.name]))} /></section>}
      {!game && !shown.length && !!carried.length && <Eligible partner={brand.slug} games={carried} only={one(q.can)} />}
      {game && <p className="small"><Link href={`/build?partner=${brand.slug}`}>See what every game can make</Link></p>}
      {data && <AdForm key={`${data.gameId}-${setId}-${data.format}`} data={data} />}
      {!!recent.length && <section aria-labelledby="recent"><h2 id="recent">Built recently</h2><BuiltAds ads={recent} markets={Object.fromEntries(brands.flatMap((b) => b.markets.map((m) => [m.id, m.name])))} reuse /></section>}
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { placesOf } from "@/lib/ad-rules";
import { filterAds, listAds } from "@/lib/ads";
import { listBrands } from "@/lib/brand";
import { canBuild, liveGames } from "@/lib/built";
import { dataDir, getLibrary } from "@/lib/server";
import { LiveTable } from "./table";
import "../build.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Where games are live" };

export default async function Live({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams, lib = await getLibrary(), brands = await listBrands(dataDir());
  const brand = brands.find((b) => b.slug === q.partner) ?? brands[0];
  if (!brand) return <section className="empty"><h1>No partner yet</h1><p>Load one with <code>npm run import:brand</code>, as the README explains.</p></section>;
  const live = await liveGames(lib, brand.slug), ads = await listAds(dataDir(), brand.slug);
  const games = (await lib.listGames()).filter((g) => !g.placeholder).map((g) => ({
    id: g.id, title: g.title, provider: g.provider, ready: canBuild(g), live: live.get(g.id) ?? [],
    ran: brand.markets.filter((m) => filterAds(ads, { game: g.title, market: m.id }).length).map((m) => m.name),
  }));
  return (
    <>
      <p className="back"><Link href={`/build?partner=${brand.slug}`}>Build ads</Link></p>
      <h1>Where games are live</h1>
      <p className="lead">Tick each place where {brand.name} carries the game today. Ads can only be built for the places ticked here, so check them against the partner&apos;s own game list.</p>
      {games.length ? <LiveTable partner={brand.slug} places={[...new Set(brand.markets.flatMap(placesOf))]} games={games} /> : <p className="empty">The library has no real kits yet. <Link href="/upload">Upload kits</Link></p>}
    </>
  );
}

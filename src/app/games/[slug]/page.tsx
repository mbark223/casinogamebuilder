import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AssetActions, DeleteGame } from "@/components/actions";
import { Campaigns } from "@/components/ads";
import { GameArt } from "@/components/art";
import { BuiltAds } from "@/components/built-ads";
import { filterAds, groupAds, listAds } from "@/lib/ads";
import { listBrands } from "@/lib/brand";
import { canBuild, listBuilt } from "@/lib/built";
import type { Asset } from "@/lib/library";
import { CATEGORIES, type Category } from "@/lib/plan";
import { FORMAT_NAMES, list } from "@/lib/readiness";
import { dataDir, getLibrary } from "@/lib/server";
import "../../build/build.css";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };
const load = async (p: Props) => (await getLibrary()).getGame(decodeURIComponent((await p.params).slug));

export async function generateMetadata(p: Props): Promise<Metadata> { return { title: (await load(p))?.title }; }

const NAMES: Record<Category, string> = { logo: "Logo", "key-art": "Key art and backgrounds", symbols: "Reel symbols", reel: "Reel frame and layout", audio: "Audio", recordings: "Gameplay recordings", other: "Everything else" };
const size = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} KB` : b < 1e9 ? `${(b / 1e6).toFixed(1)} MB` : `${(b / 1e9).toFixed(1)} GB`);
const facts = (a: Asset) => [
  a.width && a.height && `${a.width} × ${a.height}`,
  a.duration !== null && `${Math.floor(a.duration * 10) / 10} s`,
  size(a.bytes),
].filter(Boolean).join(" · ");

function Preview({ a }: { a: Asset }) {
  const url = `/api/assets/${a.id}`;
  if (a.hasThumb) return <a href={url} className={`preview${a.transparent ? " clear" : ""}`} target="_blank" rel="noreferrer"><img src={`${url}?thumb`} alt={a.path} loading="lazy" /></a>;
  if (a.kind === "video") return <div className="preview"><video src={url} controls preload="metadata" /></div>;
  if (a.kind === "audio") return <div className="preview"><audio src={url} controls preload="none" /></div>;
  return <a href={url} className="preview file" download>{a.path.split(".").at(-1)!.toUpperCase()}</a>;
}

export default async function GamePage(p: Props) {
  const game = await load(p);
  if (!game) notFound();
  const needsClear = (a: Asset) => a.kind === "image" && !a.transparent && (a.category === "logo" || a.category === "symbols");
  const others = game.assets.filter((a) => a.category === "other");
  const partners = (await Promise.all((await listBrands(dataDir())).map(async (b) => ({ ...b, ads: filterAds(await listAds(dataDir(), b.slug), { game: game.title }) })))).filter((b) => b.ads.length);
  const built = await listBuilt(await getLibrary(), { gameId: game.id, approved: true });
  const marketNames = Object.fromEntries((await listBrands(dataDir())).flatMap((b) => b.markets.map((m) => [m.id, m.name])));
  return (
    <>
      <p className="back"><Link href="/">All games</Link></p>
      <section className="game">
        <GameArt game={game} />
        <div>
          <h1>{game.title}</h1>
          <p className="muted">{game.provider}</p>
          {game.placeholder && <p className="notice">Placeholder kit. These files are stand-ins for testing and must not be used in ads.</p>}
          <p><a href={`/games/${encodeURIComponent(game.slug)}/download`} className="button" download>Download kit</a> <Link href={`/games/${encodeURIComponent(game.slug)}/motion`} className="button quiet">Motion clips</Link></p>
          <h2>Usage rights</h2>
          <p>{game.usageRights || "No usage rights notes came with this kit."}</p>
        </div>
      </section>
      <section>
        <h2>Ad formats</h2>
        <ul className="formats">
          {game.readiness.map((r) => (
            <li key={r.format} className={r.ready ? "ready" : "not"}>
              <b>{FORMAT_NAMES[r.format]}</b><span>{r.ready ? "Ready" : `Needs ${list(r.missing)}`}</span>
            </li>
          ))}
        </ul>
        {canBuild(game) && <p className="build"><Link href={`/build?game=${game.id}`} className="button">Build ads</Link></p>}
      </section>
      {!!built.length && <section><h2>Approved ads built here <span className="muted">{built.length}</span></h2><BuiltAds ads={built} markets={marketNames} reuse /></section>}
      {partners.map((b) => {
        const all = groupAds(b.ads), some = all.slice(0, 3);
        return (
          <section key={b.slug}>
            <h2>Finished ads for {b.name} <span className="muted">{b.ads.length}</span></h2>
            <Campaigns list={some} partner={b.slug} markets={Object.fromEntries(b.markets.map((m) => [m.id, m.name]))} />
            {all.length > some.length && <p><Link className="button quiet" href={`/ads?partner=${b.slug}&game=${encodeURIComponent(game.title)}`}>Show all {b.ads.length} ads</Link></p>}
          </section>
        );
      })}
      {CATEGORIES.filter((c) => c !== "other").map((c) => {
        const files = game.assets.filter((a) => a.category === c);
        return (
          <section key={c}>
            <h2>{NAMES[c]} <span className="muted">{files.length || "none"}</span></h2>
            {!!files.length && (
              <ul className={`files ${c}`}>
                {files.map((a) => (
                  <li key={a.id}>
                    <Preview a={a} />
                    <p className="name" title={a.path}>{a.path.split("/").at(-1)}</p>
                    <p className="muted">{facts(a)}</p>
                    {a.problem && <p className="warn">{a.problem}</p>}
                    {needsClear(a) && <p className="warn">Solid background, so it does not count toward readiness.</p>}
                    <AssetActions id={a.id} name={a.path} background={c === "key-art" && a.kind === "image" ? a.isBackground : null} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {!!others.length && (
        <section>
          <h2>{NAMES.other} <span className="muted">{others.length}</span></h2>
          <p className="muted">Finished tiles and banners, screenshots, promo videos, animation frames and documents. They come with the kit download but do not count toward readiness.</p>
          <details>
            <summary>Show the list</summary>
            <ul className="plain">
              {others.map((a) => (
                <li key={a.id}><a href={`/api/assets/${a.id}`} target="_blank" rel="noreferrer">{a.path.slice(6)}</a> <span className="muted">{facts(a)}</span></li>
              ))}
            </ul>
          </details>
        </section>
      )}
      <section className="danger"><DeleteGame id={game.id} title={game.title} /></section>
    </>
  );
}

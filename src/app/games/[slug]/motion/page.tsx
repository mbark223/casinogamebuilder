import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { canAnimate } from "@/lib/clips";
import { settings } from "@/lib/higgsfield";
import { newFamilies } from "@/lib/motion";
import { getLibrary } from "@/lib/server";
import { Motion } from "./motion";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Motion clips" };

/** Looks once a day. If Higgsfield's site can't be reached, the page just says nothing about new models. */
const newModels = () => fetch("https://open.higgsfield.ai/sitemap.xml", { next: { revalidate: 86400 }, signal: AbortSignal.timeout(4000) })
  .then(async (r) => (r.ok ? newFamilies(await r.text()) : []), () => []);

export default async function MotionPage({ params }: { params: Promise<{ slug: string }> }) {
  const lib = await getLibrary(), game = await lib.getGame(decodeURIComponent((await params).slug));
  if (!game) notFound();
  const s = settings(), [clips, fresh] = await Promise.all([lib.listClips(game.id), newModels()]);
  const blocked = !s.key ? "Higgsfield is not connected yet. The README says how to add the API key."
    : !game.placeholder && !s.realKits ? "Real kits can't be sent to Higgsfield yet. That needs a decision first." : "";
  return (
    <>
      <p className="back"><Link href={`/games/${encodeURIComponent(game.slug)}`}>{game.title}</Link></p>
      <h1>Motion clips</h1>
      <p className="lead">Higgsfield animates one picture from this kit. A clip is a building block, not an ad. It still needs the market&apos;s disclaimer, an offer in the US, and approval. It never counts as a gameplay recording.</p>
      {blocked && <p className="notice">{blocked}</p>}
      {!!fresh.length && <p className="muted small">New on Higgsfield and not set up here yet: {fresh.join(", ")}</p>}
      <Motion game={{ id: game.id, slug: game.slug, title: game.title }} blocked={!!blocked} first={clips}
        art={game.assets.filter(canAnimate).map((a) => ({ id: a.id, name: a.path.split("/").at(-1)! }))} />
    </>
  );
}

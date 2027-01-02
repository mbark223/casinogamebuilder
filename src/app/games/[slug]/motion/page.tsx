import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { canAnimate } from "@/lib/clips";
import { settings } from "@/lib/fal";
import { newModels } from "@/lib/motion";
import { paidState } from "@/lib/paid";
import { getLibrary } from "@/lib/server";
import { Motion } from "./motion";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Motion clips" };

/** Looks once a day. If fal can't be reached, the page just says nothing about new models. */
const fresh = () => fetch("https://api.fal.ai/v1/models?category=image-to-video&sort=recent&limit=50", { next: { revalidate: 86400 }, signal: AbortSignal.timeout(4000) })
  .then(async (r) => (r.ok ? newModels(await r.json()) : [])).catch(() => []);

export default async function MotionPage({ params }: { params: Promise<{ slug: string }> }) {
  const lib = await getLibrary(), game = await lib.getGame(decodeURIComponent((await params).slug));
  if (!game) notFound();
  const s = settings(), [clips, added] = await Promise.all([lib.listClips(game.id), fresh()]);
  const blocked = !s.key ? "fal is not connected yet. The README says how to add the API key."
    : paidState() === "not-set-up" ? "Paid clips are switched off on this site."
    : !game.placeholder && !s.realKits ? "Sending real kits to fal is switched off in this app's settings." : "";
  return (
    <>
      <p className="back"><Link href={`/games/${encodeURIComponent(game.slug)}`}>{game.title}</Link></p>
      <h1>Motion clips</h1>
      <p className="lead">An AI video model on fal animates one picture from this kit. A clip is a building block, not an ad. It still needs the market&apos;s disclaimer, an offer in the US, and approval. It never counts as a gameplay recording.</p>
      {blocked && <p className="notice">{blocked}</p>}
      {!!added.length && <p className="muted small">New on fal and not set up here yet: {added.join(", ")}</p>}
      <Motion game={{ id: game.id, slug: game.slug, title: game.title }} blocked={!!blocked} askPaid={paidState() === "ask"} first={clips}
        art={game.assets.filter(canAnimate).map((a) => ({ id: a.id, name: a.path.split("/").at(-1)! }))} />
    </>
  );
}

import Form from "next/form";
import Link from "next/link";
import { Badges } from "@/components/badges";
import { GameArt } from "@/components/art";
import { summarize } from "@/lib/readiness";
import { getLibrary } from "@/lib/server";

export const dynamic = "force-dynamic";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function Catalog({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const search = one(params.q), provider = one(params.provider);
  const lib = await getLibrary();
  const [games, providers] = await Promise.all([lib.listGames({ search, provider }), lib.listProviders()]);

  if (!providers.length) {
    return (
      <section className="empty">
        <h1>No games yet</h1>
        <p>Upload one kit folder, or a folder holding many. Each game gets its own page with its files and the ad formats it can support.</p>
        <Link href="/upload" className="button">Upload kits</Link>
      </section>
    );
  }
  return (
    <>
      <div className="heading">
        <h1>Games</h1>
        <Form action="/" className="filters" key={`${search}|${provider}`}>
          <label><span>Search</span><input type="search" name="q" id="q" defaultValue={search} placeholder="Game or provider" /></label>
          <label><span>Provider</span>
            <select name="provider" id="provider" defaultValue={provider}>
              <option value="">All providers</option>
              {providers.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
            </select>
          </label>
          <button className="button quiet">Show</button>
        </Form>
      </div>
      <p className="count" role="status">{games.length === 1 ? "1 game" : `${games.length} games`}</p>
      {games.length ? (
        <ul className="grid">
          {games.map((g) => (
            <li key={g.id} className="card">
              <Link href={`/games/${encodeURIComponent(g.slug)}`} aria-label={`${g.title}, ${g.provider}`}><GameArt game={g} /></Link>
              <div className="card-text">
                <h2><Link href={`/games/${encodeURIComponent(g.slug)}`}>{g.title}</Link></h2>
                <p className="muted">{g.provider}{g.placeholder && <b className="flag">Placeholder</b>}</p>
                <Badges readiness={g.readiness} />
                <p className="summary">{summarize(g.readiness)}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="empty">No games match. <Link href="/">Show all games</Link></p>}
    </>
  );
}

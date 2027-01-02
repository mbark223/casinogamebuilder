import { placesOf } from "@/lib/ad-rules";
import { readBrand } from "@/lib/brand";
import { setLive, type Cell } from "@/lib/built";
import { UserError } from "@/lib/library";
import { answer, dataDir, getLibrary, isId } from "@/lib/server";

export async function POST(req: Request) {
  return answer(async () => {
    const b = await req.json().catch(() => null), brand = await readBrand(dataDir(), String(b?.partner));
    // Pages opened before "select all" existed send a single gameId and place.
    const cells: unknown = b?.cells ?? [[b?.gameId, b?.place]], places = new Set(brand?.markets.flatMap(placesOf));
    const known = (c: unknown): c is Cell => Array.isArray(c) && c.length === 2 && isId(String(c[0])) && places.has(c[1]);
    if (!brand || typeof b.on !== "boolean" || !Array.isArray(cells) || !cells.length || cells.length > 20_000 || !cells.every(known)) throw new UserError("That game or place is not known.");
    await setLive(await getLibrary(), brand.slug, cells, b.on);
  });
}

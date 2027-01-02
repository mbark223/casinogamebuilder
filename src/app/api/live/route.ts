import { placesOf } from "@/lib/ad-rules";
import { readBrand } from "@/lib/brand";
import { setLive } from "@/lib/built";
import { UserError } from "@/lib/library";
import { answer, dataDir, getLibrary, isId } from "@/lib/server";

export async function POST(req: Request) {
  return answer(async () => {
    const b = await req.json().catch(() => null), brand = await readBrand(dataDir(), String(b?.partner));
    if (!brand || !isId(String(b.gameId)) || typeof b.on !== "boolean" || !brand.markets.some((m) => placesOf(m).includes(b.place))) throw new UserError("That game or place is not known.");
    await setLive(await getLibrary(), brand.slug, b.gameId, b.place, b.on);
  });
}

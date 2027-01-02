import { priceCreator, refreshCreators, startCreator } from "@/lib/ai-creators";
import { readBrand } from "@/lib/brand";
import { UserError } from "@/lib/library";
import { checkPaid } from "@/lib/paid";
import { answer, dataDir, getLibrary } from "@/lib/server";

const brandOf = async (slug: unknown) => {
  const brand = await readBrand(dataDir(), String(slug ?? ""));
  if (!brand) throw new UserError("Pick a partner.");
  return brand;
};
/** How the clips are coming along. */
export const GET = (req: Request) => answer(async () => {
  const brand = await brandOf(new URL(req.url).searchParams.get("partner"));
  return (await refreshCreators(await getLibrary(), dataDir(), brand.slug)).map((c) => ({ id: c.id, state: c.state }));
});
/** With ?price it only asks what the clip would cost. Without it, the clip is started and billed. */
export const POST = (req: Request) => answer(async () => {
  const b = await req.json().catch(() => null), brand = await brandOf(b?.partner);
  if (new URL(req.url).searchParams.has("price")) return priceCreator(b, brand);
  await checkPaid(b?.paidPassword);
  return startCreator(await getLibrary(), brand, b);
});

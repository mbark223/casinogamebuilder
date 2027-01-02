import { refreshCreators, startCreator } from "@/lib/ai-creators";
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
/** Starts a clip, which is billed. The spending limits are kept in startCreator. */
export const POST = (req: Request) => answer(async () => {
  const b = await req.json().catch(() => null), brand = await brandOf(b?.partner);
  // Pages opened before the price step was removed ask for one first. That must never start a clip.
  if (new URL(req.url).searchParams.has("price")) throw new UserError("This page has been updated. Reload it and try again.");
  await checkPaid(b?.paidPassword);
  return startCreator(await getLibrary(), brand, b);
});

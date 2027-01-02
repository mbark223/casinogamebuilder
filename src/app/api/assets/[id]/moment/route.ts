import { UserError } from "@/lib/library";
import { momentIn } from "@/lib/moment";
import { answer, getLibrary, isId } from "@/lib/server";

/** Where an ad that shows ?seconds of this recording should start. */
export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) => answer(async () => {
  const { id } = await params, seconds = Number(new URL(req.url).searchParams.get("seconds"));
  if (!isId(id)) throw new UserError("Unknown file.");
  return { start: await momentIn(await getLibrary(), id, seconds) };
});

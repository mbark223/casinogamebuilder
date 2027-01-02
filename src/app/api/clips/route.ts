import { refreshClips, startClip } from "@/lib/clips";
import { UserError } from "@/lib/library";
import { checkPaid } from "@/lib/paid";
import { answer, getLibrary, isId } from "@/lib/server";

export async function GET(req: Request) {
  return answer(async () => {
    const id = new URL(req.url).searchParams.get("game") ?? "";
    if (!isId(id)) throw new UserError("Unknown game.");
    return refreshClips(await getLibrary(), id);
  });
}

export async function POST(req: Request) {
  return answer(async () => {
    const b = await req.json().catch(() => null), lib = await getLibrary();
    const game = typeof b?.game === "string" ? await lib.getGame(b.game) : null;
    if (!game) throw new UserError("Unknown game.");
    await checkPaid(b.paidPassword);
    return startClip(lib, game, b);
  });
}

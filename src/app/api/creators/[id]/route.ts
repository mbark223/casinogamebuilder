import { deleteClip, readClip } from "@/lib/creators";
import { UserError } from "@/lib/library";
import { send } from "@/lib/send";
import { answer, dataDir, getLibrary, isId } from "@/lib/server";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params, clip = isId(id) ? await readClip(await getLibrary(), dataDir(), id) : null;
  if (!clip) return new Response("Not found", { status: 404 });
  return send(req, clip.bytes, clip.open, { "Content-Type": clip.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-cache" });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  return answer(async () => {
    if (!isId(id)) throw new UserError("Unknown clip.");
    await deleteClip(await getLibrary(), dataDir(), id);
  });
}

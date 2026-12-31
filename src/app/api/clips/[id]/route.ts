import { send } from "@/lib/send";
import { answer, getLibrary, isId } from "@/lib/server";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const found = isId(id) ? await (await getLibrary()).readClip(id) : null;
  if (!found) return new Response("Not found", { status: 404 });
  const how = new URL(req.url).searchParams.has("download") ? "attachment" : "inline";
  return send(req, found.clip.bytes!, found.open, { "Content-Type": "video/mp4", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-cache", "Content-Disposition": `${how}; filename="motion-${id.slice(0, 8)}.mp4"` });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  return answer(async () => { if (isId(id)) await (await getLibrary()).deleteClip(id); });
}

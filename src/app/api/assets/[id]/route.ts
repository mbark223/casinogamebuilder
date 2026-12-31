import path from "node:path";
import { Readable } from "node:stream";
import { UserError } from "@/lib/library";
import { send } from "@/lib/send";
import { answer, getLibrary, isId } from "@/lib/server";

type Ctx = { params: Promise<{ id: string }> };
const web = (s: Readable) => Readable.toWeb(s) as unknown as ReadableStream;

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const found = isId(id) ? await (await getLibrary()).readAsset(id) : null;
  if (!found) return new Response("Not found", { status: 404 });
  const { asset, open, openThumb } = found;
  // Uploaded files are never allowed to run as pages.
  const headers: Record<string, string> = { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'", "Cache-Control": "private, no-cache" };

  if (new URL(req.url).searchParams.has("thumb")) {
    if (!openThumb) return new Response("Not found", { status: 404 });
    return new Response(web(openThumb()), { headers: { ...headers, "Content-Type": "image/webp" } });
  }

  const inline = asset.kind !== "other" && asset.mime !== "image/svg+xml";
  headers["Content-Type"] = asset.mime;
  headers["Content-Disposition"] = `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(path.posix.basename(asset.path))}`;
  return send(req, asset.bytes, open, headers);
}

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  return answer(async () => {
    const b = await req.json().catch(() => null);
    if (!isId(id) || typeof b?.isBackground !== "boolean") throw new UserError("Unknown file.");
    await (await getLibrary()).setBackground(id, b.isBackground);
  });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  return answer(async () => {
    if (!isId(id)) throw new UserError("Unknown file.");
    await (await getLibrary()).deleteAsset(id);
  });
}

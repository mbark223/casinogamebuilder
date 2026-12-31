import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { adFile } from "@/lib/ads";
import { send } from "@/lib/send";
import { dataDir } from "@/lib/server";

export async function GET(req: Request, { params }: { params: Promise<{ partner: string; file: string }> }) {
  const { partner, file } = await params;
  const at = adFile(dataDir(), partner, file), info = at && (await stat(at).catch(() => null));
  if (!at || !info) return new Response("Not found", { status: 404 });
  return send(req, info.size, (range) => createReadStream(at, range), {
    "Content-Type": file.endsWith(".mp4") ? "video/mp4" : "image/webp", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=86400",
  });
}

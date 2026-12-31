import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { brandFile } from "@/lib/brand";
import { send } from "@/lib/send";
import { dataDir } from "@/lib/server";

const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".pdf": "application/pdf", ".mp4": "video/mp4" };

export async function GET(req: Request, { params }: { params: Promise<{ slug: string; file: string }> }) {
  const { slug, file } = await params;
  const at = await brandFile(dataDir(), slug, file);
  const info = at && (await stat(at).catch(() => null));
  if (!at || !info) return new Response("Not found", { status: 404 });
  const ext = path.extname(file).toLowerCase(), save = ext === ".svg" || new URL(req.url).searchParams.has("download");
  return send(req, info.size, (range) => createReadStream(at, range), {
    "Content-Type": TYPES[ext] ?? "application/octet-stream",
    "Content-Disposition": `${save ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(file)}`,
    "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'", "Cache-Control": "private, no-cache",
  });
}

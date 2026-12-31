import { Readable } from "node:stream";
import { getLibrary } from "@/lib/server";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const slug = decodeURIComponent((await params).slug);
  const zip = await (await getLibrary()).zipKit(slug);
  if (!zip) return new Response("Not found", { status: 404 });
  return new Response(Readable.toWeb(zip) as unknown as ReadableStream, {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(slug.replace("--", "-"))}-kit.zip` },
  });
}

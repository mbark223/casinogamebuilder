import { web } from "@/lib/send";
import { getLibrary } from "@/lib/server";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const slug = decodeURIComponent((await params).slug);
  const zip = await (await getLibrary()).zipKit(slug);
  if (!zip) return new Response("Not found", { status: 404 });
  return new Response(web(zip), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(slug.replace("--", "-"))}-kit.zip` },
  });
}

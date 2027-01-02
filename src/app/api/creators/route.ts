import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { cookies } from "next/headers";
import { readBrand } from "@/lib/brand";
import { saveClip } from "@/lib/creators";
import { UserError } from "@/lib/library";
import { answer, dataDir, getLibrary } from "@/lib/server";
import { access, COOKIE } from "@/lib/session";

/** Takes one creator's clip, streamed to disk. */
export async function PUT(req: Request) {
  // The proxy skips this route, because it would cut large files off.
  if (access(process.env, (await cookies()).get(COOKIE)?.value) !== "open") return Response.json({ error: "Sign in again." }, { status: 401 });
  return answer(async () => {
    const q = new URL(req.url).searchParams, brand = await readBrand(dataDir(), q.get("partner") ?? "");
    if (!brand) throw new UserError("Pick a partner.");
    const body = req.body ? Readable.fromWeb(req.body as ReadableStream) : Readable.from([]);
    const { id } = await saveClip(await getLibrary(), dataDir(), { partner: brand.slug, name: q.get("name") ?? "", agreed: q.get("agreed") === "yes" }, body);
    return { id };
  });
}

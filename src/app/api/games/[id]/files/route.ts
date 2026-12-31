import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { UserError } from "@/lib/library";
import { answer, getLibrary, isId } from "@/lib/server";
import { access, COOKIE } from "@/lib/session";
import { cookies } from "next/headers";

/** One file per request, streamed to disk, so large recordings never sit in memory. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  // The proxy skips this route, because it would cut large files off.
  if (access(process.env, (await cookies()).get(COOKIE)?.value) !== "open") return Response.json({ error: "Sign in again." }, { status: 401 });
  const { id } = await params;
  return answer(async () => {
    if (!isId(id)) throw new UserError("Unknown game.");
    const body = req.body ? Readable.fromWeb(req.body as ReadableStream) : Readable.from([]);
    return (await getLibrary()).saveAsset(id, new URL(req.url).searchParams.get("path") ?? "", body);
  });
}

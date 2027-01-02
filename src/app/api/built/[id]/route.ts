import { builtFile, deleteBuilt, setApproved } from "@/lib/built";
import { UserError } from "@/lib/library";
import { send } from "@/lib/send";
import { answer, dataDir, getLibrary, isId } from "@/lib/server";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params, q = new URL(req.url).searchParams, save = q.has("download");
  try {
    const found = isId(id) ? await builtFile(await getLibrary(), dataDir(), id, save, q.get("download")) : null;
    if (!found) return new Response("Not found", { status: 404 });
    return send(req, found.bytes, found.open, {
      "Content-Type": found.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-cache",
      // A playable runs scripts, so it is shut off from the rest of the app and from the internet.
      "Content-Security-Policy": "sandbox allow-scripts; default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; media-src 'self'; frame-ancestors 'self'",
      "Content-Disposition": `${save ? "attachment" : "inline"}; filename="${found.name}"`,
    });
  } catch (e) {
    if (e instanceof UserError) return new Response(e.message, { status: 403 });
    throw e;
  }
}

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  return answer(async () => {
    const b = await req.json().catch(() => null);
    if (!isId(id) || typeof b?.approved !== "boolean") throw new UserError("Unknown ad.");
    await setApproved(await getLibrary(), dataDir(), id, b.approved);
  });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  return answer(async () => {
    if (!isId(id)) throw new UserError("Unknown ad.");
    await deleteBuilt(await getLibrary(), dataDir(), id);
  });
}

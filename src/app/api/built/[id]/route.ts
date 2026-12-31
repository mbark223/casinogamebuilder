import { builtFile, deleteBuilt, setApproved } from "@/lib/built";
import { UserError } from "@/lib/library";
import { web } from "@/lib/send";
import { answer, dataDir, getLibrary, isId } from "@/lib/server";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params, save = new URL(req.url).searchParams.has("download");
  try {
    const found = isId(id) ? await builtFile(await getLibrary(), dataDir(), id, save) : null;
    if (!found) return new Response("Not found", { status: 404 });
    return new Response(web(found.open()), { headers: {
      "Content-Type": "image/png", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-cache",
      "Content-Disposition": `${save ? "attachment" : "inline"}; filename="${found.name}"`,
    } });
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

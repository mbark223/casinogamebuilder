import { UserError } from "@/lib/library";
import { answer, getLibrary, isId } from "@/lib/server";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return answer(async () => {
    if (!isId(id)) throw new UserError("Unknown game.");
    await (await getLibrary()).deleteGame(id);
  });
}

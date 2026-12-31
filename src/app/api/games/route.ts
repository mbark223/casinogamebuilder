import { UserError } from "@/lib/library";
import { answer, getLibrary } from "@/lib/server";

const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 5000) : "");

export async function POST(req: Request) {
  return answer(async () => {
    const b = await req.json().catch(() => null);
    if (!b || typeof b !== "object") throw new UserError("The kit details could not be read.");
    const extra = b.extra && typeof b.extra === "object" && !Array.isArray(b.extra) ? b.extra : {};
    return (await getLibrary()).saveGame({ provider: text(b.provider), title: text(b.title), usageRights: text(b.usageRights), placeholder: b.placeholder === true, extra });
  });
}

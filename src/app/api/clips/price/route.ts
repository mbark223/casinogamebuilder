import { priceOf } from "@/lib/clips";
import { answer } from "@/lib/server";

export const POST = (req: Request) => answer(async () => ({ usd: await priceOf(await req.json().catch(() => null)) }));

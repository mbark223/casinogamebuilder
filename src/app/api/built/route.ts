import { buildAds, parseInput } from "@/lib/built";
import { answer, dataDir, getLibrary } from "@/lib/server";

export async function POST(req: Request) {
  return answer(async () => ({ set: await buildAds(await getLibrary(), dataDir(), parseInput(await req.json().catch(() => null))) }));
}

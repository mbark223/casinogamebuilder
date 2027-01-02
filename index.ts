// Example: one Seedance 2.5 clip through fal. Each run is billed.
// Put FAL_KEY=... in .env.local, then: npm run fal:example
import { Fal, settings } from "./src/lib/fal";

const MODEL = "bytedance/seedance-2.5/us/text-to-video";
const input = { prompt: "A cinematic scene at sunset", duration: "5", resolution: "720p", aspect_ratio: "16:9" };

async function main() {
  try { process.loadEnvFile(".env.local"); } catch { /* the settings may already be in the environment */ }
  const s = settings(), fal = new Fal(s);
  if (!s.key) throw new Error("FAL_KEY is missing. Add it to .env.local.");
  const request = await fal.start(MODEL, input), stopAt = Date.now() + 15 * 60_000;
  console.log(`Started ${request}`);
  while (Date.now() < stopAt) {
    const p = await fal.check(request);
    if (p.state === "done") { console.log(`Video: ${p.url}`); return; }
    if (p.state === "failed") throw new Error(p.why);
    await new Promise((ok) => setTimeout(ok, 5000));
  }
  throw new Error(`${request} is still running after 15 minutes. Look for it at fal.ai/dashboard.`);
}

main().catch((e) => { console.error(`No video: ${e instanceof Error ? e.message : "unknown problem"}`); process.exitCode = 1; });

// Example: one Seedance 2.5 clip through the official Higgsfield SDK. Each run is billed.
// Put HF_CREDENTIALS=key-id:key-secret in .env.local, then: npm run higgsfield:example
import { randomUUID } from "node:crypto";
import { createHiggsfieldClient } from "@higgsfield/client/v2";
import { Higgsfield, settings } from "./src/lib/higgsfield";

const MODEL = "bytedance/seedance-2.5/text-to-video";
const input = { prompt: "A cinematic scene at sunset", duration: 5, resolution: "720p", aspect_ratio: "16:9" };

async function main() {
  try { process.loadEnvFile(".env.local"); } catch { /* the settings may already be in the environment */ }
  const s = settings();
  if (!s.key) throw new Error("HF_CREDENTIALS is missing. Add it to .env.local as key-id:key-secret.");

  // The SDK repeats failed submissions, which could bill twice. One try, with a key that makes a repeat safe.
  const client = createHiggsfieldClient({ credentials: s.key, baseURL: s.base, maxRetries: 0, headers: { "Idempotency-Key": randomUUID() } });
  const { request_id: id } = await client.subscribe(MODEL, { input, withPolling: false });
  if (!id) throw new Error("Higgsfield answered without a request number.");
  console.log(`Started request ${id}`);

  // The SDK's own waiting never notices a canceled request, so the status is checked here.
  const api = new Higgsfield(s), stopAt = Date.now() + 15 * 60_000;
  while (Date.now() < stopAt) {
    const p = await api.check(id);
    if (p.state === "done") { console.log(`Video: ${p.url}`); return; }
    if (p.state === "failed") throw new Error(p.why);
    await new Promise((ok) => setTimeout(ok, 5000));
  }
  throw new Error(`Request ${id} is still running after 15 minutes. Look for it at open.higgsfield.ai.`);
}

// Only the message is shown: the SDK's error objects can hold the request headers, and so the key.
main().catch((e) => { console.error(`No video: ${e?.message === "Not enough credits" ? "the Higgsfield API balance is too low. Add funds at open.higgsfield.ai." : e instanceof Error ? e.message : "unknown problem"}`); process.exitCode = 1; });

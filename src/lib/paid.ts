// Online, everyone shares the team password, so a clip that costs money also needs a second one, PAID_PASSWORD, each time.
import { createHash, timingSafeEqual } from "node:crypto";
import { UserError } from "./library";
import { isHosted } from "./session";

type Env = Record<string, string | undefined>;
const digest = (s: string) => createHash("sha256").update(s).digest();
const halfSecond = () => new Promise<void>((ok) => setTimeout(ok, 500));

export function paidState(env: Env = process.env): "open" | "ask" | "not-set-up" {
  if (!isHosted(env)) return "open";
  const pw = env.PAID_PASSWORD ?? "";
  return pw.length >= 12 && pw !== env.TEAM_PASSWORD ? "ask" : "not-set-up";
}

// Wrong guesses are answered one at a time, as at sign-in.
let queue: Promise<unknown> = Promise.resolve();
export async function checkPaid(given: unknown, env: Env = process.env, wait: () => Promise<void> = halfSecond): Promise<void> {
  const state = paidState(env);
  if (state === "open") return;
  if (state === "not-set-up") throw new UserError("Paid clips are switched off on this site.");
  if (typeof given === "string" && timingSafeEqual(digest(given), digest(env.PAID_PASSWORD!))) return;
  await (queue = queue.then(wait));
  throw new UserError("The password for paid clips is not right.");
}

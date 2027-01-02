// One shared team password. On your own computer the app needs none; hosted, it stays shut until one is set.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const COOKIE = "kit-session";
export const DAYS = 30;
type Env = Record<string, string | undefined>;

export const isHosted = (env: Env) => !!(env.HOSTED || env.RAILWAY_ENVIRONMENT || env.RENDER || env.TEAM_PASSWORD);
const password = (env: Env) => ((env.TEAM_PASSWORD ?? "").length >= 12 ? env.TEAM_PASSWORD! : null);
const digest = (s: string) => createHash("sha256").update(s).digest();
const sign = (pw: string, expires: string) => createHmac("sha256", digest(`kit-session:${pw}`)).update(expires).digest("base64url");

/** Changing the password ends every session. */
export function makeSession(pw: string, now = Date.now()): string {
  const expires = String(now + DAYS * 864e5);
  return `${expires}.${sign(pw, expires)}`;
}

export function checkPassword(env: Env, given: string): boolean {
  const pw = password(env);
  return !!pw && timingSafeEqual(digest(given), digest(pw));
}

export function access(env: Env, session: string | undefined, now = Date.now()): "open" | "sign-in" | "not-set-up" {
  if (!isHosted(env)) return "open";
  const pw = password(env);
  if (!pw) return "not-set-up";
  const [expires, sig] = (session ?? "").split(".");
  if (!expires || !sig || !(Number(expires) > now)) return "sign-in";
  return timingSafeEqual(digest(sig), digest(sign(pw, expires))) ? "open" : "sign-in";
}

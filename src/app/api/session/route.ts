import { cookies } from "next/headers";
import { checkPassword, COOKIE, DAYS, makeSession } from "@/lib/session";

// Wrong guesses are answered one at a time, half a second apart, which makes guessing hopeless.
let queue: Promise<unknown> = Promise.resolve();

export async function POST(req: Request) {
  const given = (await req.json().catch(() => null))?.password;
  if (typeof given !== "string" || !checkPassword(process.env, given)) {
    await (queue = queue.then(() => new Promise((ok) => setTimeout(ok, 500))));
    return Response.json({ error: "That password is not right." }, { status: 401 });
  }
  (await cookies()).set(COOKIE, makeSession(process.env.TEAM_PASSWORD!), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: DAYS * 86400, path: "/" });
  return Response.json({ ok: true });
}

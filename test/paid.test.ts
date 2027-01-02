import { describe, expect, it, vi } from "vitest";
import { checkPaid, paidState } from "@/lib/paid";

const PW = "a second long password", hosted = { HOSTED: "1", TEAM_PASSWORD: "correct horse battery", PAID_PASSWORD: PW };
const quick = async () => {};
describe("paid clips", () => {
  it("need no password on your own computer", async () => {
    expect(paidState({})).toBe("open");
    await expect(checkPaid(undefined, {}, quick)).resolves.toBeUndefined();
  });
  it("stay off online until a second password is set", async () => {
    for (const bad of [undefined, "", "short", hosted.TEAM_PASSWORD]) {
      const env = { ...hosted, PAID_PASSWORD: bad };
      expect(paidState(env)).toBe("not-set-up");
      await expect(checkPaid(bad, env, quick)).rejects.toThrow("switched off");
    }
  });
  it("can have a second password of 8 characters or more", () => {
    expect(paidState({ ...hosted, PAID_PASSWORD: "eightchr" })).toBe("ask");
    expect(paidState({ ...hosted, PAID_PASSWORD: "sevench" })).toBe("not-set-up");
  });
  it("need the second password online, every time", async () => {
    expect(paidState(hosted)).toBe("ask");
    await expect(checkPaid(PW, hosted, quick)).resolves.toBeUndefined();
    for (const bad of [undefined, "", hosted.TEAM_PASSWORD, PW + "x", 5, { a: 1 }]) await expect(checkPaid(bad, hosted, quick)).rejects.toThrow("not right");
  });
  it("slows down wrong guesses, one after another", async () => {
    let running = 0, most = 0; const wait = vi.fn(async () => { most = Math.max(most, ++running); await new Promise((ok) => setTimeout(ok, 5)); running--; });
    await Promise.allSettled([1, 2, 3].map(() => checkPaid("guess", hosted, wait)));
    expect(wait).toHaveBeenCalledTimes(3); expect(most).toBe(1);
  });
});
describe("the routes that start paid clips", () => {
  it("refuse without the second password, before anything else happens", async () => {
    const start = vi.fn();
    vi.doMock("@/lib/clips", () => ({ startClip: start, refreshClips: start }));
    vi.doMock("@/lib/ai-creators", () => ({ startCreator: start, refreshCreators: start }));
    vi.doMock("@/lib/brand", () => ({ readBrand: async () => ({ slug: "p" }) }));
    vi.doMock("@/lib/server", async (real) => ({ ...(await real<object>()), getLibrary: async () => ({ getGame: async () => ({ id: "g" }) }) }));
    for (const [k, v] of Object.entries(hosted)) vi.stubEnv(k, v);
    const clips = await import("@/app/api/clips/route"), creators = await import("@/app/api/creators/ai/route");
    const ask = (url: string, body: object) => new Request(`http://x${url}`, { method: "POST", body: JSON.stringify(body) });
    expect((await clips.POST(ask("/api/clips", { game: "g" }))).status).toBe(400);
    expect((await creators.POST(ask("/api/creators/ai", { partner: "p" }))).status).toBe(400);
    expect(start).not.toHaveBeenCalled();
    expect((await creators.POST(ask("/api/creators/ai?price", { partner: "p", paidPassword: PW }))).status).toBe(400);
    expect(start).not.toHaveBeenCalled();
    expect((await clips.POST(ask("/api/clips", { game: "g", paidPassword: PW }))).status).toBe(200);
    expect((await creators.POST(ask("/api/creators/ai", { partner: "p", paidPassword: PW }))).status).toBe(200);
    expect(start).toHaveBeenCalledTimes(2);
    vi.unstubAllEnvs();
  });
});

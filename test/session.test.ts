import { describe, expect, it } from "vitest";
import { access, checkPassword, makeSession } from "@/lib/session";

const PW = "correct horse battery";
const hosted = { HOSTED: "1", TEAM_PASSWORD: PW };
describe("sign-in", () => {
  it("is open on your own computer and closed when hosted", () => {
    expect(access({}, undefined)).toBe("open");
    expect(access(hosted, undefined)).toBe("sign-in");
  });
  it("stays shut when hosted without a good password", () => {
    expect(access({ HOSTED: "1" }, undefined)).toBe("not-set-up");
    expect(access({ HOSTED: "1", TEAM_PASSWORD: "short" }, undefined)).toBe("not-set-up");
    expect(access({ RAILWAY_ENVIRONMENT: "production" }, undefined)).toBe("not-set-up");
  });
  it("accepts its own session until it ends or the password changes", () => {
    const now = Date.now(), s = makeSession(PW, now);
    expect(access(hosted, s, now)).toBe("open");
    expect(access(hosted, s, now + 31 * 864e5)).toBe("sign-in");
    expect(access({ ...hosted, TEAM_PASSWORD: "another long password" }, s, now)).toBe("sign-in");
  });
  it("rejects a changed session", () => {
    const [, sig] = makeSession(PW).split(".");
    for (const bad of [`${Date.now() + 9e9}.${sig}`, "", "x", "1.2", `9999999999999.`, `NaN.${sig}`]) expect(access(hosted, bad)).toBe("sign-in");
  });
  it("checks the password", () => {
    expect(checkPassword(hosted, PW)).toBe(true);
    expect(checkPassword(hosted, PW + "x")).toBe(false);
    expect(checkPassword({ HOSTED: "1" }, "")).toBe(false);
  });
});

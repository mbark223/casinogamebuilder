import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { send } from "@/lib/send";

const body = Buffer.from("0123456789");
const get = (range?: string) => send(new Request("http://x/", { headers: range ? { range } : {} }), 10, (r) => Readable.from([body.subarray(r?.start ?? 0, (r?.end ?? 9) + 1)]), { "Content-Type": "video/mp4" });

describe("sending a file", () => {
  it("sends all of it", async () => {
    const r = get();
    expect([r.status, r.headers.get("content-length"), r.headers.get("accept-ranges"), await r.text()]).toEqual([200, "10", "bytes", "0123456789"]);
  });
  it.each([["bytes=2-4", "234", "bytes 2-4/10"], ["bytes=7-", "789", "bytes 7-9/10"], ["bytes=-2", "89", "bytes 8-9/10"], ["bytes=5-99", "56789", "bytes 5-9/10"]])("sends the part a video player asks for: %s", async (range, text, at) => {
    const r = get(range);
    expect([r.status, r.headers.get("content-range"), r.headers.get("content-type"), await r.text()]).toEqual([206, at, "video/mp4", text]);
  });
  it("refuses a part past the end", () => { expect(get("bytes=20-").status).toBe(416); });
});

describe("a viewer that leaves early", () => {
  it.each([[1, "in the last piece"], [4, "with more to come"]])("closes the file without an error, after %i pieces %s", async (pieces) => {
    const errors: string[] = [], note = (e: Error) => errors.push(e.message);
    process.on("uncaughtException", note);
    let left = pieces;
    const file = new Readable({ read() { this.push(left-- > 0 ? Buffer.alloc(65536) : null); } });
    const reader = send(new Request("http://x/"), 65536 * pieces, () => file, {}).body!.getReader();
    await reader.read();
    await reader.cancel();
    await new Promise((done) => setTimeout(done, 50));
    process.off("uncaughtException", note);
    expect([errors, file.destroyed]).toEqual([[], true]);
  });
});

import type { Readable } from "node:stream";

/** Reads only as the viewer asks. Readable.toWeb can throw "Controller is already closed" outside any handler when a viewer leaves partway. */
export function web(file: Readable): ReadableStream {
  const pieces = file[Symbol.asyncIterator]();
  return new ReadableStream({
    async pull(c) {
      const { done, value } = await pieces.next();
      if (done) c.close(); else c.enqueue(new Uint8Array(value));
    },
    cancel() { file.destroy(); },
  }, { highWaterMark: 0 });
}

/** Sends a file, or the part of it that was asked for: browsers need byte ranges to play and seek in video and audio. */
export function send(req: Request, bytes: number, open: (range?: { start: number; end: number }) => Readable, headers: Record<string, string>): Response {
  const base = { ...headers, "Accept-Ranges": "bytes" };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (!range || !(range[1] || range[2])) return new Response(web(open()), { headers: { ...base, "Content-Length": String(bytes) } });
  const start = range[1] ? Number(range[1]) : Math.max(0, bytes - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), bytes - 1) : bytes - 1;
  if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${bytes}` } });
  return new Response(web(open({ start, end })), { status: 206, headers: { ...base, "Content-Range": `bytes ${start}-${end}/${bytes}`, "Content-Length": String(end - start + 1) } });
}

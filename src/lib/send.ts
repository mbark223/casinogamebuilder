import { Readable } from "node:stream";

const web = (s: Readable) => Readable.toWeb(s) as unknown as ReadableStream;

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

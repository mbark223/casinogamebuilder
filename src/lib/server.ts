import path from "node:path";
import { Readable } from "node:stream";
import { openLibrary, UserError, type Library } from "./library";

// One library per process, also across hot reloads in development.
const holder = globalThis as unknown as { kitLibrary?: Promise<Library> };

export const dataDir = () => path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR ?? "data");

export function getLibrary(): Promise<Library> {
  holder.kitLibrary ??= openLibrary(dataDir()).catch((e) => {
    holder.kitLibrary = undefined;
    throw e;
  });
  return holder.kitLibrary;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isId = (id: string) => UUID.test(id);

export async function answer(work: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json((await work()) ?? { ok: true });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: 400 });
    console.error(e);
    return Response.json({ error: "Something went wrong on the server. Try again." }, { status: 500 });
  }
}

/** Browsers need byte ranges to seek in video and audio. */
export function sendFile(req: Request, bytes: number, open: (range?: { start: number; end: number }) => Readable, extra: Record<string, string>): Response {
  const web = (s: Readable) => Readable.toWeb(s) as unknown as ReadableStream;
  const headers = { ...extra, "Accept-Ranges": "bytes" };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, bytes - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), bytes - 1) : bytes - 1;
    if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${bytes}` } });
    return new Response(web(open({ start, end })), { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${bytes}`, "Content-Length": String(end - start + 1) } });
  }
  return new Response(web(open()), { headers: { ...headers, "Content-Length": String(bytes) } });
}

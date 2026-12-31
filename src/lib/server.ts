import path from "node:path";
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

// Walks a downloaded file: a plain file is passed through, a zip is opened, and so are zips inside it.
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createInflateRaw } from "node:zlib";
import yauzl from "yauzl";

export type OnFile = (path: string, file: string) => Promise<void>;
export type OnLost = (path: string) => void;
type Want = (path: string) => boolean;

export const isZip = (name: string) => /\.zip$/i.test(name);

export async function eachFile(file: string, name: string, tempDir: string, onFile: OnFile, onLost: OnLost, want: Want = () => true): Promise<void> {
  if (!isZip(name)) return onFile(name, file);

  const unpack = async (entry: string, body: Readable | (() => Promise<Readable>)) => {
    const full = `${name}/${entry.replace(/^\/+/, "")}`;
    if (!isZip(entry) && !want(full)) return;
    const temp = path.join(tempDir, randomUUID());
    try {
      try {
        await pipeline(typeof body === "function" ? await body() : body, createWriteStream(temp));
      } catch { return onLost(full); }
      await eachFile(temp, full, tempDir, onFile, onLost, want);
    } finally { await rm(temp, { force: true }); }
  };

  let zip: yauzl.ZipFile;
  try {
    zip = await new Promise((ok, no) => yauzl.open(file, { lazyEntries: true, autoClose: false }, (e, z) => (e ? no(e) : ok(z))));
  } catch {
    return salvage(file, name, tempDir, onFile, onLost, want, unpack);
  }
  try {
    await new Promise<void>((done, fail) => {
      zip.on("error", fail).on("end", done).on("entry", (entry: yauzl.Entry) => {
        if (entry.fileName.endsWith("/")) return zip.readEntry();
        unpack(entry.fileName, () => new Promise<Readable>((ok, no) => zip.openReadStream(entry, (e: Error | null, s: Readable) => (e ? no(e) : ok(s)))))
          .then(() => zip.readEntry(), fail);
      }).readEntry();
    });
  } finally { zip.close(); }
}

/** A cut-off upload has no table of contents, so read the files one after another until the cut. */
async function salvage(file: string, name: string, tempDir: string, onFile: OnFile, onLost: OnLost, want: Want, unpack: (entry: string, body: Readable) => Promise<void>) {
  const { size } = await stat(file);
  const handle = await open(file);
  let at = 0, found = false;
  try {
    while (at + 30 <= size) {
      const head = Buffer.alloc(30);
      await handle.read(head, 0, 30, at);
      if (head.readUInt32LE(0) !== 0x04034b50) break;
      const packed = head.readUInt32LE(18), nameLength = head.readUInt16LE(26);
      const start = at + 30 + nameLength + head.readUInt16LE(28);
      const sizeUnknown = (head.readUInt16LE(6) & 8) !== 0 && !packed;
      if (sizeUnknown || packed === 0xffffffff || start > size) break;
      const nameBytes = Buffer.alloc(nameLength);
      await handle.read(nameBytes, 0, nameLength, at + 30);
      const entry = nameBytes.toString("utf8");
      const end = start + packed;
      found = true;
      if (!entry.endsWith("/")) {
        const body = () => {
          const raw = packed ? createReadStream(file, { start, end: Math.min(end, size) - 1 }) : Readable.from([]);
          if (head.readUInt16LE(8) === 0 || !packed) return raw;
          const inflate = createInflateRaw();
          raw.on("error", (e: Error) => inflate.destroy(e));
          return raw.pipe(inflate);
        };
        if (end <= size) await unpack(entry, body());
        else if (isZip(entry)) {
          // The cut runs through an inner zip: unpack what is there and salvage that too.
          const temp = path.join(tempDir, randomUUID());
          try {
            await pipeline(body(), createWriteStream(temp)).catch(() => {});
            await eachFile(temp, `${name}/${entry}`, tempDir, onFile, onLost, want);
          } finally { await rm(temp, { force: true }); }
        } else onLost(`${name}/${entry}`);
      }
      at = end;
    }
  } finally { await handle.close(); }
  if (!found) onLost(name);
}

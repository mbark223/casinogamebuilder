// Where file bytes live. Swap this for object storage when the app is hosted.
import { createReadStream } from "node:fs";
import { copyFile, mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";

export interface Storage {
  /** Takes ownership of a finished temporary file. */
  putFile(key: string, tempFile: string): Promise<void>;
  putBytes(key: string, bytes: Buffer): Promise<void>;
  open(key: string, range?: { start: number; end: number }): Readable;
  /** A path on this computer, for tools that only read files. Object storage would have to download it first. */
  local(key: string): Promise<string>;
  remove(key: string): Promise<void>;
  removeAll(prefix: string): Promise<void>;
}

export class DiskStorage implements Storage {
  constructor(private root: string) {}
  private at(key: string) { return path.join(this.root, key); }
  async putFile(key: string, tempFile: string) {
    await mkdir(path.dirname(this.at(key)), { recursive: true });
    await rename(tempFile, this.at(key)).catch(async (e) => {
      if (e.code !== "EXDEV") throw e;
      await copyFile(tempFile, this.at(key));
      await rm(tempFile);
    });
  }
  async putBytes(key: string, bytes: Buffer) {
    await mkdir(path.dirname(this.at(key)), { recursive: true });
    await writeFile(this.at(key), bytes);
  }
  open(key: string, range?: { start: number; end: number }) { return createReadStream(this.at(key), range); }
  async local(key: string) { return this.at(key); }
  async remove(key: string) { await rm(this.at(key), { force: true }); }
  async removeAll(prefix: string) { await rm(this.at(prefix), { recursive: true, force: true }); }
}

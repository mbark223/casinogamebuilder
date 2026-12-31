// Reads what the readiness rules need from an uploaded file.
import path from "node:path";
import sharp from "sharp";
import { ALL_FORMATS, FilePathSource, Input } from "mediabunny";

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", avif: "image/avif", svg: "image/svg+xml",
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska", avi: "video/x-msvideo",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac",
};

export type Probe = {
  kind: "image" | "video" | "audio" | "other";
  mime: string;
  width: number | null; height: number | null; transparent: boolean | null; duration: number | null;
  problem: string | null;
  thumb: Buffer | null;
};

export async function probe(file: string, name: string): Promise<Probe> {
  const mime = MIME[path.extname(name).slice(1).toLowerCase()] ?? "application/octet-stream";
  const base: Probe = { kind: "other", mime, width: null, height: null, transparent: null, duration: null, problem: null, thumb: null };
  const kind = mime.split("/")[0];

  if (kind === "image") {
    try {
      const meta = await sharp(file).metadata();
      const [w, h] = (meta.orientation ?? 1) >= 5 ? [meta.height, meta.width] : [meta.width, meta.height];
      const transparent = meta.hasAlpha ? !(await sharp(file).stats()).isOpaque : false;
      const thumb = await sharp(file).rotate().resize(720, 720, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
      return { ...base, kind: "image", width: w, height: h, transparent, thumb };
    } catch {
      return { ...base, problem: "This image could not be read." };
    }
  }
  if (kind === "video" || kind === "audio") {
    const input = new Input({ source: new FilePathSource(file), formats: ALL_FORMATS });
    try {
      const track = await input.getPrimaryVideoTrack();
      const duration = await input.computeDuration();
      return { ...base, kind, duration, width: track?.displayWidth ?? null, height: track?.displayHeight ?? null };
    } catch {
      return { ...base, kind, problem: "The length of this file could not be read." };
    } finally {
      input.dispose();
    }
  }
  return base;
}

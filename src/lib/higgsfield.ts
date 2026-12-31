// The Higgsfield API: price, upload, start, check, tidy up. Server only.
// Docs: https://docs.higgsfield.ai. It has its own prepaid dollar balance, apart from a Higgsfield plan's credits.
import { UserError } from "./library";
import type { MotionModel } from "./motion";

type Env = Record<string, string | undefined>;
export type ClipInput = { prompt: string; image_url: string; duration: number; resolution: string; end_image_url?: string; generate_audio?: boolean };
export type Progress = { state: "waiting" } | { state: "done"; url: string } | { state: "failed"; why: string };

const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;
const TROUBLE: Record<number, string> = {
  401: "Higgsfield did not accept the API key.",
  403: "The Higgsfield API balance is too low. Add funds at open.higgsfield.ai.",
  404: "This Higgsfield account can't use that model.",
  423: "Higgsfield has paused this model. Pick another or try later.",
  429: "Higgsfield is busy with earlier clips. Try again in a few minutes.",
};

export function settings(env: Env = process.env) {
  const key = env.HF_CREDENTIALS?.trim() ?? "";
  const max = Number(env.HIGGSFIELD_MAX_USD ?? 5);
  return {
    key: /^[^:\s]+:[^:\s]+$/.test(key) ? key : null,
    base: (env.HIGGSFIELD_API_URL ?? "https://api.higgsfield.ai").replace(/\/$/, ""),
    /** Real kits may be sent, as decided on 2026-12-31. HIGGSFIELD_KITS=placeholders stops that again. */
    realKits: env.HIGGSFIELD_KITS !== "placeholders",
    maxUsd: Number.isFinite(max) && max > 0 ? max : 5,
  };
}

export const inputFor = (m: MotionModel, prompt: string, seconds: number, resolution: string, imageUrl: string, loop: boolean): ClipInput => ({
  prompt, image_url: imageUrl, duration: seconds, resolution,
  ...(loop ? { end_image_url: imageUrl } : {}),
  ...(m.audioSwitch ? { generate_audio: false } : {}),
});

export class Higgsfield {
  constructor(private s = settings(), private wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms))) {}

  private async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, tries = 1): Promise<any> {
    if (!this.s.key) throw new UserError("Higgsfield is not connected yet.");
    for (let n = 1; ; n++) {
      const res = await fetch(this.s.base + path, {
        method, headers: { Authorization: `Key ${this.s.key}`, "Content-Type": "application/json", ...headers },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000),
      }).catch(() => null);
      if (res?.ok) return res.json().catch(() => ({}));
      if ((!res || res.status >= 500) && n < tries) { await this.wait(1000 * 2 ** n); continue; }
      const said = res ? JSON.stringify((await res.json().catch(() => null))?.detail ?? "").slice(0, 300) : "no answer";
      console.error(`Higgsfield ${method} ${path}: ${res?.status ?? "no answer"} ${said}`);
      throw new UserError(res ? TROUBLE[res.status] ?? (res.status < 500 ? `Higgsfield refused this request: ${said}` : "Higgsfield had a problem. Try again in a few minutes.") : "Higgsfield did not answer. Try again in a few minutes.");
    }
  }

  /**
   * The most a clip can cost. Higgsfield answers some models with the exact amount, and others only with a sentence
   * of rates per second, before any discount, such as "720p: $0.2647; 1080p: $0.6518".
   */
  async price(model: string, input: ClipInput): Promise<number> {
    const r = await this.call("POST", `/estimate/${model}`, input, {}, 3);
    const text: string = /per (video )?second/i.test(r.pricing_description ?? "") ? r.pricing_description : "";
    const rate = new RegExp(`\\b${input.resolution}\\b[^$;,.]*\\$(\\d+(?:\\.\\d+)?)`, "i").exec(text)?.[1];
    const usd = r.usd !== undefined ? Number(r.usd) : rate ? Number(rate) * input.duration : NaN;
    if (!(usd > 0)) throw new UserError("Higgsfield did not give a price, so nothing was started.");
    return Math.ceil(usd * 100 - 1e-6) / 100;
  }

  async upload(jpeg: Buffer): Promise<string> {
    const to = await this.call("POST", "/files/generate-upload-url", { content_type: "image/jpeg" }, {}, 3);
    // The storage address must not get the API key.
    const res = await fetch(to.upload_url, { method: "PUT", headers: to.upload_headers, body: new Uint8Array(jpeg), signal: AbortSignal.timeout(120_000) }).catch(() => null);
    if (!res?.ok) throw new UserError("The picture could not be sent to Higgsfield. Nothing was charged.");
    return to.public_url;
  }

  /** The key makes a repeat of the same request safe: Higgsfield starts and charges it once. */
  async start(model: string, input: ClipInput, key: string): Promise<string> {
    const { request_id: id } = await this.call("POST", `/${model}`, input, { "Idempotency-Key": key }, 3);
    if (typeof id !== "string" || !REQUEST_ID.test(id)) throw new UserError("Higgsfield answered without a request number. Check open.higgsfield.ai before trying again.");
    return id;
  }

  async check(id: string): Promise<Progress> {
    const r = await this.call("GET", `/requests/${id}/status`, undefined, {}, 2);
    if (r.status === "completed") return typeof r.video?.url === "string" ? { state: "done", url: r.video.url } : { state: "failed", why: "Higgsfield finished without a video." };
    if (r.status === "nsfw") return { state: "failed", why: "Higgsfield's content filter refused this clip. It was not charged." };
    if (r.status === "canceled") return { state: "failed", why: "This clip was canceled at Higgsfield before it was made. It was not charged." };
    if (r.status === "failed") return { state: "failed", why: "Higgsfield could not make this clip. It was not charged." };
    return { state: "waiting" };
  }

  /** Removes the prompt and result from Higgsfield once we have our own copy. */
  forget(id: string) { return this.call("DELETE", `/requests/${id}`).catch(() => {}); }
}

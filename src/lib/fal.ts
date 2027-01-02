// The fal API: price, upload, start, check. Server only. Docs: https://fal.ai/docs
import { UserError } from "./library";
import type { MotionModel } from "./motion";

type Env = Record<string, string | undefined>;
export type Input = Record<string, string | number | boolean>;
export type Progress = { state: "waiting" } | { state: "done"; url: string } | { state: "failed"; why: string };

const DAY = 86_400;
const TROUBLE: Record<number, string> = {
  401: "fal did not accept the API key.",
  403: "fal refused this. The balance may be used up, or the key may not allow this model. Check fal.ai/dashboard/billing.",
  404: "fal does not have that model any more. Pick another.",
  429: "fal is busy with earlier clips. Try again in a few minutes.",
};

export function settings(env: Env = process.env) {
  const max = Number(env.FAL_MAX_USD ?? 5), month = Number(env.FAL_MONTH_USD?.trim() || NaN), test = env.FAL_TEST_URL?.replace(/\/$/, "");
  return {
    key: env.FAL_KEY?.trim() || null,
    queue: test ?? "https://queue.fal.run", files: test ?? "https://rest.fal.ai", direct: test ?? "https://fal.run", platform: test ?? "https://api.fal.ai",
    /** Real kits may be sent, as decided on 2026-12-31. FAL_KITS=placeholders stops that again. */
    realKits: env.FAL_KITS !== "placeholders",
    maxUsd: Number.isFinite(max) && max > 0 ? max : 5,
    /** For all paid clips in a calendar month. Null is no limit; 0 stops them all. */
    monthUsd: Number.isFinite(month) && month >= 0 ? month : null,
  };
}

/** Seedance and Kling name the same things differently. */
export const inputFor = (m: MotionModel, prompt: string, seconds: number, resolution: string, imageUrl: string, loop: boolean): Input => ({
  prompt, resolution,
  ...(m.maker === "kling" ? { start_image_url: imageUrl, duration: seconds } : { image_url: imageUrl, duration: String(seconds), generate_audio: false }),
  ...(loop ? { end_image_url: imageUrl } : {}),
});

export class Fal {
  constructor(private s = settings(), private wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms))) {}

  private async send(method: string, url: string, body?: unknown, headers: Record<string, string> = {}, tries = 1): Promise<{ status: number; body: any }> {
    if (!this.s.key) throw new UserError("fal is not connected yet.");
    for (let n = 1; ; n++) {
      const res = await fetch(url, {
        method, headers: { Authorization: `Key ${this.s.key}`, "Content-Type": "application/json", ...headers },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000),
      }).catch(() => null);
      if ((!res || res.status >= 500) && n < tries) { await this.wait(1000 * 2 ** n); continue; }
      return { status: res?.status ?? 0, body: await res?.json().catch(() => null) };
    }
  }
  private async call(method: string, url: string, body?: unknown, headers: Record<string, string> = {}, tries = 1): Promise<any> {
    const r = await this.send(method, url, body, headers, tries);
    if (r.status >= 200 && r.status < 300) return r.body ?? {};
    const said = JSON.stringify(r.body?.detail ?? r.body?.error ?? "").slice(0, 300);
    console.error(`fal ${method} ${new URL(url).pathname}: ${r.status || "no answer"} ${said}`);
    throw new UserError(!r.status ? "fal did not answer. Try again in a few minutes." : TROUBLE[r.status] ?? (r.status < 500 ? `fal refused this request: ${said}` : "fal had a problem. Try again in a few minutes."));
  }

  /**
   * What a clip costs on this account. fal can only price a picture's clip after fetching the picture, so this asks
   * for the same model's text version in the same shape, which costs the same, and sends nothing from the kit.
   */
  async price(model: string, input: Input, shape: string): Promise<number> {
    const ask: Input = { prompt: "x", aspect_ratio: shape, duration: input.duration, resolution: input.resolution };
    const r = await this.call("POST", `${this.s.platform}/v1/models/pricing/estimate?expand=account_pricing`, { items: [{ endpoint_id: model.replace("image-to-video", "text-to-video"), input: ask }] }, {}, 3);
    const usd = r.status === "complete" ? Number(r.cost_total ?? NaN) : NaN;
    if (!(usd > 0)) throw new UserError("fal did not give a price, so nothing was started.");
    return Math.ceil(usd * 100 - 1e-6) / 100;
  }

  /** fal deletes the file after a day. Until then anyone with its long random address could open it. */
  async upload(file: Buffer, type = "image/jpeg", name = "picture.jpg"): Promise<string> {
    const to = await this.call("POST", `${this.s.files}/storage/upload/initiate?storage_type=fal-cdn-v3`, { content_type: type, file_name: name }, { "X-Fal-Object-Lifecycle": JSON.stringify({ expiration_duration_seconds: DAY }) }, 3);
    // The storage address must not get the API key.
    const res = await fetch(to.upload_url, { method: "PUT", headers: { "Content-Type": type }, body: new Uint8Array(file), signal: AbortSignal.timeout(120_000) }).catch(() => null);
    if (!res?.ok) throw new UserError("The file could not be sent to fal. Nothing was charged.");
    return to.file_url;
  }

  /** Tried once only: fal has no way to mark a repeat, so a second try could start and bill a second clip. */
  async start(model: string, input: Input): Promise<string> {
    const r = await this.send("POST", `${this.s.queue}/${model}`, input, { "X-Fal-Object-Lifecycle-Preference": JSON.stringify({ expiration_duration_seconds: 7 * DAY }) });
    if (!r.status || r.status >= 500) throw new UserError("fal did not confirm this clip. It may still have started, so look at fal.ai/dashboard before trying again.");
    if (r.status >= 300) throw new UserError(TROUBLE[r.status] ?? `fal refused this request: ${JSON.stringify(r.body?.detail ?? "").slice(0, 300)}`);
    const id = r.body?.request_id;
    if (typeof id !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(id)) throw new UserError("fal answered without a request number. Look at fal.ai/dashboard before trying again.");
    return `${model.split("/").slice(0, 2).join("/")}/requests/${id}`;
  }

  /** Writes down what is said in an mp3; the model refuses video files. Costs well under a cent. Gives null when it can't. */
  async listen(mp3: Buffer): Promise<string | null> {
    const url = await this.upload(mp3, "audio/mpeg", "speech.mp3");
    const r = await this.send("POST", `${this.s.direct}/fal-ai/elevenlabs/speech-to-text/scribe-v2`, { audio_url: url, language_code: "eng", tag_audio_events: false, diarize: false });
    const text = r.status === 200 && typeof r.body?.text === "string" ? r.body.text.trim() : "";
    if (!text) console.error(`fal listen: ${r.status || "no answer"}`);
    return text || null;
  }

  /** Takes what start() returned. fal calls failed and canceled clips COMPLETED too, so the result decides. */
  async check(request: string): Promise<Progress> {
    const now = await this.call("GET", `${this.s.queue}/${request}/status`, undefined, {}, 2);
    if (now.status !== "COMPLETED") return { state: "waiting" };
    const r = await this.send("GET", `${this.s.queue}/${request}`, undefined, {}, 2);
    if (r.status === 200) return typeof r.body?.video?.url === "string" ? { state: "done", url: r.body.video.url } : { state: "failed", why: "fal finished without a video." };
    const said = JSON.stringify(r.body ?? "");
    console.error(`fal result ${request}: ${r.status} ${said.slice(0, 300)}`);
    if (said.includes("content_policy_violation")) return { state: "failed", why: "The model's content filter refused this clip." };
    if (r.status === 499) return { state: "failed", why: "This clip was canceled at fal." };
    if (r.status === 404) return { state: "failed", why: "fal no longer has this clip." };
    // The clip itself failing and fal being down for a moment can both be a 500. The status says which.
    if ((r.status === 0 || r.status >= 500 || r.status === 429 || r.status === 401 || r.status === 403) && !now.error) return { state: "waiting" };
    return { state: "failed", why: "fal could not make this clip." };
  }
}

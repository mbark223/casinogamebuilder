"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AiCreator } from "./ai-creator";
import { AD_FORMATS, breakLines, CREATOR, EXTRAS, FILMS, MAX_HOOK, plainLines, recordingNeeded, SIZES, type AdFormat, type AdInput, type Layout, type SizeId, type Structure } from "@/lib/ad-rules";
import { stillNeeded, type Need } from "@/lib/needs";

export type Pic = { id: string; name: string; tall: boolean; clear: boolean };
type Market = { id: string; name: string; offer: "required" | "never"; disclaimer: string; places: { name: string; live: boolean }[]; choices: { headline: string; terms: string; lines: string }[]; accents: string[] };
export type FormData = { partner: string; brand: string; game: string; fal: boolean; askPaid: boolean; gameId: string; markets: Market[]; art: Record<"logo" | "background" | "screen" | "character" | "symbol", Pic[]>; topSymbol: string; symbols: number; from: AdInput | null; /** Picked in the overview of games. */ format: AdFormat | null; recordings: Recording[]; clips: Clip[]; formats: { id: AdFormat; ready: boolean; missing: string }[] };
type Recording = { id: string; name: string; seconds: number; width: number; height: number };
type Clip = { id: string; name: string; seconds: number; state: "waiting" | "ready" | "failed"; error: string | null; ai: { script: string; heard: string | null; model: string; usd: number } | null };

function Pictures({ name, title, pics, value, set, none }: { name: string; title: string; pics: Pic[]; value: string; set: (id: string) => void; none?: string }) {
  if (!pics.length) return null;
  return (
    <fieldset className="pics"><legend>{title}</legend>
      <ul>
        {none && <li><label><input type="radio" name={name} checked={!value} onChange={() => set("")} /><span className="none">{none}</span></label></li>}
        {pics.map((p) => <li key={p.id}><label title={p.name}><input type="radio" name={name} checked={value === p.id} onChange={() => set(p.id)} /><img className={p.clear ? "clear" : ""} src={`/api/assets/${p.id}?thumb`} alt={p.name} loading="lazy" /></label></li>)}
      </ul>
    </fieldset>
  );
}

const time = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
/** A video to scrub through, and a button that takes the moment it is stopped at. */
/** How the starting point was chosen: still looking, picked by the app, picked by hand, or the app could not look. */
type Chosen = "looking" | "app" | "hand" | "failed";
function Moment({ src, start, most, set, chosen, again }: { src: string; start: number; most: number; set: (s: number) => void; /** Not given for a creator's clip, which the app doesn't choose from. */ chosen?: Chosen; again?: () => void }) {
  const video = useRef<HTMLVideoElement>(null), top = Math.max(0, Math.floor(most * 10) / 10);
  // A start that the app picked is shown in the player straight away.
  useEffect(() => { if (chosen === "app" && video.current) video.current.currentTime = start; }, [chosen, start]);
  const take = (s: number) => set(Math.min(top, Math.max(0, Math.round(s * 10) / 10)));
  return (
    <div className="moment">
      <video ref={video} src={`${src}#t=${start}`} controls playsInline preload="metadata" />
      <div>
        <label><span>Starts at, in seconds</span><input type="number" min={0} max={top} step={0.1} value={start} onChange={(e) => take(Number(e.target.value))} onBlur={() => { if (video.current) video.current.currentTime = start; }} /></label>
        <p><button type="button" className="button quiet" onClick={() => take(video.current?.currentTime ?? 0)}>Start where the video is now</button></p>
        {chosen && <p className="small" role="status">{chosen === "looking" ? "Looking through the recording for the best moment…" : chosen === "app" ? "Picked for you. Play it to check, and change it if you like." : chosen === "failed" ? "The best moment could not be found, so pick one yourself." : ""}</p>}
        {(chosen === "hand" || chosen === "failed") && <p><button type="button" className="button quiet" onClick={again}>Pick the best moment for me</button></p>}
        <p className="muted small">The latest start that leaves enough is {time(top)}.</p>
      </div>
    </div>
  );
}

function Clips({ data, market, value, set }: { data: FormData; market: Market; value: string; set: (c: Clip | null) => void }) {
  const router = useRouter(), [agreed, setAgreed] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), pick = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<"ai" | "upload">("ai"), ready = data.clips.filter((c) => c.state === "ready"), others = data.clips.filter((c) => c.state !== "ready"), waiting = others.filter((c) => c.state === "waiting").length;
  // While fal is working, ask every few seconds, and show the clip once it is saved.
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(async () => {
      const now: { state: string }[] | null = await fetch(`/api/creators/ai?partner=${encodeURIComponent(data.partner)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (now && now.filter((c) => c.state === "waiting").length !== waiting) router.refresh();
    }, 5000);
    return () => clearInterval(timer);
  }, [waiting, data.partner, router]);
  const drop = (id: string) => void call(() => fetch(`/api/creators/${id}`, { method: "DELETE" }));
  async function call(work: () => Promise<Response>) {
    setBusy(true); setError("");
    try { const res = await work(); if (!res.ok) throw new Error((await res.json()).error); router.refresh(); } catch (e) { setError((e as Error).message || "That did not work. Try again."); }
    setBusy(false);
  }
  return (
    <>
      {!!ready.length && <fieldset className="choices"><legend>Clips for this partner</legend>{ready.map((c) => <label key={c.id}><input type="radio" name="clip" checked={value === c.id} onChange={() => set(c)} /> {c.name} <span className="muted">{time(c.seconds)}</span></label>)}</fieldset>}
      {others.map((c) => <p key={c.id} role="status">{c.state === "waiting" ? <><progress aria-label="Making the clip" /> {c.ai?.model} is making &quot;{c.name}&quot;. This takes a few minutes, and you can leave the page.</> : <><span className="warn">&quot;{c.name}&quot; was not made. {c.error}</span> <button type="button" className="link" onClick={() => drop(c.id)}>Clear</button></>}</p>)}
      <fieldset className="choices"><legend>Add a clip</legend>{([["ai", "Make a creator with AI"], ["upload", "Upload a real creator's clip"]] as const).map(([id, name]) => <label key={id}><input type="radio" name="source" checked={source === id} onChange={() => setSource(id)} /> {name}</label>)}</fieldset>
      {source === "ai" && <AiCreator partner={data.partner} brand={data.brand} game={data.game} market={market} connected={data.fal} askPaid={data.askPaid} />}
      <div className="upload">
        {source === "upload" && <>
        <label className="agree"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> The creator is 21 or older and has agreed to this use in ads</label>
        <label><span>Add a creator&apos;s clip, mp4 or mov, upright if possible</span><input ref={pick} type="file" accept="video/mp4,video/quicktime,video/webm,.m4v" disabled={!agreed || busy} onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void call(() => fetch(`/api/creators?${new URLSearchParams({ partner: data.partner, name: file.name, agreed: "yes" })}`, { method: "PUT", body: file })).then(() => { if (pick.current) pick.current.value = ""; });
        }} /></label></>}
        {busy && <p className="muted" role="status">Working…</p>}
        {error && <p className="warn" role="alert">{error}</p>}
        {value && data.clips.some((c) => c.id === value) && <p><button type="button" className="button quiet" disabled={busy} onClick={() => { if (confirm("Remove this clip? Ads made with it can no longer be downloaded.")) { set(null); drop(value); } }}>Remove the chosen clip</button></p>}
      </div>
    </>
  );
}

export function AdForm({ data }: { data: FormData }) {
  const router = useRouter(), f = data.from;
  const start = data.markets.find((m) => m.id === f?.market) ?? data.markets.find((m) => m.places.some((p) => p.live)) ?? data.markets[0];
  const fresh = (m: Market) => ({ market: m.id, places: m.places.filter((p) => p.live).map((p) => p.name), headline: m.choices[0]?.headline ?? "", lines: m.choices[0]?.lines ?? "", terms: m.choices[0]?.terms ?? "", code: "", cta: "" });
  const [copy, setCopy] = useState(() => (f ? { market: f.market, places: f.places, headline: f.headline, lines: f.lines, terms: f.terms, code: f.code, cta: f.cta } : fresh(start)));
  const [when, setWhen] = useState({ starts: f?.starts ?? "", ends: f?.ends ?? "" });
  const [sizes, setSizes] = useState<SizeId[]>(f?.sizes ?? ["square", "story"]);
  const [layout, setLayout] = useState<Layout | "auto">(f?.layout ?? "auto");
  const [art, setArt] = useState(f?.art ?? { logo: data.art.logo[0]?.id ?? "", background: data.art.background[0]?.id ?? "", screen: data.art.screen[0]?.id ?? "", character: data.art.screen.length ? "" : data.art.character[0]?.id ?? "" });
  const isReady = (id: AdFormat) => data.formats.some((x) => x.id === id && x.ready);
  const [format, setFormat] = useState<AdFormat>(f && isReady(f.format) ? f.format : data.format && isReady(data.format) ? data.format : data.formats.find((x) => x.ready)!.id);
  const first = data.clips.find((c) => c.state === "ready");
  const [film, setFilm] = useState(f?.film.recording ? f.film : { ...EXTRAS.film, recording: data.recordings.find((r) => r.seconds >= 10)?.id ?? data.recordings[0]?.id ?? "" });
  const [by, setBy] = useState<Chosen>(f?.film.recording ? "hand" : "looking"), [tries, setTries] = useState(0);
  const [ugc, setUgc] = useState(f?.ugc ?? { ...EXTRAS.ugc, clip: first?.id ?? "", seconds: Math.min(EXTRAS.ugc.seconds, Math.floor(first?.seconds ?? 99)) }), [links, setLinks] = useState(f?.links ?? EXTRAS.links);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const moving = format === "video" || format === "ugc", fits: readonly SizeId[] = AD_FORMATS[format].sizes, chosen = sizes.filter((s) => fits.includes(s));
  const recording = data.recordings.find((r) => r.id === film.recording), clip = data.clips.find((c) => c.id === ugc.clip && c.state === "ready"), need = recordingNeeded({ format, film, ugc });
  const m = data.markets.find((x) => x.id === copy.market)!, needsOffer = m.offer === "required";
  // The app picks the start again when the recording or the length changes, until someone picks their own.
  const byApp = by !== "hand", canLook = moving && !!recording && Number.isFinite(need) && recording.seconds >= need;
  useEffect(() => {
    if (!byApp || !canLook) return;
    const stop = new AbortController();
    setBy("looking");
    const wait = setTimeout(async () => {
      try {
        const res = await fetch(`/api/assets/${film.recording}/moment?seconds=${need.toFixed(2)}`, { signal: stop.signal });
        if (!res.ok) throw new Error();
        const { start } = await res.json();
        setFilm((x) => ({ ...x, start: Math.floor(start * 10) / 10 })); setBy("app");
      } catch { if (!stop.signal.aborted) setBy("failed"); }
    }, 300);
    return () => { clearTimeout(wait); stop.abort(); };
  }, [byApp, canLook, film.recording, need, tries]);
  const needs = stillNeeded({ format, places: copy.places, headline: copy.headline, terms: copy.terms, sizes: chosen, film, ugc }, { looking: canLook && by === "looking", offer: m.offer, clips: data.clips, recordings: data.recordings, logos: data.art.logo.length });
  const useClip = (c: Clip | null) => setUgc((u) => ({ ...u, clip: c?.id ?? "", start: 0, seconds: Math.min(EXTRAS.ugc.seconds, Math.floor(c?.seconds ?? 99)) }));
  // A clip that was just made or uploaded is picked, unless another one already is.
  useEffect(() => { if (first && !ugc.clip) useClip(first); }, [first?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const jump = (to: Need["at"]) => { const el = document.getElementById(`ad-${to}`); el?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); el?.focus({ preventScroll: true }); };
  const saved = m.choices.findIndex((c) => c.headline === copy.headline && c.terms === copy.terms);
  const change = (part: Partial<typeof copy>) => setCopy((c) => ({ ...c, ...part }));
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function build(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/built", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ partner: data.partner, gameId: data.gameId, ...copy, ...when, sizes: chosen, layout, art, format, film, ugc, links }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      router.push(`/build?set=${body.set}`);
      window.scrollTo({ top: 0 });
    } catch (x) { setError((x as Error).message || "That did not work. Try again."); } finally { setBusy(false); }
  }

  return (
    <form className="ad-form" onSubmit={build}>
      <section><h2>Format</h2>
        <ul className="kinds">{data.formats.map((x) => <li key={x.id}><label className={x.ready ? "" : "off"}><input type="radio" name="format" checked={format === x.id} disabled={!x.ready} onChange={() => setFormat(x.id)} /><span><b>{AD_FORMATS[x.id].name}</b><span>{x.ready ? AD_FORMATS[x.id].about : `This kit needs ${x.missing}`}</span></span></label></li>)}</ul>
      </section>
      <section id="ad-market" tabIndex={-1}><h2>Market</h2>
        <div className="choices">{data.markets.map((x) => <label key={x.id}><input type="radio" name="market" checked={x.id === m.id} onChange={() => setCopy(fresh(x))} /> {x.name}</label>)}</div>
        <p className={needsOffer ? "rule" : "rule never"}>{needsOffer ? "Every ad needs an offer" : "Never use offer or reward wording"}</p>
        <fieldset className="choices"><legend>Where the ad runs</legend>{m.places.map((p) => <label key={p.name} className={p.live ? "" : "off"}><input type="checkbox" checked={copy.places.includes(p.name)} disabled={!p.live && !copy.places.includes(p.name)} onChange={() => change({ places: toggle(copy.places, p.name) })} /> {p.name}{!p.live && " (game not live)"}</label>)}</fieldset>
      </section>
      <section id="ad-copy" tabIndex={-1}><h2>{needsOffer ? "Offer" : "Headline"}</h2>
        <div className="two">
          <div>
            <label><span>{needsOffer ? "Saved offers" : "Headlines in use"}</span><select value={saved} onChange={(e) => { const c = m.choices[Number(e.target.value)]; if (c) change(c); }}>
              {saved < 0 && <option value={-1}>Your own</option>}{m.choices.map((c, i) => <option key={c.headline} value={i}>{c.headline}</option>)}</select></label>
            <label><span>Headline</span><input value={copy.headline} maxLength={200} required onChange={(e) => change({ headline: e.target.value, lines: breakLines(e.target.value, m.accents) })} /></label>
            <label><span>{format === "playable" ? "Button text on the end card" : "Button text, if you want one"}</span><input value={copy.cta} placeholder={format === "playable" ? "Play Now" : undefined} maxLength={40} onChange={(e) => change({ cta: e.target.value })} /></label>
            {needsOffer && <label><span>Promo code, if there is one</span><input value={copy.code} maxLength={30} onChange={(e) => change({ code: e.target.value })} /></label>}
            <div className="two"><label><span>Starts</span><input type="date" value={when.starts} onChange={(e) => setWhen({ ...when, starts: e.target.value })} /></label><label><span>Ends</span><input type="date" value={when.ends} onChange={(e) => setWhen({ ...when, ends: e.target.value })} /></label></div>
          </div>
          <div>
            <label><span>How the headline breaks into lines</span><textarea rows={5} value={copy.lines} onChange={(e) => change({ lines: e.target.value, headline: plainLines(e.target.value).join(" ") === plainLines(copy.lines).join(" ") ? copy.headline : plainLines(e.target.value).join(" ") })} /></label>
            <p className="muted small">Put dashes around a line to make it small, -like this-. Put stars around a line to color it, *like this*.</p>
            {needsOffer ? <label><span>Terms, printed on the ad in full</span><textarea rows={9} value={copy.terms} required maxLength={3000} onChange={(e) => change({ terms: e.target.value })} /></label>
              : <><h4>Disclaimer, always printed</h4><p>{m.disclaimer}</p></>}
          </div>
        </div>
      </section>
      {format === "ugc" && <section id="ad-clip" tabIndex={-1}><h2>Creator&apos;s clip</h2>
        <Clips data={data} market={m} value={ugc.clip} set={useClip} />
        {clip && <Moment key={clip.id} src={`/api/creators/${clip.id}`} start={ugc.start} most={clip.seconds - ugc.seconds} set={(start) => setUgc({ ...ugc, start })} />}
        {clip?.ai && <p>{clip.ai.heard ? <>It says: &quot;{clip.ai.heard}&quot;</> : "What it says could not be written down, so listen to all of it."}</p>}
        <div className="two">
          <label><span>Seconds of the clip to use</span><input type="number" min={CREATOR.min} max={Math.min(CREATOR.max, Math.floor(clip?.seconds ?? CREATOR.max))} step={0.5} value={ugc.seconds} onChange={(e) => setUgc({ ...ugc, seconds: Number(e.target.value) })} /></label>
          <label><span>Caption over the first three seconds, if you want one</span><input value={ugc.hook} maxLength={MAX_HOOK} onChange={(e) => setUgc({ ...ugc, hook: e.target.value })} /></label>
        </div>
        <p className="muted small">The game is cut in partway through, and the ad ends on the headline and the game. The clip&apos;s own sound is kept.{needsOffer || clip?.ai ? "" : " The creator can't mention offers or rewards in this market, and the app can't hear that for you."}</p>
      </section>}
      {moving && <section id="ad-recording" tabIndex={-1}><h2>Gameplay recording</h2>
        <label><span>Recording from the kit</span><select value={film.recording} onChange={(e) => { setFilm({ ...film, recording: e.target.value, start: 0 }); setBy("looking"); }}>{data.recordings.map((r) => <option key={r.id} value={r.id} disabled={r.seconds < need}>{r.name}, {time(r.seconds)}, {r.width} × {r.height}</option>)}</select></label>
        {recording && <Moment key={recording.id} src={`/api/assets/${recording.id}`} start={film.start} most={recording.seconds - need} set={(start) => { setFilm({ ...film, start }); setBy("hand"); }} chosen={by} again={() => { setBy("looking"); setTries((n) => n + 1); }} />}
        <p className="muted small">The ad uses {need.toFixed(1)} seconds from there. Check that the stretch shows only the game, without a browser window, test menus or another casino&apos;s name.</p>
        {format === "video" && <>
          <fieldset className="choices"><legend>Structure</legend>{(Object.keys(FILMS) as Structure[]).map((id) => <label key={id}><input type="radio" name="structure" checked={film.structure === id} onChange={() => setFilm({ ...film, structure: id })} /> {FILMS[id].name}, {FILMS[id].seconds} seconds <span className="muted">{FILMS[id].about}</span></label>)}</fieldset>
          <label className="agree"><input type="checkbox" checked={film.sound} onChange={(e) => setFilm({ ...film, sound: e.target.checked })} /> Keep the game&apos;s sound</label></>}
      </section>}
      {format === "playable" && <section><h2>Store links</h2>
        <div className="two">
          <label><span>App Store</span><input type="url" value={links.ios} placeholder="https://apps.apple.com/…" onChange={(e) => setLinks({ ...links, ios: e.target.value })} /></label>
          <label><span>Google Play</span><input type="url" value={links.android} placeholder="https://play.google.com/…" onChange={(e) => setLinks({ ...links, android: e.target.value })} /></label>
        </div>
        <p className="muted small">The files for ironSource, Unity, AppLovin and Snapchat need both. Meta and Moloco use the link set in the campaign.</p>
      </section>}
      <section id="ad-pictures" tabIndex={-1}><h2>Pictures from the kit</h2>
        {format === "static" && <><Pictures name="screen" title="Game screenshot, shown on a phone" pics={data.art.screen} value={art.screen} set={(screen) => setArt({ ...art, screen })} none={data.symbols ? "None, use the reel symbols" : undefined} />
        {!data.art.screen.length && <p className="muted">This kit has no gameplay screenshots, so the ad shows the reel symbols instead of a phone.</p>}</>}
        <Pictures name="background" title="Background" pics={data.art.background} value={art.background} set={(background) => setArt({ ...art, background })} />
        <Pictures name="logo" title="Game logo" pics={data.art.logo} value={art.logo} set={(logo) => setArt({ ...art, logo })} />
        {format === "static" && <Pictures name="character" title="Character" pics={data.art.character} value={art.character} set={(character) => setArt({ ...art, character })} none="None" />}
        {format === "playable" && <><Pictures name="symbol" title="Symbol that lines up on the last spin" pics={data.art.symbol} value={art.symbol || data.topSymbol} set={(symbol) => setArt({ ...art, symbol })} /><p className="muted small">Pick one that pays in the real game. The reel frame and the other symbols are picked from the kit for you.</p></>}
      </section>
      <section id="ad-sizes" tabIndex={-1}><h2>{format === "playable" ? "Build" : "Sizes and layout"}</h2>
        {format === "playable" ? <p>One page that fits any phone, upright or sideways: three spins set in advance, then the end card.</p> : <fieldset className="choices"><legend>Sizes</legend>{Object.entries(SIZES).filter(([id]) => fits.includes(id as SizeId)).map(([id, s]) => <label key={id}><input type="checkbox" checked={sizes.includes(id as SizeId)} onChange={() => setSizes(toggle(sizes, id as SizeId))} /> {s.name} <span className="muted">{s.width} × {s.height}</span></label>)}</fieldset>}
        {(format === "static" || format === "ugc" || (format === "video" && film.structure === "cut")) && <fieldset className="choices"><legend>{format === "static" ? "Layout" : "Layout of the ending"}</legend>{([["auto", "Fit the screenshot"], ["side", "Headline beside the phone"], ["panel", "Headline on the brand panel"]] as const).map(([id, name]) => <label key={id}><input type="radio" name="layout" checked={layout === id} onChange={() => setLayout(id)} /> {name}</label>)}</fieldset>}
        <div role="status">{!!needs.length && <div className="needs"><h3>Still needed before you can build</h3><ul>{needs.map((n) => <li key={n.say}>{n.say} <button type="button" className="link" onClick={() => jump(n.at)}>Go there<span className="sr">: {n.say}</span></button></li>)}</ul></div>}</div>
        <button className="button" disabled={busy || !!needs.length}>{busy ? "Building…" : format === "playable" || chosen.length === 1 ? "Build 1 ad" : chosen.length ? `Build ${chosen.length} ads` : "Build ads"}</button>
        {moving && <p className="muted small">Each video takes about half a minute to a minute to make, one after another. You can leave the page.</p>}
        {error && <p className="warn" role="alert">{error}</p>}
      </section>
    </form>
  );
}

// What still has to be filled in before an ad can be built, in the order it stands on the page.
import { AD_FORMATS, CREATOR, recordingNeeded, type AdFormat, type AdInput } from "./ad-rules";

export type Need = { /** The section of the form to jump to. */ at: "market" | "copy" | "clip" | "recording" | "pictures" | "sizes"; say: string };
type Form = Pick<AdInput, "format" | "places" | "headline" | "terms" | "sizes" | "film" | "ugc">;
type About = { /** The app is still choosing where the gameplay starts. */ looking?: boolean; offer: "required" | "never"; clips: { id: string; seconds: number; state: string }[]; recordings: { id: string; seconds: number }[]; logos: number };

export function stillNeeded(f: Form, about: About): Need[] {
  const needs: Need[] = [], need = (at: Need["at"], say: string) => needs.push({ at, say }), moving = f.format === "video" || f.format === "ugc";
  if (!f.places.length) need("market", "Tick at least one place where the ad runs.");
  if (!f.headline.trim()) need("copy", about.offer === "required" ? "Write a headline with the offer." : "Write a headline.");
  if (about.offer === "required" && !f.terms.trim()) need("copy", "Add the terms of the offer.");
  const secondsOk = f.ugc.seconds >= CREATOR.min && f.ugc.seconds <= CREATOR.max;
  if (f.format === "ugc") {
    const clip = about.clips.find((c) => c.id === f.ugc.clip && c.state === "ready");
    if (!clip) need("clip", about.clips.some((c) => c.state === "ready") ? "Pick one of the creator's clips."
      : about.clips.some((c) => c.state === "waiting") ? "Wait for the creator's clip. It is still being made, and is picked for you when it is done."
      : "Add a creator's clip. Make one with AI or upload one.");
    if (!secondsOk) need("clip", `Use ${CREATOR.min} to ${CREATOR.max} seconds of the creator's clip.`);
    else if (clip && f.ugc.start + f.ugc.seconds > clip.seconds + 0.05) need("clip", `Use less of the creator's clip, or start it earlier. It is ${clip.seconds.toFixed(1)} seconds long.`);
  }
  if (moving && (f.format !== "ugc" || secondsOk)) {
    const r = about.recordings.find((x) => x.id === f.film.recording), length = recordingNeeded(f), enough = (x: { seconds: number }) => x.seconds >= length;
    if (!r) need("recording", "Pick a gameplay recording.");
    else if (about.looking) need("recording", "Wait a moment while the best part of the gameplay is found, or pick a start yourself.");
    else if (enough(r)) { if (f.film.start + length > r.seconds) need("recording", `Start the gameplay earlier. The ad uses ${length.toFixed(1)} seconds of it.`); }
    else if (about.recordings.some(enough)) need("recording", `Pick a gameplay recording of ${length.toFixed(1)} seconds or more.`);
    else if (f.format === "ugc") need("clip", `Use fewer seconds of the creator's clip. This ad needs ${length.toFixed(1)} seconds of gameplay, and the longest recording has ${Math.max(...about.recordings.map((x) => x.seconds)).toFixed(1)}.`);
    else need("recording", `This kit has no gameplay recording of ${length.toFixed(1)} seconds or more, so pick a shorter structure.`);
  }
  if (!about.logos) need("pictures", "This kit's logo is too small to use. It has to be at least 200 pixels wide.");
  const fits: readonly string[] = AD_FORMATS[f.format as AdFormat].sizes;
  if (f.format !== "playable" && !f.sizes.some((s) => fits.includes(s))) need("sizes", "Pick at least one size.");
  return needs;
}

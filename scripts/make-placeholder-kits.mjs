// Writes invented kits to ./placeholder-kits so the app can be tried before real provider kits arrive.
// Every image says PLACEHOLDER and every kit.json carries "placeholder": true. No real provider art or names are used.
// Recordings need ffmpeg; without it they are left out.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const out = path.resolve("placeholder-kits");
rmSync(out, { recursive: true, force: true });

const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="sans-serif" font-weight="bold" text-anchor="middle">${body}</svg>`);
const scene = (w, h, hue, label) => svg(w, h, `
  <defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="hsl(${hue} 70% 22%)"/><stop offset="1" stop-color="hsl(${hue + 35} 80% 55%)"/></linearGradient></defs>
  <rect width="100%" height="100%" fill="url(#g)"/><circle cx="${w * 0.72}" cy="${h * 0.62}" r="${h * 0.3}" fill="hsl(${hue + 50} 90% 70%)"/>
  <path d="M0 ${h * 0.8} Q${w * 0.25} ${h * 0.6} ${w * 0.5} ${h * 0.78} T${w} ${h * 0.72} V${h} H0Z" fill="hsl(${hue} 60% 14%)"/>
  <text x="50%" y="${h * 0.95}" font-size="${h * 0.06}" fill="#fff">PLACEHOLDER ${label}</text>`);
const logo = (t) => svg(1200, 420, `<text x="600" y="220" font-size="150" textLength="1120" lengthAdjust="spacingAndGlyphs" fill="#fff" stroke="#000" stroke-width="14" paint-order="stroke">${t}</text><text x="600" y="350" font-size="70" fill="#ffd400" stroke="#000" stroke-width="8" paint-order="stroke">PLACEHOLDER</text>`);
const symbol = (n, hue) => svg(400, 400, `<circle cx="200" cy="200" r="180" fill="hsl(${hue} 75% 45%)" stroke="#fff" stroke-width="16"/><text x="200" y="230" font-size="120" fill="#fff">${n}</text><text x="200" y="300" font-size="34" fill="#fff">PLACEHOLDER</text>`);
const frame = svg(1600, 1000, `<rect x="30" y="30" width="1540" height="940" rx="40" fill="none" stroke="#d9a520" stroke-width="50"/>${[1, 2, 3, 4].map((i) => `<rect x="${i * 308 + 22}" y="55" width="12" height="890" fill="#d9a520"/>`).join("")}<text x="800" y="950" font-size="40" fill="#fff">PLACEHOLDER</text>`);

const kits = [
  { provider: "Sample Studio A", title: "Test Reef", hue: 190, symbols: 9, bg: true, reel: true, seconds: 12, audio: true },
  { provider: "Sample Studio A", title: "Test Canyon", hue: 10, symbols: 5, bg: true, reel: true, seconds: 12 },
  { provider: "Sample Studio B", title: "Test Orchard", hue: 330, symbols: 3, seconds: 6 },
  { provider: "Sample Studio B", title: "Test Harbor", hue: 260, symbols: 0, small: true },
];
for (const k of kits) {
  const dir = path.join(out, ...[k.provider, k.title].map((s) => s.toLowerCase().replaceAll(" ", "-")));
  const put = async (file, image) => { mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); await sharp(image).toFile(path.join(dir, file)); };
  await put("logo/logo.png", logo(k.title.toUpperCase()));
  await put("key-art/hero.jpg", k.small ? scene(1000, 560, k.hue, "HERO") : scene(2000, 1300, k.hue, "HERO"));
  if (k.bg) await put("key-art/background.jpg", scene(1920, 1920, k.hue + 20, "BACKGROUND"));
  for (let i = 1; i <= k.symbols; i++) await put(`symbols/symbol-${i}.png`, symbol(i, k.hue + i * 35));
  if (k.reel) await put("reel/frame.png", frame);
  writeFileSync(path.join(dir, "kit.json"), JSON.stringify({ title: k.title, provider: k.provider, usageRights: "Placeholder files for testing only. Not for use in ads.", placeholder: true }, null, 2));
  const ff = (args, file) => { mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); execFileSync("ffmpeg", ["-v", "error", "-y", ...args, path.join(dir, file)]); };
  try {
    if (k.seconds) ff(["-loop", "1", "-i", path.join(dir, "key-art/hero.jpg"), "-t", String(k.seconds), "-r", "15", "-vf", "scale=960:624", "-pix_fmt", "yuv420p"], "recordings/gameplay.mp4");
    if (k.audio) ff(["-f", "lavfi", "-i", "sine=frequency=660:duration=2"], "audio/win.mp3");
  } catch { console.warn(`No recording or audio for ${k.title}: ffmpeg is not available.`); }
}
console.log(`Wrote ${kits.length} placeholder kits to ${out}`);

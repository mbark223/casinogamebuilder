// Builds a playable: one web page with everything inside it. The viewer taps to spin three times, then sees the end card.
// The reels, symbols and logos are files from the kit. The spins are set in advance, and never show an amount or say that anyone won money.
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import yazl from "yazl";
import type { AdInput } from "./ad-rules";
import { termsFor } from "./ad-rules";
import type { Brand, Market } from "./brand";
import { color, fontFiles, panelColors } from "./compose";
import { UserError } from "./library";

export const SIMULATED = "Gameplay simulated and may not reflect actual in-game experience or outcomes.";
export const DEFAULT_CTA = "Play Now";
/** What each ad network accepts. The size limits are in megabytes. */
export const NETWORKS = {
  mraid: { name: "ironSource, Unity, AppLovin", max: 5, links: true, zip: false },
  moloco: { name: "Moloco", max: 5, links: false, zip: false },
  meta: { name: "Meta", max: 2, links: false, zip: false },
  snapchat: { name: "Snapchat", max: 5, links: true, zip: true },
} as const;
export type Network = keyof typeof NETWORKS;

type Pt = [number, number];
/** A see-through opening in a reel frame, as fractions of the picture, with its outline. */
export type Opening = { x: number; y: number; w: number; h: number; outline: Pt[] };

/** Finds the openings that the frame closes in on every side, left to right. */
export async function openings(frame: Buffer): Promise<Opening[]> {
  const { data, info } = await sharp(frame).ensureAlpha().resize(400, 400, { fit: "inside" }).extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, seen = new Uint8Array(W * H), found: Opening[] = [];
  for (let i = 0; i < W * H; i++) {
    if (seen[i] || data[i] > 40) continue;
    const todo = [i], rows = new Map<number, Pt>();
    let edge = false, count = 0;
    seen[i] = 1;
    while (todo.length) {
      const p = todo.pop()!, x = p % W, y = (p / W) | 0, r = rows.get(y);
      count++;
      if (!x || !y || x === W - 1 || y === H - 1) edge = true;
      if (!r) rows.set(y, [x, x]); else { if (x < r[0]) r[0] = x; if (x > r[1]) r[1] = x; }
      for (const [q, ok] of [[p - 1, x > 0], [p + 1, x < W - 1], [p - W, y > 0], [p + W, y < H - 1]] as [number, boolean][]) if (ok && !seen[q] && data[q] <= 40) { seen[q] = 1; todo.push(q); }
    }
    if (edge || count < W * H * 0.02) continue;
    // Two pixels wider than the opening, so that nothing shows between the reel and its frame.
    const ys = [...rows.keys()].sort((a, b) => a - b), all = [...rows.values()], grow = 2;
    const x0 = Math.min(...all.map((r) => r[0])) - grow, x1 = Math.max(...all.map((r) => r[1])) + 1 + grow, y0 = ys[0] - grow, y1 = ys.at(-1)! + 1 + grow, w = x1 - x0, h = y1 - y0;
    const some = ys.filter((_, k) => k % Math.ceil(ys.length / 28) === 0 || k === ys.length - 1), pt = (x: number, y: number): Pt => [(x - x0) / w, (y - y0) / h];
    const lift = (k: number) => (k === 0 ? -grow : k === some.length - 1 ? 1 + grow : 0.5);
    found.push({ x: x0 / W, y: y0 / H, w: w / W, h: h / H, outline: [...some.map((y, k) => pt(rows.get(y)![0] - grow, y + lift(k))), ...some.map((y, k) => pt(rows.get(y)![1] + 1 + grow, y + lift(k))).reverse()] });
  }
  return found.sort((a, b) => a.x - b.x);
}

/** The frame with the largest openings that make sense as reels: one per reel, or a single one around all of them. */
export async function pickFrame(frames: Buffer[]): Promise<{ file: Buffer; openings: Opening[]; columns: number; rows: number }> {
  let best: { file: Buffer; openings: Opening[]; size: number } | null = null;
  for (const whole of frames) {
    // Empty space around the frame would only make the reels smaller.
    const file = await sharp(whole).trim({ background: "#00000000", threshold: 8 }).png().toBuffer().catch(() => whole), { width, height } = await sharp(file).metadata(), o = await openings(file);
    if (width! * height! < 90_000 || !o.length || o.length > 6 || o.length === 2 || (o.length === 1 && o[0].w * o[0].h < 0.3)) continue;
    const size = width! * height!;
    if (!best || size > best.size) best = { file, openings: o, size };
  }
  if (!best) throw new UserError("None of the reel frames in this kit has clear openings for the reels, so a playable can't be made from it.");
  const { width, height } = await sharp(best.file).metadata(), first = best.openings[0], ratio = (first.w * width!) / (first.h * height!);
  const single = best.openings.length === 1;
  return { ...best, columns: single ? (ratio > 1.45 ? 5 : ratio > 1.15 ? 4 : 3) : best.openings.length, rows: single ? 3 : ratio > 0.55 ? 1 : 3 };
}

const VARIANT = /(gleam|recall|blur|dark|dim|glow|shadow|frame|anim|half|lowres|small)/i;
/** One plain picture of each symbol. Glows, blurs and other working files are left out while enough remain. */
export function plainSymbols<T extends { path: string }>(all: T[]): T[] {
  const plain = all.filter((s) => !VARIANT.test(s.path.split("/").at(-1)!));
  return (plain.length >= 5 ? plain : all).slice(0, 9);
}

/** The symbol to line up on the last spin when nobody has picked one: the game's top symbol by its name, or the highest number. */
export function topSymbol<T extends { path: string }>(all: T[]): T | undefined {
  const name = (s: T) => s.path.split("/").at(-1)!, number = (s: T) => Number(/^\d+/.exec(name(s))?.[0] ?? -1);
  return all.find((s) => /(^|[^a-z])(top|jackpot|grand|wild|jok|bonus)([^a-z]|$)/i.test(name(s))) ?? [...all].sort((a, b) => number(b) - number(a))[0];
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const uri = (mime: string, b: Buffer) => `data:${mime};base64,${b.toString("base64")}`;
const webp = async (b: Buffer, w: number, h: number, quality = 82, trim = false) => {
  let s = sharp(b).rotate();
  if (trim) s = sharp(await s.png().toBuffer()).trim({ background: "#00000000", threshold: 8 });
  return uri("image/webp", await s.resize(w, h, { fit: "inside", withoutEnlargement: true }).webp({ quality }).toBuffer());
};

export type PlayableArt = { logo: Buffer; background: Buffer; frames: Buffer[]; back: Buffer | null; /** The first one lines up on the last spin. */ symbols: Buffer[]; brandLogo: Buffer; badge: Buffer | null };
/** The page, with <!--NETWORK--> where each network's own way of opening the store goes. */
export async function makePlayable(o: { input: AdInput; brand: Brand; market: Market; art: PlayableArt; dataDir: string }): Promise<string> {
  const { input, brand, market, art } = o, frame = await pickFrame(art.frames), fonts = fontFiles(o.dataDir, brand.slug), size = await sharp(frame.file).metadata();
  const [logo, bg, reel, back, brandLogo, badge, symbols, head, text, help] = await Promise.all([
    webp(art.logo, 700, 500, 84, true), webp(art.background, 1400, 1400, 70), webp(frame.file, 1200, 1200, 84), art.back ? webp(art.back, 400, 400, 75) : null, webp(art.brandLogo, 560, 560, 88, true),
    art.badge ? webp(art.badge, 300, 150, 90, true) : null, Promise.all(art.symbols.map((s) => webp(s, 240, 240, 82))),
    ...[fonts.head, fonts.text, fonts.help].map(async (f) => uri(`font/${f.split(".").at(-1)}`, await readFile(f)))]);
  const n = symbols.length, cells = frame.columns * frame.rows;
  // Neighbours always differ in the first two spins, so they never look like a near miss.
  const spin = (from: number) => Array.from({ length: cells }, (_, i) => (from + i * (n > 4 && n % 2 ? 2 : 1)) % n);
  const last = spin(3);
  const row = frame.rows === 1 ? 0 : 1;
  for (let col = 0; col < frame.columns; col++) last[col * frame.rows + row] = 0;
  const lines = input.lines.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const small = /^-(.+)-$/.exec(l), hot = /^\*(.+)\*$/.exec(l);
    return `<span class="${small ? "sm" : hot ? "hot" : ""}">${esc((small?.[1] ?? hot?.[1] ?? l).trim())}</span>`;
  }).join(" ");
  const panel = panelColors(brand), band = color(brand, /disclaimer|band/i, "#111111"), accent = color(brand, /^orange yellow$/i, "#ffffff");
  const reels = JSON.stringify({ openings: frame.openings, columns: frame.columns, rows: frame.rows, spins: [spin(0), spin(1), last], row, ratio: size.width! / size.height! });
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<title>${esc(input.headline)}</title>
<!--NETWORK-->
<style>
@font-face{font-family:H;src:url(${head})}@font-face{font-family:T;src:url(${text})}@font-face{font-family:B;src:url(${help})}
*{box-sizing:border-box;margin:0;-webkit-tap-highlight-color:transparent}html,body{height:100%;overflow:hidden;background:#000;-webkit-user-select:none;user-select:none;touch-action:manipulation}
body{display:flex;flex-direction:column;font-family:T,sans-serif;color:#fff}
#stage{position:relative;flex:1;min-height:0;overflow:hidden;cursor:pointer;background:#111 url(${bg}) center/cover}
#stage:before{content:"";position:absolute;inset:0;background:rgba(0,0,0,.42)}
.view{position:absolute;inset:0;display:flex;align-items:center;justify-content:space-evenly;flex-direction:column;padding:calc(8px + env(safe-area-inset-top)) 12px 8px;gap:4px}
.mark{max-width:44%;max-height:13%;object-fit:contain}.logo{max-width:78%;max-height:17%;object-fit:contain;filter:drop-shadow(0 4px 12px rgba(0,0,0,.7))}
h1{font:400 20px/1.04 H,sans-serif;text-transform:uppercase;text-align:center;text-shadow:0 2px 10px rgba(0,0,0,.7)}h1 span{display:block}h1 .sm{font-size:.52em;margin:.3em 0}h1 .hot{color:${accent}}
#reels{position:relative;flex:none}#reels>img{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.reel{position:absolute;overflow:hidden;background:#15151a}.reel .in{position:absolute;left:0;right:0;bottom:0;will-change:transform}
.cell{display:flex;align-items:center;justify-content:center}.cell img{width:84%;height:84%;object-fit:contain}
.hit img{animation:hit .5s ease-in-out infinite alternate}@keyframes hit{from{transform:scale(1)}to{transform:scale(1.14);filter:drop-shadow(0 0 10px ${accent}) brightness(1.15)}}
button{font:400 20px/1 H,sans-serif;text-transform:uppercase;border:0;border-radius:99px;padding:.75em 1.7em;color:#1a1012;background:#fff;box-shadow:0 4px 18px rgba(0,0,0,.5);cursor:pointer}
#spin,#go{animation:beat 1s ease-in-out infinite alternate}#spin[disabled]{animation:none;opacity:.55}@keyframes beat{to{transform:scale(1.07)}}
#end{background:linear-gradient(135deg,${panel.from},${panel.to});opacity:0;visibility:hidden;transition:opacity .4s,visibility .4s}#end.on{opacity:1;visibility:visible}
#band{flex:none;background:${band};padding:7px 12px calc(7px + env(safe-area-inset-bottom));font-size:12px;line-height:1.18;display:flex;gap:10px;align-items:center}#band img{height:3em;flex:none}#band b{display:block;font:400 1.35em/1.1 B,sans-serif;text-transform:uppercase;margin-top:.35em}
@media(orientation:landscape){.view{display:grid;grid-template-columns:38% 1fr;grid-auto-rows:minmax(0,auto);justify-items:center;align-content:space-evenly;column-gap:16px}.view .mark{grid-column:1;grid-row:1;max-height:100%;height:16vh}.view h1{grid-column:1;grid-row:2/4}.view .logo{grid-column:2;grid-row:1;height:18vh;max-height:100%}.view #reels{grid-column:2;grid-row:2}.view button{grid-column:2;grid-row:3}#end .logo{grid-row:1/3;height:34vh}}
@media(prefers-reduced-motion:reduce){#spin,#go,.hit img{animation:none}}
</style></head><body>
<main id="stage">
<div class="view" id="play"><img class="mark" src="${brandLogo}" alt="${esc(brand.name)}"><h1>${lines}</h1><img class="logo" src="${logo}" alt=""><div id="reels"></div><button id="spin">Tap to spin</button></div>
<div class="view" id="end"><img class="mark" src="${brandLogo}" alt="${esc(brand.name)}"><h1>${lines}</h1><img class="logo" src="${logo}" alt=""><button id="go">${esc(input.cta.trim() || DEFAULT_CTA)}</button></div>
</main>
<footer id="band">${badge ? `<img id="badge" src="${badge}" alt="Regulator">` : ""}<div><span id="terms">${esc(termsFor(market, input))}</span> <span id="simulated">${SIMULATED}</span>${market.callout ? `<b id="help">${esc(market.callout)}</b>` : ""}</div></footer>
<script>
(function(){
var S=${JSON.stringify(symbols)},R=${reels},FRAME=${JSON.stringify(reel)},BACK=${JSON.stringify(back)};
var $=function(i){return document.getElementById(i)},stage=$('stage'),box=$('reels'),spin=$('spin'),end=$('end'),band=$('band'),count=0,busy=false,ins=[],now=[];
function reelBoxes(){var o=R.openings;if(o.length>1)return o;var a=[],w=o[0].w/R.columns;for(var i=0;i<R.columns;i++)a.push({x:o[0].x+i*w,y:o[0].y,w:w,h:o[0].h});return a}
reelBoxes().forEach(function(o,i){var d=document.createElement('div');d.className='reel';d.style.cssText='left:'+o.x*100+'%;top:'+o.y*100+'%;width:'+o.w*100+'%;height:'+o.h*100+'%';
if(o.outline){var p='polygon('+o.outline.map(function(q){return (q[0]*100).toFixed(1)+'% '+(q[1]*100).toFixed(1)+'%'}).join(',')+')';d.style.webkitClipPath=p;d.style.clipPath=p}
if(BACK)d.style.background='url('+BACK+') center/100% 100%';var n=document.createElement('div');n.className='in';d.appendChild(n);box.appendChild(d);ins.push(n);now.push(R.spins[1].slice(i*R.rows,(i+1)*R.rows));fill(i,now[i])});
var f=new Image();f.src=FRAME;f.alt='';box.appendChild(f);
function fill(i,list){var n=ins[i];n.style.height=list.length/R.rows*100+'%';n.innerHTML='';list.forEach(function(s){var c=document.createElement('div'),m=new Image();c.className='cell';c.style.height=100/list.length+'%';m.src=S[s];m.alt='';c.appendChild(m);n.appendChild(c)})}
function go(){if(busy||end.classList.contains('on'))return;busy=true;spin.disabled=true;var set=R.spins[count],last=0;
ins.forEach(function(n,i){var goal=set.slice(i*R.rows,(i+1)*R.rows),mid=[],k=12+i*3,t=1000+i*320;for(var j=0;j<k;j++)mid.push((j*2+i+count)%S.length);var list=goal.concat(mid,now[i]);
n.style.transition='none';fill(i,list);n.style.transform='translateY(0)';n.offsetHeight;n.style.transition='transform '+t+'ms cubic-bezier(.3,.05,.25,1.04)';n.style.transform='translateY('+(list.length-R.rows)/list.length*100+'%)';last=t;
setTimeout(function(){n.style.transition='none';n.style.transform='none';now[i]=goal;fill(i,goal)},t+40)});
count++;setTimeout(function(){busy=false;if(count<R.spins.length){spin.disabled=false;return}
ins.forEach(function(n){n.children[R.row].className='cell hit'});setTimeout(function(){end.classList.add('on');spin.style.visibility='hidden'},1900)},last+120)}
stage.addEventListener('click',go);$('go').addEventListener('click',function(e){e.stopPropagation();openStore()});
function fit(){var W=innerWidth,H=innerHeight,wide=W>H,px=Math.min(wide?14:16,Math.max(12,W/34));band.style.fontSize=px+'px';while(band.offsetHeight>H*(wide?.34:.3)&&px>7){px-=.25;band.style.fontSize=px+'px'}
var h=stage.clientHeight,w=stage.clientWidth,cw=wide?w*.38-24:w-24,rw=wide?w*.62-40:w-16,rh=h*(wide?.5:.35),k=Math.min(rw,rh*R.ratio,900);box.style.width=k+'px';box.style.height=k/R.ratio+'px';
[].forEach.call(document.querySelectorAll('h1'),function(t){var max=t.parentNode===end?(wide?.5:.34):(wide?.5:.17),z=Math.min(h,900)*.12;do{z-=1;t.style.fontSize=z+'px'}while(z>9&&(t.offsetHeight>h*max||t.scrollWidth>cw||t.offsetWidth>cw));t.style.whiteSpace='nowrap'});
[].forEach.call(document.querySelectorAll('button'),function(b){b.style.fontSize=Math.max(14,Math.min(26,h*(wide?.055:.034)))+'px'})}
addEventListener('resize',fit);if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fit);fit();setTimeout(fit,300);
})();
</script></body></html>`;
}

const js = (s: string) => JSON.stringify(s).replace(/</g, "\\u003c");
/** The page as one network wants it, or a preview whose button leads nowhere. */
export function forNetwork(html: string, network: Network | null, links: AdInput["links"]): string {
  const store = `mraid.open(/android/i.test(navigator.userAgent)?${js(links.android)}:${js(links.ios)})`;
  const code = !network ? `<script>function openStore(){var g=document.getElementById('go');g.textContent='Store opens here';}</script>`
    : network === "mraid" ? `<script src="mraid.js"></script><script>function openStore(){${store}}</script>`
    : network === "snapchat" ? `<script src="mraid.js"></script><script>function snapchatCta(){${store}}function openStore(){snapchatCta()}</script>`
    : `<script>function openStore(){FbPlayableAd.onCTAClick()}</script>`;
  return html.replace("<!--NETWORK-->", () => code);
}

const EXT: Record<string, string> = { "image/webp": "webp", "font/woff2": "woff2", "font/ttf": "ttf", "font/otf": "otf" };
/** Snapchat wants the pictures and fonts as files of their own, in a folder with a name nobody else uses. */
export async function snapchatZip(html: string, folder: string): Promise<Buffer> {
  const zip = new yazl.ZipFile(), names = new Map<string, string>();
  const page = html.replace(/data:([a-z]+\/[a-z0-9]+);base64,([A-Za-z0-9+/=]+)/g, (all, mime: string, body: string) => {
    if (!names.has(all)) { names.set(all, `${folder}/${names.size + 1}.${EXT[mime] ?? "bin"}`); zip.addBuffer(Buffer.from(body, "base64"), names.get(all)!); }
    return names.get(all)!;
  });
  zip.addBuffer(Buffer.from(page), "index.html");
  zip.end();
  const parts: Buffer[] = [];
  for await (const p of zip.outputStream) parts.push(p as Buffer);
  return Buffer.concat(parts);
}

/** What has to be true of the finished page. */
export function checkPlayable(html: string, m: Market, input: AdInput): string[] {
  const problems: string[] = [];
  if (!html.includes(`<span id="terms">${esc(termsFor(m, input))}</span>`) || !termsFor(m, input)) problems.push("The full disclaimer is not on the playable.");
  if (m.callout && !html.includes(`<b id="help">${esc(m.callout)}</b>`)) problems.push("The help line is not on the playable.");
  if (m.badge && !html.includes('id="badge"')) problems.push(`The ${m.name} regulator logo is missing.`);
  if (/(?:src|href)="?https?:|url\(https?:/i.test(html)) problems.push("The playable loads something from the internet, which ad networks refuse.");
  if (html.length > 5e6) problems.push(`The playable is ${(html.length / 1e6).toFixed(1)} MB. Ad networks accept 5 MB at most.`);
  return problems;
}

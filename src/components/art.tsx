import type { Game } from "@/lib/library";

/** The kit's own key art with its logo on top. Nothing is drawn if the kit has neither. */
export function GameArt({ game }: { game: Game }) {
  const images = game.assets.filter((a) => a.hasThumb);
  const art = images.filter((a) => a.category === "key-art").sort((a, b) => Number(a.isBackground) - Number(b.isBackground))[0];
  const logo = images.filter((a) => a.category === "logo").sort((a, b) => Number(b.transparent) - Number(a.transparent))[0];
  return (
    <div className="art">
      {art && <img src={`/api/assets/${art.id}?thumb`} alt="" className="fill" loading="lazy" />}
      {logo && <img src={`/api/assets/${logo.id}?thumb`} alt="" className="logo" loading="lazy" />}
      {!art && !logo && <span>No art in this kit yet</span>}
    </div>
  );
}

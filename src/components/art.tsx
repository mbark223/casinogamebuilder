import { pickCover } from "@/lib/cover";
import type { Game } from "@/lib/library";

/** The kit's own key art with its logo on top. Nothing is drawn if the kit has neither. */
export function GameArt({ game }: { game: Game }) {
  const { art, logo } = pickCover(game.assets);
  return (
    <div className="art">
      {art && <img src={`/api/assets/${art.id}?thumb`} alt="" className="fill" loading="lazy" />}
      {logo && <img src={`/api/assets/${logo.id}?thumb`} alt="" className="logo" loading="lazy" />}
      {!art && !logo && <span>No art in this kit yet</span>}
    </div>
  );
}

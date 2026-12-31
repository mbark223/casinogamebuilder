type Art = { category: string; hasThumb: boolean; transparent: boolean | null; isBackground: boolean; width: number | null; height: number | null };

/** What the catalog shows for a game. Hero art usually has the title in it, so the logo goes only on a background. */
export function pickCover<T extends Art>(assets: T[]): { art?: T; logo?: T } {
  const area = (a: T) => (a.width ?? 0) * (a.height ?? 0);
  const images = assets.filter((a) => a.hasThumb);
  const art = images.filter((a) => a.category === "key-art" && !a.transparent).sort((a, b) => area(b) - area(a));
  const logo = images.filter((a) => a.category === "logo").sort((a, b) => Number(b.transparent) - Number(a.transparent))[0];
  const background = art.find((a) => a.isBackground);
  if (background) return { art: background, logo };
  return art[0] ? { art: art[0] } : { logo };
}

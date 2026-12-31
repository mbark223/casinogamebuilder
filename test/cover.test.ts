import { expect, it } from "vitest";
import { pickCover } from "@/lib/cover";

const f = (category: string, name: string, x: object = {}) => ({ category, path: `${category}/${name}`, hasThumb: true, transparent: false, isBackground: false, width: 100, height: 100, ...x });
const logo = f("logo", "logo.png", { transparent: true }), bg = f("key-art", "bg.jpg", { isBackground: true }), hero = f("key-art", "hero.jpg");
const names = (c: { art?: { path: string }; logo?: { path: string } }) => [c.art?.path, c.logo?.path];

it("puts the logo on a background, not on hero art that already shows the title", () => {
  expect(names(pickCover([hero, bg, logo]))).toEqual(["key-art/bg.jpg", "logo/logo.png"]);
  expect(names(pickCover([hero, logo]))).toEqual(["key-art/hero.jpg", undefined]);
});
it("uses the largest background and skips files without a preview", () => {
  const big = f("key-art", "z.jpg", { isBackground: true, width: 900 }), psd = f("key-art", "a.psd", { isBackground: true, hasThumb: false, width: 9000 });
  expect(names(pickCover([bg, psd, big, logo]))[0]).toBe("key-art/z.jpg");
});
it("falls back to the logo alone", () => expect(names(pickCover([logo]))).toEqual([undefined, "logo/logo.png"]));

import { describe, expect, it } from "vitest";
import { planKits, cleanAssetPath, slugify } from "@/lib/plan";

const paths = (...p: string[]) => p;

describe("planKits", () => {
  it("finds every kit in a folder of provider folders", () => {
    const { kits } = planKits(paths(
      "kits/Aristocrat/buffalo/kit.json", "kits/Aristocrat/buffalo/logo/logo.png",
      "kits/Playtech/age-of-gods/symbols/zeus.png",
    ));
    expect(kits.map((k) => [k.provider, k.title])).toEqual([["Aristocrat", "Buffalo"], ["Playtech", "Age Of Gods"]]);
    expect(kits[0].kitJson).toBe("kits/Aristocrat/buffalo/kit.json");
    expect(kits[0].files).toEqual([{ source: "kits/Aristocrat/buffalo/logo/logo.png", path: "logo/logo.png", category: "logo" }]);
  });
  it("leaves the provider blank when a single game folder is picked", () => {
    const { kits } = planKits(paths("buffalo/logo/logo.png"));
    expect(kits).toHaveLength(1);
    expect(kits[0]).toMatchObject({ provider: "", title: "Buffalo" });
  });
  it("accepts common spellings of the folder names and keeps subfolders", () => {
    const { kits } = planKits(paths("p/g/Key Art/hero.png", "p/g/Logos/en/a.png", "p/g/SYMBOL/w.png"));
    expect(kits[0].files.map((f) => f.path)).toEqual(["key-art/hero.png", "logo/en/a.png", "symbols/w.png"]);
  });
  it("treats a nested known folder as part of the kit above it", () => {
    const { kits } = planKits(paths("p/g/recordings/audio/x.mp3", "p/g/recordings/a.mp4"));
    expect(kits).toHaveLength(1);
    expect(kits[0].files.map((f) => f.category)).toEqual(["recordings", "recordings"]);
  });
  it("reports files outside the kit folders and ignores system files", () => {
    const { kits, skipped } = planKits(paths(
      "p/g/logo/a.png", "p/g/docs/rules.pdf", "p/readme.txt", "p/g/.DS_Store", "p/g/logo/Thumbs.db", "__MACOSX/p/g/logo/._a.png"));
    expect(kits[0].files).toHaveLength(1);
    expect(skipped).toEqual(["p/g/docs/rules.pdf", "p/readme.txt"]);
  });
});

describe("cleanAssetPath", () => {
  it("returns the category for a valid path", () => {
    expect(cleanAssetPath("key-art/bg/a.png")).toEqual({ path: "key-art/bg/a.png", category: "key-art" });
  });
  it.each(["../x.png", "logo/../../x.png", "/logo/a.png", "logo//a.png", "logo\\a.png", "logo", "docs/a.pdf", "logo/a\u0000.png", "logo/./a.png"])(
    "refuses %j", (p) => expect(cleanAssetPath(p)).toBeNull());
});

it("slugify folds case, accents and punctuation", () => {
  expect(slugify("  88 Fortunes™: Más Oro! ")).toBe("88-fortunes-mas-oro");
  expect(slugify("Play'n GO")).toBe("playn-go");
});

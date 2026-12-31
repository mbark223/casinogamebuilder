import { describe, expect, it } from "vitest";
import { route, type GameMap } from "@/lib/game-map";

const map: GameMap = {
  games: [{ provider: "Aristocrat", title: "Fox", from: ["Week 4.zip/Fox", "Loose/fox.mp4"] }, { provider: "IGT", title: "Coin", from: ["Coin"] }],
  leaveOut: [{ name: "Own brand", why: "Exclusive", from: ["Coin/Own"] }],
};
describe("deciding which game a shared file belongs to", () => {
  it("matches a file inside a zip", () => expect(route(map, "Week 4.zip/Fox/Logo/a.png")).toMatchObject({ game: { title: "Fox" }, rest: "Logo/a.png" }));
  it("matches a single file", () => expect(route(map, "Loose/fox.mp4")).toMatchObject({ game: { title: "Fox" }, rest: "fox.mp4" }));
  it("the longest match wins, so an exclusive inside a game folder stays out", () => expect(route(map, "Coin/Own/logo.png")).toMatchObject({ leaveOut: { name: "Own brand" } }));
  it("does not match part of a folder name", () => expect(route(map, "Coin 2/logo.png")).toBeNull());
  it("knows when a zip may hold several games", () => expect(route(map, "Week 4.zip")).toBeNull());
});

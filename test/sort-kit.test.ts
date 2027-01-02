import { describe, expect, it } from "vitest";
import { sortFile } from "@/lib/sort-kit";

// Folder and file naming patterns seen in real provider kits, with the game names changed.
const cases: [string, string | null][] = [
  // logos
  ["Artwork/Logo/logo_landscape.png", "logo"], ["Game_Logo/Game Logo.psb", "logo"], ["Logo (PNG.PSD)/LOGO.png", "logo"],
  ["All Assets.zip/All Assets/logos/lucky_fox_logo_2025_04_01.png", "logo"], ["LuckyFox_Logo-StackedSmall500x300.png", "logo"],
  ["LuckyFox_Stackedlogonobg.png", "logo"], ["Logos and Banners/transparentLogoOverlay_746x150.png", "logo"],
  ["Assets/Frame_Logo_BKG.png", "key-art"],
  ["Tiki_Fire_Logo.png", "logo"],
  ["fox-promopack/logo and thumbnails/01_logo_fox.png", "logo"], ["fox_promopack/logo and thumbnails/logo_and_thumbnails-01_logo_fox.png", "logo"],
  ["fox-promopack/logo and thumbnails/02_logo_cn_fox.png", "other"], ["All Assets/Logos and Thumbnails copy/Fox_Logo_JP.png", "other"], ["All Assets/Logos and Thumbnails copy/Fox_Logo_kr.png", "other"], ["All Assets/Logos and Thumbnails copy/fox_logo.png", "logo"], ["fox-promopack/logo and thumbnails/05_icon_fox.png", "other"],
  ["fox_promopack/logo and thumbnails/logo_and_thumbnails-02_thumbnail_fox.jpg", "other"],
  ["Logos and Banners/BCLC/transparentLogoOverlay_746x150.png", "logo"], ["Logos and Banners/PNGs/3xFox_2155x740-transparent.png", "logo"],
  ["Logos and Banners/PNGs/3xFox_2155x740.png", "other"],
  // symbols
  ["Artwork/General/sym01.png", "symbols"], ["Artwork/General/sym03_minor_ml.jpg", "other"], ["Symbols/K.png", "symbols"],
  ["Symbol_Character/SYMBOL_LuckyFox_Bonus.jpg", "symbols"], ["Symbol_Character/CHARACTER_LuckyFox_Dragon.png", "key-art"],
  ["Symbol_Character/SYMBOL_LuckyFox_UserInterface/SYMBOL_btn_close.png", "other"],
  ["Symbols.zip/Symbols/Wild.png", "symbols"], ["88F_Icons_Symbols/88f_coins.png", "symbols"], ["world_fox_symbol_2026_04_06.jpg", "symbols"],
  ["Artwork/General/sym_shirt_red.png", "symbols"], ["promopack/game art/09_symbol_bottle.png", "symbols"],
  // art
  ["lucky_fox_gameart_2026_04_01.png", "key-art"], ["BKG/Assets/BKG_RightFire/Logo_Dot.png", "other"], ["BKG/Assets/InnerFLAME/Flame_1.png", "other"],
  ["Background.zip/Background/BG.png", "key-art"], ["Characters/Woman.png", "key-art"], ["game_art/fox_gameart_1.png", "key-art"],
  ["Main Game Image/MAINGAMEIMAGE_LuckyFox.jpg", "key-art"], ["Display Images/LuckyFox_Display_portrait.png", "key-art"],
  ["LuckyFox_Bg-1.png", "key-art"], ["Artwork/Background/tile_bg.jpg", "other"], ["Backgrounds/Base Game/art (L).png", "key-art"],
  // reels
  ["ReelAssets/Reels/Frame_Base.png", "reel"], ["Artwork/General/reel_frame.png", "reel"],
  ["promopack/game art/06_extra_reels_fox.png", "reel"],
  // audio and video
  ["sounds/theme.wav", "audio"], ["Screen Recording 2026-12-17 at 12.20.56 PM.mov", "recordings"], ["Video_En/VIDEO_LuckyFox_FreeSpins.mp4", "recordings"],
  ["Lucky Fox - Full Gameplay - Mobile.mp4", "recordings"], ["Marketing Videos/LuckyFox_Demo_Portrait.mp4", "recordings"],
  // A provider's promo folder can hold real play: the file name says so.
  ["Promo Video/LuckyFox_GameplayTrailer_1920x1080.mp4", "recordings"], ["Promo Video/Landscape/LuckyFox_PromoVideo_1920x1080_GameFocus_WithAudio.mp4", "recordings"],
  ["Promo Video/Original/LuckyFox_PromoVideo_1920x1080_Gamepay.mp4", "recordings"], ["Marketing Videos/LuckyFox_MGMdemo.mp4", "recordings"],
  ["Promo Video/LuckyFox_PromoVideo_1200x300_Gameplay.mp4", "other"], ["Promo Video/LuckyFox_PromoVideo_1920x1080.mp4", "other"],
  ["Videos/LuckyFox_Caesars_Gameplay_Trailer.mp4", "other"],
  ["Video/lucky-fox-teaser-video.mp4", "other"],
  ["Marketing Videos/Fox_1x1_Marketingvid.mp4", "other"], ["Firelink Gametrailer.m4v", "other"], ["fox_thumbnail.mp4", "other"],
  ["EPIC Marketing Pack/Videos/Lucky Fox US_BetMGM_1200X300.mp4", "other"], ["Game Tile/Penn/Fox_1248x1218_Animated_Tile.mp4", "other"],
  // everything else is kept, but does not count
  ["Tiles/375 x 375.jpg", "other"], ["Screenshots/Desktop/Base Game/Base Game_1.png", "other"], ["Screen_En/SCREEN_LuckyFox_BaseGame.jpg", "other"],
  ["Animations.zip/Animations/ANIMATION_Symbols/glow_01.png", "other"], ["banners/without_logo/square/fox_1080x1080.png", "other"],
  ["Game Launch Icon/ICON_LuckyFox_300x300.jpg", "other"], ["Gamesheet/LuckyFox_GameSheet.pdf", "other"],
  // not marketing material
  ["__MACOSX/Logo/._logo.png", null], ["Logo/.DS_Store", null], ["Certificates/Malta/report.pdf", null], ["Help Files/HELP_Casino_Danish.docx", null],
  ["Italian Project Files/AnnexB.docx", null], ["Italy Game Projects/x.docx", null],
];

describe("sorting a provider's own folders into a kit", () => {
  it.each(cases)("%s -> %s", (path, category) => expect(sortFile(path)?.split("/")[0] ?? null).toBe(category));
  it("keeps the provider's folders, without zip endings", () => {
    expect(sortFile("Logo.zip/Logo/Fox.png")).toBe("logo/Logo/Fox.png");
    expect(sortFile("fox.psd")).toBe("other/fox.psd");
  });
  it("makes unusual names safe to store", () => expect(sortFile("Tiles//a\\b\u0007.jpg")).toBe("other/Tiles/a_b_.jpg"));
});

import type { NextConfig } from "next";
const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "sharp", "mediabunny", "@napi-rs/canvas", "@ffmpeg-installer/ffmpeg"],
};
export default config;

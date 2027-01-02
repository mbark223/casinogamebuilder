import path from "node:path";
import installed from "@ffmpeg-installer/ffmpeg";

/** Where the bundled ffmpeg is. */
export const ffmpeg = () => process.env.FFMPEG_PATH || path.resolve(/* turbopackIgnore: true */ installed.path);

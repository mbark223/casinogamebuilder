import type { Metadata } from "next";
import { getLibrary } from "@/lib/server";
import { Uploader } from "./uploader";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Upload kits" };

export default async function UploadPage() {
  const games = await (await getLibrary()).listGames();
  return <Uploader existing={games.map((g) => g.slug)} />;
}

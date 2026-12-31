import type { Metadata } from "next";
import { SignIn } from "./form";

export const metadata: Metadata = { title: "Sign in" };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  // Only paths on this site.
  const to = typeof next === "string" && /^\/(?![/\\])/.test(next) ? next : "/";
  return <SignIn to={to} />;
}

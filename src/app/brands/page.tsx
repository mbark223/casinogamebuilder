import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { listBrands } from "@/lib/brand";
import { dataDir } from "@/lib/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Brands" };

export default async function Brands() {
  const brands = await listBrands(dataDir());
  if (brands.length === 1) redirect(`/brands/${brands[0].slug}`);
  if (!brands.length) return (
    <section className="empty">
      <h1>No brand yet</h1>
      <p>A brand holds the logos, colors, disclaimers and offer rules that ads must follow. Load one with <code>npm run import:brand</code>, as the README explains.</p>
    </section>
  );
  return <><h1>Brands</h1><ul className="plain">{brands.map((b) => <li key={b.slug}><Link href={`/brands/${b.slug}`}>{b.name}</Link></li>)}</ul></>;
}

import type { Metadata } from "next";
import Link from "next/link";
import "@fontsource-variable/hanken-grotesk";
import "./globals.css";

export const metadata: Metadata = { title: { default: "Casino kit library", template: "%s · Casino kit library" } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <Link href="/" className="brand">Casino kit library</Link>
          <nav><Link href="/build">Build ads</Link><Link href="/ads">Ads</Link><Link href="/brands">Brand</Link><Link href="/upload" className="button">Upload kits</Link></nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}

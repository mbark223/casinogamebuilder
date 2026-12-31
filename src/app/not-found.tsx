import Link from "next/link";
export default function NotFound() {
  return <section className="empty"><h1>Not in the library</h1><p>This game may have been deleted or renamed.</p><Link href="/" className="button">All games</Link></section>;
}

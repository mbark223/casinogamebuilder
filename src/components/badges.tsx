import { FORMAT_NAMES, list, type Readiness } from "@/lib/readiness";

export function Badges({ readiness }: { readiness: Readiness[] }) {
  return (
    <ul className="badges" aria-label="Ad formats">
      {readiness.map((r) => (
        <li key={r.format} className={r.ready ? "ready" : "not"} title={r.ready ? "Ready" : `Needs ${list(r.missing)}`}>
          {FORMAT_NAMES[r.format]}<span className="sr">{r.ready ? " ready" : " not ready"}</span>
        </li>
      ))}
    </ul>
  );
}

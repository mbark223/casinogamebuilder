"use client";
import { useState } from "react";

export function Copy({ text, what }: { text: string; what: string }) {
  const [state, setState] = useState("Copy");
  const copy = () => navigator.clipboard.writeText(text).then(() => setState("Copied"), () => setState("Select the text to copy it")).finally(() => setTimeout(() => setState("Copy"), 2000));
  return <button type="button" className="copy" onClick={copy} aria-label={state === "Copy" ? `Copy ${what}` : undefined}><span role="status">{state}</span></button>;
}

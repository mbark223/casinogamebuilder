"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

function useCall() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const call = async (url: string, init: RequestInit, then?: () => void) => {
    setBusy(true); setError("");
    try {
      const res = await fetch(url, init);
      if (!res.ok) throw new Error((await res.json()).error);
      then?.();
      router.refresh();
    } catch (e) {
      setError((e as Error).message || "That did not work. Try again.");
    } finally { setBusy(false); }
  };
  return { busy, error, call, router };
}

export function AssetActions({ id, name, background }: { id: string; name: string; background: boolean | null }) {
  const { busy, error, call } = useCall();
  return (
    <div className="actions">
      {background !== null && (
        <label><input type="checkbox" checked={background} disabled={busy}
          onChange={(e) => call(`/api/assets/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isBackground: e.target.checked }) })} /> Background</label>
      )}
      <button disabled={busy} aria-label={`Delete ${name}`} onClick={() => confirm(`Delete ${name} from this kit?`) && call(`/api/assets/${id}`, { method: "DELETE" })}>Delete</button>
      {error && <p className="warn" role="alert">{error}</p>}
    </div>
  );
}

export function DeleteGame({ id, title }: { id: string; title: string }) {
  const { busy, error, call, router } = useCall();
  return (
    <>
      <button className="button quiet" disabled={busy} onClick={() => confirm(`Delete ${title} and every file in its kit? This cannot be undone.`) && call(`/api/games/${id}`, { method: "DELETE" }, () => router.push("/"))}>Delete game</button>
      {error && <p className="warn" role="alert">{error}</p>}
    </>
  );
}

"use client";
import { useState } from "react";

export function SignIn({ to }: { to: string }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setError("");
    const password = new FormData(e.currentTarget).get("password");
    const r = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) }).catch(() => null);
    if (r?.ok) return window.location.assign(to);
    setError(r?.status === 401 ? "That password is not right." : "The library could not be reached. Try again.");
    setBusy(false);
  }
  return (
    <form className="sign-in" onSubmit={submit}>
      <h1>Sign in</h1>
      <label><span>Team password</span><input name="password" type="password" autoComplete="current-password" required autoFocus aria-invalid={!!error} aria-describedby="sign-in-error" /></label>
      <p id="sign-in-error" role="alert">{error}</p>
      <button className="button" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}

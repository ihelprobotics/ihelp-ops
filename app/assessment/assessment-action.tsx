"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";

export async function postAssessment<T = { ok: true }>(request: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/assessment", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new Error("Could not reach the assessment workspace. Check your connection and try again.");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error ?? "The assessment request failed. Refresh and try again.");
  return body as T;
}

export function AssessmentAction({ action, values, label, success, children, secondary = false, danger = false, onSaved }: {
  action: string;
  values?: Record<string, unknown>;
  label: string;
  success: string;
  children?: ReactNode;
  secondary?: boolean;
  danger?: boolean;
  onSaved?: (payload: Record<string, unknown>) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean }>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const payload: Record<string, unknown> = Object.fromEntries(fields);
    for (const checkbox of ["githubChecked", "outcomeShared"]) {
      if (fields.has(checkbox)) payload[checkbox] = fields.get(checkbox) === "on";
    }
    setBusy(true);
    setMessage(undefined);
    try {
      await postAssessment({ ...payload, ...values, action });
      form.reset();
      setMessage({ text: success, error: false });
      onSaved?.(payload);
      router.refresh();
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "Refresh and try again.", error: true });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} aria-busy={busy}>
      {children}
      <button type="submit" disabled={busy} className={danger ? "danger-button" : secondary ? undefined : "primary"}>
        {busy ? "Saving…" : label}
      </button>
      {message && <div className={message.error ? "error" : "ok"} role={message.error ? "alert" : "status"}>{message.text}</div>}
      {action === "claim" && message?.error && (
        <button type="button" onClick={() => router.refresh()}>Refresh available tasks</button>
      )}
    </form>
  );
}

export function CopyInvitationLink() {
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  async function copy() {
    const url = new URL("/login", window.location.origin).href;
    setLink(url);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="copy-link">
      <button type="button" onClick={copy}>Copy sign-in link</button>
      {link && <input readOnly value={link} aria-label="Candidate sign-in link" onFocus={(e) => e.target.select()} />}
      {copied && <span role="status">Sign-in link copied.</span>}
    </div>
  );
}

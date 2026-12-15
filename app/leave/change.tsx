"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export default function LeaveChange({ id, decide = false }: { id: string; decide?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    setBusy(true);
    try {
      const response = await fetch("/api/leave/change", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...Object.fromEntries(fields) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not save the change.");
      setFeedback({ text: data.message, error: false });
      router.refresh();
    } catch (error) {
      setFeedback({ text: (error as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  }
  return <form onSubmit={submit} aria-busy={busy}>
    {decide ? <>
      <button name="action" value="approved" disabled={busy}>Approve new dates</button>{" "}
      <button name="action" value="rejected" disabled={busy}>Reject change</button>
    </> : <>
      <label>New start <input type="date" name="starts" required /></label>{" "}
      <label>New end <input type="date" name="ends" required /></label>{" "}
      <button name="action" value="request" disabled={busy}>Request date change</button>
    </>}
    {feedback && <p role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
  </form>;
}

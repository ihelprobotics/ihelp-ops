"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ROLES } from "@/app/lib/roles";

export default function AddPerson() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean }>();
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    setPending(true);
    setMessage(undefined);
    try {
      const response = await fetch("/api/admin/people", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not approve this account.");
      form.reset();
      setMessage({ text: "Account approved. They can now sign in with Google.", error: false });
      router.refresh();
    } catch (error) {
      setMessage({ text: (error as Error).message, error: true });
    } finally {
      setPending(false);
    }
  }

  return <details className="card">
    <summary>Add dashboard member</summary>
    <form onSubmit={save} aria-busy={pending}>
      <label>Google email <input type="email" name="email" maxLength={254} required /></label>
      <label>Role <select name="role">{ROLES.map((role) => <option key={role}>{role}</option>)}</select></label>
      <label>GitHub username (optional) <input name="githubLogin" maxLength={39} /></label>
      <p className="muted small">Leads manage assessments. CTOs and founders can also administer accounts.</p>
      <button disabled={pending} type="submit">{pending ? "Approving…" : "Approve account"}</button>
      {message && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
    </form>
  </details>;
}

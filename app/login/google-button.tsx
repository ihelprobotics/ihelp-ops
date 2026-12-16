"use client";

import { useFormStatus } from "react-dom";

export default function GoogleButton({ label, secondary }: { label: string; secondary: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={secondary ? "flat" : "go"} disabled={pending} aria-busy={pending}>
      {pending ? "Opening Google…" : label}
    </button>
  );
}

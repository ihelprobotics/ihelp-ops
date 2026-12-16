"use client";

import { Component, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";

class AssessmentBoundary extends Component<{ children: ReactNode; retry: () => void; pending: boolean }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    return this.state.failed ? <div role="alert" className="notice">
      <p>This section could not be loaded. You can retry it or open another assessment section.</p>
      <button type="button" onClick={this.props.retry} disabled={this.props.pending}>
        {this.props.pending ? "Retrying…" : "Retry section"}
      </button>
    </div> : this.props.children;
  }
}

export default function SectionError({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [pending, startTransition] = useTransition();
  const retry = () => startTransition(() => {
    router.refresh();
    setAttempt((previous) => previous + 1);
  });
  return <AssessmentBoundary key={attempt} retry={retry} pending={pending}>{children}</AssessmentBoundary>;
}

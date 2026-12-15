"use client";

import { Component, type ReactNode } from "react";

export default class SectionError extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    return this.state.failed ? <div role="alert" className="notice">
      <p>This section could not be loaded. You can retry it or open another assessment section.</p>
      <button type="button" onClick={() => window.location.reload()}>Retry section</button>
    </div> : this.props.children;
  }
}

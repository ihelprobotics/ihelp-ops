"use client";

export default function PageError({ reset }: { reset: () => void }) {
  return <main className="wrap">
    <h1>This page could not be loaded</h1>
    <p role="alert">Retry this section. If it still fails, return to the Board.</p>
    <button type="button" onClick={reset}>Try again</button>{" "}
    <a href="/">Back to Board</a>
  </main>;
}

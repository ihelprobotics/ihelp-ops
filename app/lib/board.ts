export type BoardTask = {
  repo: string;
  number: number;
  title: string;
  url: string;
  href: string;
  assignee: string | null;
  labels: string[];
  progress: number;
  stage: string;
  commits: number;
  updated_at: string;
};

// The columns follow the existing artifact-based progress ladder.
export const COLUMNS = [
  { key: "todo", title: "Not started", hint: "Open, no branch yet", from: 0, to: 20 },
  { key: "doing", title: "In progress", hint: "A branch or commits exist", from: 20, to: 60 },
  { key: "review", title: "In review", hint: "A pull request is open", from: 60, to: 90 },
  { key: "done", title: "Approved", hint: "A human approved, or it merged", from: 90, to: 101 },
] as const;

export function ago(iso: string) {
  const hours = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 3_600_000));
  if (hours < 1) return "Just now";
  if (hours < 24) return `${hours}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

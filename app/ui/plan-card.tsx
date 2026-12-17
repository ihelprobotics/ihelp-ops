// A build plan (MITRA, SENTINEL, SpatialCast Pro), as one card at the top of the Ops board.
//
// A plan is not work — most of its rows have not been started — so its tasks
// are not spread through the four columns, where a plan row would sit in Not
// started looking exactly like an issue nobody has picked up. It is one card
// that says how much of the plan has become real work, and opens the full board.
//
// Counts only what the store can prove: how many rows are linked to an issue.
// A linked row's stored status is stale by design (its column comes from
// GitHub), so it is not counted by status here.

import { readBoard, ISSUE_RE } from "@/app/lib/plan-store";
import type { PlanBoard } from "@/app/lib/plan-boards";

export default async function PlanCard({ board }: { board: PlanBoard }) {
  let tasks: Record<string, string>[] = [];
  let error = "";
  try {
    tasks = (await readBoard(board.key)).tasks;
  } catch (e: any) {
    error = e?.message ?? String(e);
  }

  const linked = tasks.filter((t) => ISSUE_RE.test(t.issue || "")).length;
  const pending = tasks.filter((t) => t.issue?.startsWith("pending:")).length;
  const planned = tasks.filter((t) => !t.issue);
  const blocked = planned.filter((t) => t.status === "Blocked").length;
  const epics = new Set(tasks.map((t) => t.epic).filter(Boolean)).size;
  const pct = tasks.length ? Math.round((linked / tasks.length) * 100) : 0;

  return (
    // A plain <a>: the board is a static page, not a route the client router has.
    <a className="plan-card" href={`/${board.key}`}>
      <div className="plan-head">
        <b>{board.title}</b>
        <span className="plan-open">Open the full board →</span>
      </div>
      {error ? (
        <p className="plan-err">{`The ${board.name} plan could not be read, so its numbers are missing — not zero. ${error}`}</p>
      ) : tasks.length === 0 ? (
        <p className="muted small">
          {`The ${board.name} plan has no tasks in its store yet. Open the board to check the shared plan.`}
        </p>
      ) : (
        <>
          <p className="plan-sub">
            {`${tasks.length} tasks across ${epics} ${epics === 1 ? "area" : "areas"} · `}
            <b>{`${linked} ${linked === 1 ? "is a GitHub issue" : "are GitHub issues"}`}</b>
            {` · ${planned.length} still planned`}
            {pending ? ` · ${pending} pending GitHub issue` : ""}
            {blocked ? ` · ${blocked} blocked` : ""}
          </p>
          <div className="bar" title={`${pct}% of the plan is GitHub issues`}>
            <i style={{ width: `${pct}%` }} />
          </div>
          <p className="muted small">
            Assigning a planned task opens its issue with that person on it. From then on it is on this
            board, and its column there follows GitHub.
          </p>
        </>
      )}
    </a>
  );
}

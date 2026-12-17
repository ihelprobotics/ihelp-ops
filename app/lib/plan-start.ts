// Turning one build-board plan row into a GitHub issue, and linking the row to it.
//
// Shared by POST /api/boards/<board>/start (one task, optionally assigned as it
// opens) and POST /api/boards/<board>/start-many (a lead making every planned
// task an issue). Both must open at most one issue per task, so both go
// through the claim in app/lib/plan-store.ts — a double press, a colleague pressing at the same
// moment, or a bulk run overlapping a single start all end in one issue.

import { taskHref } from "@/app/lib/repos";
import { openTask, assign, ghList, GitHubResponseError } from "@/app/lib/github";
import { noteNewTask } from "@/app/lib/work";
import { readTask, claimTask, settleClaim, ISSUE_RE } from "@/app/lib/plan-store";
import type { PlanBoard } from "@/app/lib/plan-boards";

export type Started = {
  id: string;
  issue: string;
  url: string;
  href: string;
  /** Who GitHub has on it now, when an assignee was asked for. */
  assignee?: string | null;
  /** The issue exists and is linked, but GitHub refused the assignee. */
  assignError?: string;
};

export type NotStarted = {
  id: string;
  error: string;
  status: number;
  /** Set when the task was already started: where it went. */
  issue?: string;
  href?: string;
};
export type Cleared = { id: string; cleared: true };

/** The plan's text, laid out as an issue someone can pick up without the board. */
function issueBody(board: PlanBoard, t: Record<string, string>): string {
  const real = (v?: string) => (v && v.trim() && v.trim() !== "—" ? v.trim() : "");
  const section = (h: string, v?: string) => (real(v) ? `### ${h}\n${real(v)}\n\n` : "");
  const facts = [
    ["Epic", t.epic],
    ["Size", t.size],
    ["Skills", t.skills],
    ["Depends on", t.deps],
    ["Decision gate", t.gate],
  ]
    .filter(([, v]) => real(v))
    .map(([k, v]) => `- **${k}:** ${real(v)}`)
    .join("\n");
  return (
    section("What to do", t.what) +
    section("Deliverables", t.deliv) +
    section("Done when", t.done) +
    (facts ? `### From the plan\n${facts}\n\n` : "") +
    section("Notes", t.notes) +
    `_Started from the ${board.name} build board, task ${t.id}. Its column there now follows this issue._`
  );
}

/**
 * Open the issue for `board` task `id` in `repo` and link the row to it.
 *
 * The caller has already checked who may do this, that `repo` is one the
 * platform reports on, and — when `to` is set — that the actor may assign to
 * `to`. An assignment GitHub refuses does not undo the issue: the issue is real
 * work by then, and is reported as started with `assignError` saying why it has
 * nobody on it.
 */
export async function startPlanTask(opts: {
  board: PlanBoard;
  id: string;
  repo: string;
  login: string;
  name: string | null;
  to?: string | null;
  releasePending?: boolean;
  bulk?: boolean;
}): Promise<Started | NotStarted | Cleared> {
  const { board, id, repo, login, name, to = null, releasePending = false, bulk = false } = opts;
  const gone = { id, status: 404, error: `${id} is no longer on the ${board.name} board. Somebody deleted it.` };

  const task = await readTask(board.key, id);
  if (!task) return gone;
  if (bulk && !task.issue && ["Deferred (v1.1)", "Existing", "Done"].includes(task.status)) {
    return { id, status: 409, error: `${id} is ${task.status} and is excluded from bulk issue creation.` };
  }
  if (releasePending && !task.issue?.startsWith("pending:")) return { id, status: 409, error: `${id} no longer has a pending start. Refresh the project.` };
  if (!task.title?.trim()) return { id, status: 400, error: `${id} has no title. Give it one first; the title becomes the issue's.` };

  const claim = await claimTask(board.key, id, repo);
  if ("gone" in claim) return gone;
  if (releasePending && "token" in claim) {
    await settleClaim(board.key, id, claim.token, "");
    return { id, status: 409, error: `${id} no longer has a pending start. Refresh the project.` };
  }
  if ("existing" in claim) {
    const m = ISSUE_RE.exec(claim.existing);
    if (m) return { id, status: 409, error: `${id} was already started as ${claim.existing}.`, issue: claim.existing, href: taskHref(m[1], Number(m[2])) };
    const pending = /^pending:(\d+)$/.exec(claim.existing);
    if (!pending) return { id, status: 409, error: `${id} has an unresolved issue link. Check the project plan store.` };
    const saved = await readTask(board.key, id);
    if (saved?.startrepo && saved.startrepo !== repo) {
      return { id, status: 409, error: `The earlier start used ${saved.startrepo}. Select that repository to recover its issue.` };
    }
    const since = new Date(Number(pending[1]) - 60_000).toISOString();
    const issues = await ghList(`/repos/${repo}/issues?state=all&since=${encodeURIComponent(since)}&per_page=100`, "recent issues");
    const marker = `Started from the ${board.name} build board, task ${id}.`;
    const matches = issues.filter((issue) => !issue.pull_request && typeof issue.body === "string" && issue.body.includes(marker));
    if (matches.length === 1) {
      const issue = matches[0];
      const ref = `${repo}#${issue.number}`;
      if (await settleClaim(board.key, id, claim.existing, ref) || (await readTask(board.key, id))?.issue === ref) {
        if (issue.state === "open") noteNewTask(repo, issue);
        return { id, issue: ref, url: issue.html_url, href: taskHref(repo, issue.number), assignee: issue.assignee?.login ?? null };
      }
    }
    if (releasePending && !matches.length && Date.now() - Number(pending[1]) >= 120_000) {
      if (await settleClaim(board.key, id, claim.existing, "")) return { id, cleared: true };
      return { id, status: 409, error: `The pending start changed. Refresh the project before trying again.` };
    }
    return { id, status: 409, error: matches.length > 1
      ? `More than one GitHub issue matches ${id}. Check ${repo} before linking it.`
      : `The earlier start of ${id} may still have created an issue. Check ${repo}, then retry linking the existing issue.` };
  }

  let made;
  try {
    made = await openTask({ repo, title: `${id}: ${task.title.trim()}`.slice(0, 256), body: issueBody(board, task), login, name });
  } catch (e: any) {
    const rejected = e instanceof GitHubResponseError && [400, 401, 403, 404, 410, 422, 429].includes(e.status);
    if (rejected) await settleClaim(board.key, id, claim.token, "");
    return { id, status: 502, error: rejected ? e.message : `${e?.message ?? String(e)}. The issue may have been created; retry linking before starting again.` };
  }

  const ref = `${repo}#${made.number}`;
  const started: Started = { id, issue: ref, url: made.url, href: taskHref(repo, made.number) };
  try {
    if (!(await settleClaim(board.key, id, claim.token, ref)) && (await readTask(board.key, id))?.issue !== ref) throw new Error("The claim changed.");
  } catch (e: any) {
    return { id, status: 503, issue: ref, href: started.href, error: `${ref} was opened, but its project link could not be saved. ${e.message} Retry linking the existing issue.` };
  }
  if (to) {
    try {
      started.assignee = await assign(repo, made.number, to);
    } catch (e: any) {
      started.assignee = null;
      started.assignError = e?.message ?? String(e);
    }
  }
  // Held with the assignee GitHub now reports, so the Ops board does not show
  // the new issue as unassigned while GitHub's list catches up.
  const who = started.assignee ? [{ login: started.assignee }] : made.issue.assignees ?? [];
  noteNewTask(repo, { ...made.issue, assignee: who[0] ?? null, assignees: who });

  return started;
}

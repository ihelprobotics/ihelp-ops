// /task/<owner>/<name>/<number> — one task, and the evidence behind every
// number on it.
//
// The repository is in the URL because a task is a repository *and* a number.
// Issue #1 exists in every repository there has ever been, and a bare number
// would quietly show one team's work under another's name. The repository is
// also checked against the configured list rather than merely parsed — without
// that, anyone could read any repository the token can see by typing its name
// into the address bar, which is a far wider door than the board opens.
//
// A server component, because almost all of this is facts being read: the issue
// and its comments and pull request live from GitHub, the commits and agent
// runs from the database. The only client code is the buttons, in actions.tsx.
//
// Nothing on this page is typed by anyone. The percentage comes from artifacts,
// and the section under it names which ones — so "60%" is never something the
// reader has to take on trust.

import Link from "next/link";
import { notFound } from "next/navigation";
import { requireDashboardSession } from "@/app/lib/page-session";
import PortalHeader from "@/app/ui/portal-header";
import { loadTask } from "@/app/lib/task";
import { repoFromPath } from "@/app/lib/repos";
import { assignsOthers } from "@/app/lib/assign";
import { sql, dbErrorMessage } from "@/lib/db";
import { TASK_CSS } from "./css";
import TaskActions from "./actions";
import Assignee from "./assignee";
import Evidence from "./evidence";
import Chat from "./chat";
import { withUser } from "@/lib/db";
import { CHAT_AGENTS } from "@/app/lib/agents";
import { loadChatPage, type ChatPage } from "@/app/lib/chat-page";

export const dynamic = "force-dynamic";

export default async function TaskPage({
  params, searchParams,
}: {
  params: Promise<{ owner: string; name: string; number: string }>;
  searchParams: Promise<{ agent?: string }>;
}) {
  const p = await params;
  const n = Number(p.number);
  const session = await requireDashboardSession();

  if (!Number.isInteger(n) || n < 1) notFound();

  // Resolved before the try, because notFound() works by throwing a value
  // Next.js catches itself — calling it inside a catch-all would turn "no such
  // repository" into an error message about a control-flow signal.
  let repo: string | null = null;
  let configError = "";
  try {
    const found = await repoFromPath(p.owner, p.name);
    repo = found?.full ?? null;
  } catch (e: any) {
    configError = e?.message ?? String(e);   // REPOS itself is unset or malformed
  }
  if (!configError && !repo) notFound();

  let task: Awaited<ReturnType<typeof loadTask>> = null;
  let error = configError;
  if (repo) {
    try {
      task = await loadTask(repo, n);
    } catch (e: any) {
      error = dbErrorMessage(e);
    }
  }
  if (!error && !task) notFound();

  const login = session?.user?.login ?? null;
  const pr = task?.pr ?? null;
  const prState = pr ? pr.state : null;

  // Who this task could be handed to. Only accounts with a linked GitHub login
  // can hold work, so the list is exactly those — an unlinked colleague is not
  // offered and then refused.
  const canAssignOthers = assignsOthers({ login, role: session?.user?.role ?? "member" });
  const people = canAssignOthers
    ? await sql<{ name: string | null; gh_login: string }[]>`
        select name, gh_login from app_user
         where active and gh_login is not null order by name nulls last`
    : [];

  // The stored conversation, read as this person so the chat policies apply.
  // A failure here must not take the task page down — the chat simply starts
  // empty and the reason is on the server log, not in the reader's way.
  let chatHistory: ChatPage = { agent: CHAT_AGENTS[0], messages: [] };
  let chatError = "";
  if (session?.user?.id && repo && task) {
    const viewer = { id: session.user.id, role: session.user.role ?? "member" };
    try {
      const requestedAgent = (await searchParams).agent;
      const agent = requestedAgent && CHAT_AGENTS.includes(requestedAgent) ? requestedAgent
        : (await withUser(viewer.id, viewer.role, (tx) => tx<{ agent: string }[]>`
          select agent from chat_thread where user_id = ${viewer.id} and repo = ${repo} and issue_number = ${n}
          order by created_at desc limit 1`))[0]?.agent;
      if (agent) chatHistory = await loadChatPage(viewer, repo, n, agent);
    } catch (cause) {
      console.error("Could not read the task conversation", cause);
      chatError = "Your conversation could not be loaded. Reload the task to try again.";
    }
  }

  return (
    <main className="wrap portal-page">
      <PortalHeader current="board" email={session?.user?.email} role={session?.user?.role ?? ""} title={task ? `#${task.number} ${task.issue.title}` : `#${n}`}
        description={repo ?? `${p.owner}/${p.name}`}
        back={<Link className="portal-back" href="/">&larr; Board</Link>}
        actions={task && <span className="portal-hero-badge">{task.progress}% complete · {task.stage}</span>} />

      {error && <div className="error">{error}</div>}

      {task && (
        <>
          <section className="card" aria-label="Next action">
            <h2>Next action</h2>
            {task.issue.state === "closed" || task.pr?.state === "merged" ? (
              <p>This task is closed or its pull request is merged.</p>
            ) : !task.issue.assignee ? <p>Take or assign this task to establish an owner.</p>
              : task.pr?.state === "open" ? (
                <p>{task.pr.checksError || (task.pr.humanApproved
                  ? "Check merge readiness and resolve any remaining GitHub checks."
                  : "A reviewer needs to approve the pull request. Check GitHub for review and CI status.")}</p>
              ) : task.branches.length
                ? <p>@{task.issue.assignee} can open a pull request when the branch is ready.</p>
                : <p>@{task.issue.assignee} can start a task branch.</p>}
            <a href={task.issue.url}>GitHub issue</a>{" "}
            {task.pr?.state === "open" && <>
              <a href={task.pr.url}>Pull request</a>{" "}
              <a href={`${task.pr.url}/checks`}>All checks</a>
              {!!task.pr.failedChecks.length && <ul aria-label="Failed checks">
                {task.pr.failedChecks.map((check) => <li key={check.id}>
                  {check.url ? <a href={check.url}>{check.name}</a> : check.name}
                  {" · "}{check.conclusion.replaceAll("_", " ")}
                </li>)}
              </ul>}
            </>}
          </section>
          <div className="bar" style={{ marginTop: 16 }}><i style={{ width: `${task.progress}%` }} /></div>
          <div className="labels">
            <span className="label">{task.issue.state}</span>
            <span className="label">{task.issue.assignee ? `@${task.issue.assignee}` : "unassigned"}</span>
            {task.issue.labels.map((l: string) => <span className="label" key={l}>{l}</span>)}
            <a className="label" href={task.issue.url} target="_blank" rel="noreferrer">on GitHub</a>
          </div>

          {task.issue.body.trim() && (
            <div className="card" style={{ marginTop: 14 }}>
              <p className="body">{task.issue.body}</p>
            </div>
          )}

          <section>
            <h2>Owner</h2>
            <div className="card">
              <Assignee
                href={`/api/tasks/${repo}/${task.number}`}
                current={task.issue.assignee}
                actor={{ login, role: session?.user?.role ?? "member" }}
                people={people}
              />
              <p className="muted small" style={{ marginTop: 10 }}>
                One name, never two. A task with two owners has none — and
                &ldquo;somebody was going to do it&rdquo; is the outcome this
                platform exists to make impossible.
              </p>
            </div>
          </section>

          <section>
            <h2>Do</h2>
            <div className="card">
              <TaskActions
                href={`/api/tasks/${repo}/${task.number}`}
                number={task.number}
                hasBranch={task.branches.length > 0}
                branch={task.prBranch ?? task.branches[0] ?? null}
                prNumber={pr && pr.state !== "no-pr" ? pr.number : null}
                prState={prState}
                canAct={!!login}
                whyNot={
                  session
                    ? "Link your GitHub account before starting work. Branches, pull requests and comments are attributed by GitHub login."
                    : "Sign in to start this task."
                }
              />
            </div>
          </section>

          <section id="talk-to-agent">
            <h2>Ask an agent</h2>
            <div className="card">
              {chatError && <p role="alert">{chatError}</p>}
              <Chat
                key={`${repo}#${task.number}/${chatHistory.agent}`}
                owner={p.owner}
                name={p.name}
                issue={task.number}
                initialAgent={chatHistory.agent}
                history={chatHistory}
                // Tier and role decide whether this conversation can be turned
                // into a run. Tiers gate dispatch, never the talking — so this
                // is passed for the button, not for the chat.
                me={
                  session?.user
                    ? {
                        login,
                        role: session.user.role ?? "member",
                        tier: session.user.tier ?? "week1",
                      }
                    : null
                }
              />
            </div>
          </section>

          <Evidence task={task} />

          <section>
            <h2>Said</h2>
            <div className="card">
              {task.comments.length === 0 ? (
                <p className="muted small">
                  No comments on this issue yet. Read live from GitHub, so this is
                  the issue itself and not a copy of it.
                </p>
              ) : (
                task.comments.map((c) => (
                  <div className="cmt" key={c.url}>
                    <header>
                      @{c.author} · {new Date(c.createdAt).toLocaleString()} ·{" "}
                      <a href={c.url} target="_blank" rel="noreferrer">on GitHub</a>
                    </header>
                    <p className="body">{c.body}</p>
                  </div>
                ))
              )}
            </div>
          </section>
        </>
      )}

      <style dangerouslySetInnerHTML={{ __html: TASK_CSS }} />
    </main>
  );
}

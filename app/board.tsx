"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { BASE_CSS } from "@/app/ui/base-css";
import PortalHeader from "@/app/ui/portal-header";
import { isAdmin } from "@/app/lib/roles";
import { LoadingIndicator } from "@/app/ui/loading-indicator";
import BoardCard from "@/app/ui/board-card";
import { BOARD_CSS, PLAN_CARD_CSS } from "@/app/ui/board-css";
import { COLUMNS, type BoardTask } from "@/app/lib/board";

/* Agent grid. Tier decides who may dispatch what — the same rule the API
   enforces server-side, from the same roster it reads. Locked tiles stay
   visible with the reason showing: a greyed tile that explains itself teaches,
   a missing tile just confuses. */
import { AGENTS, TIER_RANK } from "@/app/lib/agents";

const OWNER_ONLY = [
  { name: "Deployer",  why: "Draft tier — the CTO triggers production" },
  { name: "Cloud",     why: "Advisory — proposes, never applies" },
  { name: "Social",    why: "Draft tier — a human publishes" },
  { name: "Outreach",  why: "Draft tier — a human sends" },
];

export default function Dashboard({ me, plans }: {
  me: { email?: string | null; login?: string | null; role: string; tier?: string; pod?: string | null };
  plans: ReactNode;
}) {
  const [tasks, setTasks] = useState<BoardTask[]>([]);
  const [repos, setRepos] = useState<any[]>([]);
  // How many GitHub events the platform has on record for these tasks. Zero and
  // "nothing has happened yet" look identical on the board — a wall of 10% bars
  // — so the count is read rather than inferred.
  const [events, setEvents] = useState<number | null>(null);
  // The whole task, not just its number: issue #1 exists in every repository,
  // so a number alone cannot say which one an agent should be sent to.
  const [picked, setPicked] = useState<BoardTask | null>(null);
  const [runs, setRuns] = useState<Record<string, any>>({});
  const [taking, setTaking] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ q: "", view: "", repo: "" });
  const [attention, setAttention] = useState<{
    leave: number; submissions: number; confirmations: number;
    reviews: { url: string; title: string; label: string }[] | null;
  }>();
  const [attentionError, setAttentionError] = useState(false);

  useEffect(() => {
    function readFilters() {
      const params = new URLSearchParams(window.location.search);
      const legacy = params.get("show");
      setFilters({ q: params.get("q") ?? "", view: params.get("view") ?? (legacy === "open" ? "unassigned" : legacy === "mine" ? "mine" : ""), repo: params.get("repo") ?? "" });
    }
    readFilters();
    window.addEventListener("popstate", readFilters);
    load();
    loadAttention();
    return () => window.removeEventListener("popstate", readFilters);
  }, []);

  async function loadAttention() {
    setAttentionError(false);
    try {
      const response = await fetch("/api/attention", { signal: AbortSignal.timeout(12_000) });
      if (!response.ok) throw new Error();
      setAttention(await response.json());
    } catch {
      setAttentionError(true);
    }
  }

  function filter(key: "q" | "view" | "repo", value: string) {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
    if (key === "view") url.searchParams.delete("show");
    window.history.replaceState(null, "", url);
    setFilters((current) => ({ ...current, [key]: value }));
  }

  async function load() {
    setLoading(true);
    setErr("");
    try {
      const res = await fetch("/api/tasks", { signal: AbortSignal.timeout(25_000) });
      // The middleware sends an unauthenticated request to /login, so a session
      // that expired while this tab was open answers with an HTML page, not
      // JSON. Calling .json() on it throws "Unexpected token '<'" — an error
      // about a parser, describing nothing the reader can do anything about.
      if (res.status === 401 || res.redirected || !res.headers.get("content-type")?.includes("json")) {
        setErr("Your session has expired. Reload the page to sign in again.");
        return;
      }

      const t = await res.json();
      if (t.error) setErr(t.error);
      else { setTasks(t.tasks); setRepos(t.repos ?? []); setEvents(t.events_recorded ?? null); }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  // Taking a task from the board, without opening it first. This is the normal
  // way work starts: you see something nobody has, and you put your name on it.
  async function take(t: BoardTask) {
    setTaking(`${t.repo}#${t.number}`);
    setErr("");
    try {
      const res = await fetch(`/api/tasks/${t.repo}/${t.number}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "assign", to: me?.login ?? null }),
      });
      if (!res.headers.get("content-type")?.includes("json")) {
        setErr("Your session has expired. Reload the page to sign in again.");
        return;
      }
      const out = await res.json();
      if (!res.ok) { setErr(out.error); return; }
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setTaking("");
    }
  }

  async function run(agent: string) {
    if (!picked) { setErr("Pick a task first — an agent with no issue has nothing to work from."); return; }
    setErr("");
    const key = `${agent}-${picked.repo}#${picked.number}`;
    setRuns((r) => ({ ...r, [key]: { status: "starting" } }));

    const res = await fetch("/api/agents/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agent, repo: picked.repo, issue: picked.number }),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);

    if (!res?.ok || !data) {
      setErr(data?.error ?? "The dispatch could not be confirmed. Check My recent runs before trying again.");
      setRuns((r) => { const n = { ...r }; delete n[key]; return n; });
      return;
    }
    setRuns((r) => ({ ...r, [key]: { status: "running", id: data.run_id, message: data.message } }));
  }

  // No session is not "the lowest tier". Falling back to week1 would offer a
  // signed-out visitor three working Run buttons, and the refusal would come
  // from the API after the click instead of from the tile before it.
  const signedIn = !!me;
  const rank = signedIn ? TIER_RANK[me.tier as keyof typeof TIER_RANK] ?? 1 : 0;
  const isLead = signedIn && (me.role === "cto" || me.role === "founder");
  const search = filters.q.trim().toLowerCase();
  const own = tasks.filter((task) => me?.login && task.assignee?.toLowerCase() === me.login.toLowerCase());
  const repo = repos.some((r) => r.repo === filters.repo) ? filters.repo : "";
  const inRepo = tasks.filter((task) => !repo || task.repo === repo);
  const visible = inRepo.filter((task) =>
    (!search || `${task.repo} #${task.number} ${task.title}`.toLowerCase().includes(search)) &&
    (filters.view === "mine" ? own.includes(task) : filters.view === "unassigned" ? !task.assignee
      : filters.view === "review" ? task.progress >= 60 && task.progress < 90 : true))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const views = [
    { key: "", label: "Everything", count: inRepo.length },
    { key: "mine", label: "Mine", count: inRepo.filter((t) => own.includes(t)).length },
    { key: "unassigned", label: "Unassigned", count: inRepo.filter((t) => !t.assignee).length },
    { key: "review", label: "Needs review", count: inRepo.filter((t) => t.progress >= 60 && t.progress < 90).length },
  ];

  return (
    <main className="wrap portal-page board-page wide">
      <PortalHeader current="board" role={me?.role ?? ""} email={me?.email} title="Board"
        description={repos.length === 0
              ? "—"
              : repos.length === 1
              ? repos[0].repo
              : `${repos.length} repositories · ${tasks.length} open`} />

      {me && <section aria-label="Needs my attention" className="card">
        <h2>Needs my attention</h2>
        <button type="button" onClick={() => filter("view", "mine")}>{own.length} assigned tasks</button>{" "}
        <Link href="/leave">{attention ? `${attention.leave} leave decisions` : "Leave and decisions"}</Link>{" "}
        {["lead", "cto", "founder"].includes(me.role) && <>
          <Link href="/assessments?filter=submitted">{attention ? `${attention.submissions} assessment reviews` : "Assessment reviews"}</Link>{" "}
          <Link href="/assessments?filter=approved">{attention ? `${attention.confirmations} internship confirmations` : "Internship confirmations"}</Link>
        </>}
        {me.login && attention?.reviews && <details className="attention-reviews">
          <summary>{attention.reviews.length} GitHub reviews requested</summary>
          {attention.reviews.length ? <ul>{attention.reviews.map((review) => <li key={review.url}>
            <a href={review.url}>{review.title || review.label} <small>{review.label}</small></a>
          </li>)}</ul> : <p>No open review requests in the portal’s repositories.</p>}
        </details>}
        {(attentionError || attention?.reviews === null) && <p role="status">
          {attentionError ? "Pending actions could not be loaded." : "GitHub review requests could not be loaded."}{" "}
          <button type="button" className="flat" onClick={loadAttention}>Retry pending actions</button>
        </p>}
      </section>}
      {plans}
      <div className="filters" role="search">
        <div className="seg" aria-label="Which tasks">
          {views.map((view) => <button key={view.key} type="button" className={filters.view === view.key ? "on" : ""}
            aria-pressed={filters.view === view.key} onClick={() => filter("view", view.key)}>
            {view.label} <span className="n">{view.count}</span>
          </button>)}
        </div>
        <select aria-label="Repository" value={repo} onChange={(e) => filter("repo", e.target.value)}>
          <option value="">All repositories</option>
          {repos.map((r) => <option key={r.repo} value={r.repo}>{r.repo}</option>)}
        </select>
        <input type="search" aria-label="Find a task" placeholder="Find a task" value={filters.q} onChange={(e) => filter("q", e.target.value)} />
        <Link className="go new" href="/new" prefetch={false}>New task</Link>
      </div>
      {!loading && filters.repo && !repo && <p role="status">{filters.repo} is outside the configured repositories. Showing all repositories.</p>}
      {err && <button type="button" onClick={load}>Retry board</button>}
      {!loading && tasks.length > 0 && visible.length === 0 && <p role="status">No tasks match these filters.</p>}

      {!me?.login && me && (
        <div className="notice">
          Link your GitHub account before running an agent. Work is attributed by
          GitHub login — commits, reviews and CODEOWNERS all use it, so an
          unlinked account cannot own anything.
        </div>
      )}

      {!loading && events === 0 && tasks.length > 0 && (
        <div className="notice">
          Every task is showing 10% because the platform has no GitHub events on
          record for this repository — not because nothing has happened. Until
          the webhook at <code>/api/webhooks/github</code> is connected in the
          repository settings, progress cannot move: branches, commits, pull
          requests, reviews and merges all arrive through it.
          <span className="muted small"> See docs/05-step2-golive.md §4.</span>
        </div>
      )}

      {err && <div className="error">{err}</div>}

      <section>
        <h2>Your tasks</h2>
        {loading && <LoadingIndicator label="Loading tasks from GitHub…" />}
        {/* Only after a load that actually succeeded. When err is set the list
            is empty because the read failed, not because the repo is quiet —
            saying "no open issues" there sends people to GitHub to look for
            work that is sitting right in front of them. The error is the
            answer, and it is rendered above. */}
        {!loading && !err && tasks.length === 0 && (
          <p className="muted">
            No open issues in {repos.length === 1 ? repos[0].repo : "any configured repository"}.
            {" "}Open one on GitHub and it appears here.
          </p>
        )}

        {/* A repository that could not be read says so beside its own name.
            Folding it into the list would show an empty repo as a quiet one. */}
        {repos.filter((r) => r.error).map((r) => (
          <div className="notice" key={r.repo}>
            <b>{r.repo}</b> could not be read, so its tasks are missing from this
            board — that is a failure to reach GitHub, not an empty backlog.{" "}
            <span className="muted small">{r.error}</span>
          </div>
        ))}

        {!loading && tasks.length > 0 && <div className="cols">
          {COLUMNS.map((column) => {
            const here = visible.filter((t) => t.progress >= column.from && t.progress < column.to);
            return <section className={`col ${column.key}`} key={column.key} aria-label={column.title}>
              <header className="col-head"><b>{column.title}</b><span className="count">{here.length}</span></header>
              <p className="col-hint">{column.hint}</p>
              <div className="col-list">
                {here.length ? here.map((task) => {
                  const selected = picked?.repo === task.repo && picked?.number === task.number;
                  return <BoardCard key={`${task.repo}#${task.number}`} task={task} showRepo={!repo && repos.length > 1}
                    mine={own.includes(task)} login={me.login ?? null} selected={selected}
                    taking={taking === `${task.repo}#${task.number}`} onTake={() => { if (!taking) void take(task); }}
                    onSelect={() => setPicked(selected ? null : task)} />;
                }) : <p className="col-empty">Nothing at this stage.</p>}
              </div>
            </section>;
          })}
        </div>}
        <p className="muted small">
          Progress is derived from GitHub events — branch, commits, PR, review, merge.
          Nobody types a percentage.
        </p>

        {/* Named rather than merely omitted. "We read eleven repositories and
            they were empty" and "we did not look" are different facts, and the
            second is the one worth catching. */}
        {(() => {
          const quiet = repos.filter((r) => !r.error && !tasks.some((t) => t.repo === r.repo));
          if (quiet.length === 0) return null;
          return (
            <details className="quiet">
              <summary>
                {`${quiet.length} other ${quiet.length === 1 ? "repository has" : "repositories have"} nothing open`}
              </summary>
              <p className="muted small">{quiet.map((r) => r.repo).join(" · ")}</p>
            </details>
          );
        })()}
      </section>

      <section>
        <h2>Agents {picked && <span className="on-task">{` → working on ${picked.repo}#${picked.number}`}</span>}</h2>
        <div className="grid">
          {AGENTS.map((a) => {
            // A linked GitHub login is required, not merely encouraged. Work
            // dispatched by an account with no git identity cannot be
            // attributed to anyone — the API refuses it, and the tile must
            // refuse it too rather than inviting a click that will fail.
            const allowed =
              signedIn && !!me.login &&
              (isLead || TIER_RANK[a.tier as keyof typeof TIER_RANK] <= rank);
            const key = `${a.id}-${picked ? picked.repo + "#" + picked.number : ""}`;
            const r = runs[key];
            return (
              <div key={a.id} className={"agent" + (allowed ? "" : " off")}>
                <b>{a.name}</b>
                <span>{a.blurb}</span>
                {allowed ? (
                  <button className="go" onClick={() => run(a.id)} disabled={r?.status === "running"}>
                    {r?.status === "running" ? "Running…" : "Run"}
                  </button>
                ) : (
                  <span className="lock">
                    {!signedIn
                      ? "Sign in to run agents"
                      : !me.login
                      ? "Link GitHub to run"
                      : `Unlocks at ${a.tier}`}
                  </span>
                )}
              </div>
            );
          })}
          {OWNER_ONLY.map((a) => (
            <div key={a.name} className="agent off">
              <b>{a.name}</b>
              <span>{a.why}</span>
              <span className="lock">Human owner only</span>
            </div>
          ))}
        </div>
      </section>

      {Object.entries(runs).length > 0 && (
        <section>
          <h2>Runs</h2>
          {Object.entries(runs).map(([k, r]: any) => (
            <div className="run" key={k}>
              <b>{k}</b>
              <p>{r.message || r.status}</p>
              <p className="muted small">
                It will open a pull request. You own what it produces — read it,
                run it, be ready to explain any line of it.
              </p>
            </div>
          ))}
        </section>
      )}

      <style jsx global>{`
        ${BASE_CSS}
        ${BOARD_CSS}
        ${PLAN_CARD_CSS}

        /* ---- agents ---- */
        .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px; }
        .agent {
          background: var(--surface); border-radius: var(--radius); box-shadow: var(--shadow);
          padding: 14px; display: flex; flex-direction: column; gap: 5px;
          transition: box-shadow .15s ease;
        }
        .agent:hover { box-shadow: 0 2px 8px rgba(0,0,0,.07); }
        .agent b { font-size: 15px; font-weight: 600; }
        .agent > span { font-size: 13px; color: var(--ink-2); }
        .agent.off { opacity: .55; box-shadow: none; background: transparent; border: 1px solid var(--line); }
        .agent.off:hover { box-shadow: none; }
        .agent .go { margin-top: 6px; }
        .lock { color: var(--ink-3) !important; font-size: 12px !important; }
        .on-task { color: var(--accent); font-weight: 500; }

        /* ---- runs ---- */
        .run {
          background: var(--accent-bg); border-radius: var(--radius);
          padding: 13px 15px; margin-bottom: 8px;
        }
        .run b { font-size: 14px; font-weight: 600; }
        .run p { margin: 4px 0 0; font-size: 14px; color: var(--ink-2); }
      `}</style>
    </main>
  );
}

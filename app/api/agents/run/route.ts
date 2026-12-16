// POST /api/agents/run
//
// The platform never executes an agent itself. It records the request and
// dispatches the agent-run workflow, which checks out the repo and runs Claude
// Code headless. That keeps sandboxing, secrets and repo access inside GitHub,
// where they are already solved.

import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { sql } from "@/lib/db";
import { parseRepo, repoFromPath } from "@/app/lib/repos";

// Graduated access and the draft-tier exclusion both come from the shared
// roster in app/lib/agents.ts, so the board, the chat picker and this gate
// cannot disagree about which agents exist.
import { TIERS, HUMAN_OWNER_ONLY, BRIEF_LIMIT } from "@/app/lib/agents";

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.login) {
    return NextResponse.json({ error: "Sign in with GitHub first." }, { status: 401 });
  }

  const { agent, repo, issue, brief } = await req.json().catch(() => ({})) ?? {};
  const target = typeof repo === "string" ? parseRepo(repo) : null;
  if (typeof agent !== "string" || !target || !Number.isSafeInteger(issue) || issue < 1) {
    return NextResponse.json({ error: "Choose an agent, a configured repository, and a valid issue number." }, { status: 400 });
  }

  // The brief is optional, and it is the one thing here a person typed.
  //
  // It leaves the private side of the platform: it goes into the workflow
  // inputs, the Actions log and the pull request body, where the whole
  // organisation can read it. The chat it was composed in cannot be read by
  // anyone else (db/schema-chat.sql, one policy clause, no admin escape), so
  // this crossing has to be something the person did on purpose — which is why
  // the UI makes them confirm the text rather than sending the conversation.
  if (brief !== undefined && typeof brief !== "string") {
    return NextResponse.json(
      { error: "brief must be a string. It is the sentence describing what this run should do." },
      { status: 400 }
    );
  }
  const runBrief = typeof brief === "string" ? brief.trim() : "";
  if (runBrief.length > BRIEF_LIMIT) {
    return NextResponse.json(
      { error: `The brief is ${runBrief.length} characters and the limit is ${BRIEF_LIMIT}. It narrows the issue rather than replacing it — if it needs more room than that, it belongs on the issue itself, where the whole team can see it.` },
      { status: 400 }
    );
  }

  const [user] = await sql`
    select id, gh_login, role, agent_tier from app_user where gh_login = ${session.user.login}
  `;
  if (!user) {
    return NextResponse.json({ error: "No account for this GitHub login. Ask your pod lead." }, { status: 403 });
  }

  if (HUMAN_OWNER_ONLY.includes(agent)) {
    return NextResponse.json(
      { error: `The ${agent} agent is draft or advisory tier. Its human owner runs it directly — its output either leaves the company or changes production.` },
      { status: 403 }
    );
  }

  const allowed = user.role === "cto" || user.role === "founder"
    ? TIERS.full
    : TIERS[user.agent_tier] ?? TIERS.week1;

  if (!allowed.includes(agent)) {
    return NextResponse.json(
      { error: `Not available at your level yet. You can use: ${allowed.join(", ")}. Your pod lead moves you up when you are ready.` },
      { status: 403 }
    );
  }

  try {
    if (!await repoFromPath(target.owner, target.name)) {
      return NextResponse.json({ error: "Choose one of the repositories this portal reports on." }, { status: 404 });
    }
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 503 });
  }
  if (!process.env.GH_DISPATCH_TOKEN) return NextResponse.json({ error: "Check GH_DISPATCH_TOKEN in the server environment." }, { status: 503 });

  const reservation = await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended('agent:' || ${user.id}, 0))`;
    // Older uncertain dispatches can still receive a late workflow callback.
    await tx`update agent_run set status = 'failure', finished_at = now(), dispatch_expired = true
      where requester_id = ${user.id} and status = 'queued' and started_at < now() - interval '1 hour'`;
    const active = await tx<{ id: string; agent: string; repo: string; issue_number: number }[]>`
      select id, agent, repo, issue_number from agent_run
      where requester_id = ${user.id} and status in ('queued','running')`;
    if (active.some((run) => run.agent === agent && run.repo === repo && run.issue_number === issue)) return { conflict: true };
    if (active.length >= 2) return {};
    const [run] = await tx<{ id: string }[]>`
      insert into agent_run (requester_id, agent, repo, issue_number, status)
      values (${user.id}, ${agent}, ${repo}, ${issue}, 'queued') returning id`;
    return { run };
  });
  const { run } = reservation;
  if (!run) return NextResponse.json({ error: reservation.conflict
    ? "This agent already has a run for this task. Check GitHub Actions for its status."
    : "You already have two active agent runs. Wait for one to finish." }, { status: 429 });

  const res = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/agent-run.yml/dispatches`,
    {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${process.env.GH_DISPATCH_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({
        ref: "main",
        inputs: {
          agent,
          issue: String(issue),
          requester: user.gh_login,
          run_id: run.id,
          // Always sent, empty when there is none: workflow_dispatch rejects an
          // input the workflow does not declare, but an input declared with a
          // default is happy to receive "".
          brief: runBrief,
        },
      }),
    }
  ).catch(() => null);

  if (!res) return NextResponse.json({ run_id: run.id, error:
    "GitHub did not confirm the dispatch. Check the workflow in GitHub Actions before trying again." }, { status: 503 });

  if (!res.ok) {
    const detail = await res.text();
    await sql`update agent_run set status='failure', finished_at=now() where id=${run.id} and status = 'queued'`;

    // Say what actually failed. A generic error sends people hunting in the
    // wrong place, which is the same failure this codebase avoids elsewhere.
    //
    // 404 here almost always means one thing, and it is not "no such
    // repository": the board only offers repositories the token can read, so it
    // got this far. The workflow file is missing. Agents run inside GitHub
    // Actions, so agent-run.yml has to exist in each repository they work on —
    // and with the board now covering a whole organisation, most repositories
    // will not have it yet. Naming that saves an afternoon.
    const hint =
      res.status === 404
        ? `${repo} has no .github/workflows/agent-run.yml, so there is no agent workflow to dispatch. Agents run inside GitHub Actions in the repository they are working on — copy that workflow (and reviewer.yml) into ${repo} to run agents there. Everything else on the board works without it.`
        : res.status === 403
        ? "GH_DISPATCH_TOKEN cannot start workflows in this repository. A classic token needs `repo`; a fine-grained one needs Actions: write."
        : "";

    return NextResponse.json(
      { error: `GitHub refused the dispatch (${res.status}). ${hint} ${detail}`.replace(/\s+/g, " ").trim() },
      { status: 502 }
    );
  }

  const [updated] = await sql`update agent_run set status='running'
    where id=${run.id} and status='queued' returning status`;
  const status = updated?.status ?? (await sql`select status from agent_run where id = ${run.id}`)[0]?.status;

  return NextResponse.json({
    run_id: run.id,
    status,
    message: `GitHub accepted the ${agent} run for ${repo}#${issue}. Check the workflow for progress and results.`,
  });
}

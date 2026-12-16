// /team — who is here, what they have open, who is away today. Read-only.
//
// There is no headcount, no utilisation and no capacity number on this page,
// and there will not be one. What a lead actually needs before assigning work
// is: who is on this pod, what is already on their plate, and who is not here
// this week. That is three facts and they are all artifacts.

import Link from "next/link";
import { Suspense } from "react";
import { requireDashboardSession } from "@/app/lib/page-session";
import { loadTeam } from "@/app/lib/people";
import { PEOPLE_CSS } from "@/app/ui/people-css";
import PortalHeader from "@/app/ui/portal-header";
import { upcomingLeave } from "@/app/lib/upcoming-leave";
import Upcoming from "@/app/leave/upcoming";
import { LoadingIndicator } from "@/app/ui/loading-indicator";
import { createDatabaseClient, dbErrorMessage } from "@/lib/db";

export const dynamic = "force-dynamic";

type TeamSearch = Promise<{ q?: string; pod?: string; lead?: string }>;

export default async function TeamPage({ searchParams }: { searchParams: TeamSearch }) {
  const session = await requireDashboardSession("/team");
  return (
    <main className="wrap portal-page">
      <PortalHeader current="team" role={session.user.role} email={session.user.email} title="Team" />
      <Suspense fallback={<LoadingIndicator label="Loading team and assigned work…" />}>
        <TeamDirectory searchParams={searchParams} />
      </Suspense>
      <style dangerouslySetInnerHTML={{ __html: PEOPLE_CSS }} />
    </main>
  );
}

async function TeamDirectory({ searchParams }: { searchParams: TeamSearch }) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";

  let team: Awaited<ReturnType<typeof loadTeam>> | null = null;
  let error = "";
  let dates: Awaited<ReturnType<typeof upcomingLeave>> = [];
  let database: ReturnType<typeof createDatabaseClient> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Isolate Team's reads so closing a stalled socket cannot interrupt writes.
    database = createDatabaseClient({ idleTimeout: 5, connectTimeout: 4 });
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(
        "Team took too long to load. Refresh this page to retry. If it continues, check the database and GitHub at /api/health.",
      )), 18_000);
    });
    [team, dates] = await Promise.race([Promise.all([loadTeam(database), upcomingLeave(database)]), deadline]);
  } catch (cause) {
    error = dbErrorMessage(cause);
  } finally {
    clearTimeout(timer);
    void database?.end({ timeout: 0 }).catch(() => {});
  }

  const away = team?.pods.flatMap((p) => p.members).filter((m) => m.onLeave) ?? [];
  const leads = [...new Set(team?.pods.flatMap((pod) => pod.members.map((member) => member.lead_email))
    .filter(Boolean) ?? [])];
  const shownPods = team?.pods.filter((pod) => !params.pod || pod.pod === params.pod)
    .map((pod) => ({ ...pod, members: pod.members.filter((member) =>
      (!params.lead || member.lead_email === params.lead) &&
      [member.name, member.email, member.gh_login].some((value) => !q || value?.toLowerCase().includes(q.toLowerCase())),
    ) })).filter((pod) => pod.members.length) ?? [];

  return (
    <>
      {!!team?.repos.length && <p className="sub">{team.repos.join(" · ")}</p>}
      {error && <div className="error">{error}</div>}

      {team?.workError && (
        <div className="notice">
          Open work could not be read, so the column beside each name is blank —
          that is a failure to read GitHub, not an idle team. {team.workError}
        </div>
      )}

      {team && (
        <>
          <section>
            <h2>Away today</h2>
            <div className="card">
              {away.length === 0 ? (
                <p className="muted small">
                  Nobody is on approved leave today. Booked leave appears here the
                  day it starts, and the daily digest skips whoever is listed.
                </p>
              ) : (
                away.map((m) => (
                  <div className="row" key={m.id}>
                    <span className="when">{m.onLeave!.kind}</span>
                    <span className="what">{m.name ?? m.email}</span>
                    <span className="st pending">back after {m.onLeave!.ends_on}</span>
                  </div>
                ))
              )}
            </div>
          </section>

          <Upcoming dates={dates} />
          <form className="row" role="search">
            <label>Find a person <input type="search" name="q" defaultValue={q} maxLength={100} /></label>
            <label>Pod <select name="pod" defaultValue={params.pod ?? ""}><option value="">All pods</option>
              {team.pods.map((pod) => <option key={pod.pod}>{pod.pod}</option>)}
            </select></label>
            <label>Lead <select name="lead" defaultValue={params.lead ?? ""}><option value="">All leads</option>
              {leads.map((lead) => <option key={lead}>{lead}</option>)}
            </select></label>
            <button type="submit">Find people</button>
          </form>
          {!shownPods.length && <p>No people match these filters.</p>}
          {shownPods.map((pod) => (
            <section key={pod.pod}>
              <p className="pod">{pod.pod}</p>
              <div className="card">
                {pod.members.map((m) => (
                  <div className="person" key={m.id}>
                    <span className="id">
                      <b>
                        <Link href={`/person/${m.id}`} style={{ textDecoration: "none" }}>
                          {m.name ?? m.email ?? "unnamed"}
                        </Link>
                      </b>
                      <span>{m.gh_login ? `@${m.gh_login}` : "GitHub not linked"}</span>
                    </span>

                    <span className="work">
                      {m.open === null ? (
                        <span className="muted small">
                          {m.gh_login
                            ? "not read"
                            : "no GitHub login, so no work can be attributed to this account"}
                        </span>
                      ) : m.open.length === 0 ? (
                        <span className="muted small">nothing open</span>
                      ) : (
                        m.open.map((t, i) => (
                          <span key={`${t.repo}#${t.number}`}>
                            {i > 0 && <span className="muted"> · </span>}
                            <Link href={t.href}>{`#${t.number}`}</Link>{` ${t.title}`}
                          </span>
                        ))
                      )}
                    </span>

                    <span className="tags">
                      {m.onLeave && <span className="tag away">on leave · {m.onLeave.kind}</span>}
                      <span className="tag">{m.role}</span>
                      <span className="tag">{m.agent_tier}</span>
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ))}

          <section>
            <h2>Nobody&apos;s name on it</h2>
            <div className="card">
              {team.unassigned === null ? (
                <p className="muted small">Open issues could not be read — see above.</p>
              ) : team.unassigned.length === 0 ? (
                <p className="muted small">Every open issue has an assignee.</p>
              ) : (
                team.unassigned.map((t) => (
                  <div className="row" key={`${t.repo}#${t.number}`}>
                    <span className="when">{`#${t.number}`}</span>
                    <span className="what">
                      <Link href={t.href}>{t.title}</Link>
                      {team.repos.length > 1 && <span className="muted small">{` · ${t.repo}`}</span>}
                    </span>
                  </div>
                ))
              )}
            </div>
            <p className="muted small">
              Read live from GitHub. Anyone can take one of these from the board;
              a lead can hand one to somebody. Either way the name lands on the
              GitHub issue, which stays the only place assignment is recorded.
            </p>
          </section>
        </>
      )}

    </>
  );
}

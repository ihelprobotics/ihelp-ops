import { requireDashboardApiSession } from "@/app/lib/dashboard-api-session";
import { withUser } from "@/lib/db";
import { expectList, ghList } from "@/app/lib/github";
import { repos } from "@/app/lib/repos";
import { isValidGitHubLogin } from "@/app/lib/roles";

async function requestedReviews(login?: string | null) {
  if (!login || !isValidGitHubLogin(login)) return [];
  const allowed = new Set((await repos()).map((repo) => repo.full.toLowerCase()));
  const query = new URLSearchParams({
    q: `is:open is:pr review-requested:${login}`, per_page: "100", sort: "updated",
  });
  const items = await ghList(`/search/issues?${query}`, "review requests", {}, (body, what) => {
    if (body?.incomplete_results) throw new Error("GitHub returned incomplete review results.");
    return expectList(body?.items, what);
  });
  return items.flatMap((item: { html_url?: string; title?: string }) => {
    const match = item.html_url?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)$/);
    return match && allowed.has(match[1].toLowerCase())
      ? [{ url: item.html_url, title: item.title, label: `${match[1]}#${match[2]}` }] : [];
  });
}

export async function GET() {
  const started = performance.now();
  const session = await requireDashboardApiSession();
  if (session instanceof Response) return session;
  const user = session.user;
  const authenticated = performance.now();
  let githubTime = 0;
  const reviews = requestedReviews(user.login).catch(() => null)
    .finally(() => { githubTime = performance.now() - authenticated; });
  try {
    const [counts] = await withUser(user.id, user.role, (tx) => tx`
      select (
        select count(*)::int from leave_request r join app_user u on u.id = r.user_id
        where (r.status = 'pending' or exists (
          select 1 from leave_change_request c where c.leave_id = r.id and c.status = 'pending'
        )) and r.user_id <> ${user.id}
          and (${user.role} in ('cto','founder') or (${user.role} = 'lead' and lower(u.lead_email) = lower(${user.email})))
      ) as leave,
      (
        select count(*)::int from assessment_attempt a join assessment_candidate c on a.candidate_id = c.id
        where a.state = 'submitted' and c.state = 'invited'
      ) as submissions,
      (
        select count(*)::int from assessment_attempt a join assessment_candidate c on a.candidate_id = c.id
        where a.state = 'approved' and c.state = 'invited'
      ) as confirmations`);
    const dbTime = performance.now() - authenticated;
    return Response.json({ ...counts, reviews: await reviews }, { headers: {
      "Cache-Control": "private, no-store",
      "Server-Timing": `auth;dur=${(authenticated - started).toFixed(1)}, db;dur=${dbTime.toFixed(1)}, github;dur=${githubTime.toFixed(1)}`,
    } });
  } catch {
    return Response.json({ error: "Could not check pending actions. Open the relevant section to try again." }, { status: 503 });
  }
}

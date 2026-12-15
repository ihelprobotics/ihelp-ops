import { sql } from "@/lib/db";
import { createHash } from "node:crypto";
import { GitHubResponseError, ghList, openTask } from "./github";
import { noteNewTask } from "./work";

type Item = { id: string; title: string; body: string };
type Actor = { id: string; login: string; name: string | null };
type Publication = { state: "sending" | "rejected" | "created"; issue_number: number | null; issue_url: string | null; started_at: string };

export async function publishPlanItem(actor: Actor, repo: string, item: Item) {
  const marker = `<!-- ihelp-plan:${createHash("sha256").update(`${actor.id}:${item.id.toLowerCase()}`).digest("hex")} -->`;
  const reserved = await sql<Publication[]>`
    insert into plan_issue_publication (requester_id, repo, item_id, state)
    values (${actor.id}, ${repo}, ${item.id}, 'sending')
    on conflict (requester_id, repo, item_id) do update set state = 'sending', started_at = now()
    where plan_issue_publication.state = 'rejected'
    returning state, issue_number, issue_url, started_at`;

  const finish = async (issue: { number: number; html_url: string }) => {
    await sql`update plan_issue_publication set state = 'created', issue_number = ${issue.number}, issue_url = ${issue.html_url}
      where requester_id = ${actor.id} and repo = ${repo} and item_id = ${item.id}`;
    noteNewTask(repo, issue);
    return { number: issue.number, url: issue.html_url };
  };
  if (!reserved.length) {
    const [existing] = await sql<Publication[]>`
      select state, issue_number, issue_url, started_at from plan_issue_publication
      where requester_id = ${actor.id} and repo = ${repo} and item_id = ${item.id}`;
    if (existing?.state === "created") return { number: existing.issue_number, url: existing.issue_url };
    if (existing) {
      const since = new Date(new Date(existing.started_at).getTime() - 60_000).toISOString();
      const issues = await ghList(`/repos/${repo}/issues?state=all&since=${encodeURIComponent(since)}&per_page=100`, "recent issues");
      const match = issues.find((issue) => !issue.pull_request && typeof issue.body === "string" && issue.body.includes(marker));
      if (match) return finish(match);
    }
    throw new Error("The earlier request may still have opened this issue. Check GitHub, then retry to look for the existing issue.");
  }

  let made;
  try {
    made = await openTask({ repo, title: item.title, body: `${item.body}\n\n${marker}`, login: actor.login, name: actor.name });
  } catch (error) {
    if (error instanceof GitHubResponseError && [400, 401, 403, 404, 410, 422, 429].includes(error.status)) {
      await sql`update plan_issue_publication set state = 'rejected'
        where requester_id = ${actor.id} and repo = ${repo} and item_id = ${item.id} and state = 'sending'`;
    }
    throw error;
  }
  return finish({ ...made.issue, number: made.number, html_url: made.url });
}

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { requireDashboardSession } from "./page-session";
import type { ProjectBoardKey } from "./plan-boards";
import { planBoard } from "./plan-boards";
import { repos } from "./repos";
import { ghList } from "./github";

const directory = join(process.cwd(), "plan-boards");
function template(key: ProjectBoardKey) {
  return readFile(join(directory, "pages", `${key}.html`), "utf8");
}

export async function archivedPlan(key: ProjectBoardKey) {
  const html = await template(key);
  const match = html.match(/<script type="application\/json" id="board-data">([\s\S]*?)<\/script>/);
  if (!match) throw new Error(`The archived ${key} plan is missing its board data.`);
  const data = JSON.parse(match[1]);
  const tasks: Record<string, string>[] = data.tasks;
  const decisions: Record<string, string>[] = data.decisions;
  // An explicitly initialized empty store can recover links emitted by the
  // historical start flow. GitHub remains the authority for their status.
  const board = planBoard(key)!;
  const repositoryList = await repos();
  const issueLists = await Promise.all(repositoryList.map(async (repo) => ({
    repo: repo.full, issues: await ghList(`/repos/${repo.full}/issues?state=all&per_page=100`, "existing project issues"),
  })));
  for (const task of tasks) {
    const marker = `Started from the ${board.name} build board, task ${task.id}.`;
    const matches = issueLists.flatMap(({ repo, issues }) => issues.filter((issue) => !issue.pull_request && typeof issue.body === "string" && issue.body.includes(marker))
      .map((issue) => `${repo}#${issue.number}`));
    if (matches.length > 1) throw new Error(`More than one GitHub issue links to ${board.name} task ${task.id}. Check those issues before initializing the shared plan.`);
    if (matches.length === 1) task.issue = matches[0];
  }
  return { tasks, decisions };
}

// Keep the documents outside public/. The latest dashboard guard also applies
// to direct visits to the project URLs, including assessment-only accounts.
export async function servePlanDocument(key: ProjectBoardKey) {
  await requireDashboardSession();
  const [html, sync, ops, css, sentinelCss, portalCss, appearance] = await Promise.all([
    template(key),
    ...["sync.js", "ops.js", "ops.css", "sentinel.css", "portal.css", "appearance.js"]
      .map((file) => readFile(join(directory, file), "utf8")),
  ]);
  const document = html
    .replace("/* sync.js */", () => sync)
    .replace("/* ops.js */", () => ops)
    .replace("/* ops.css */", () => css)
    .replace("/* sentinel.css */", () => sentinelCss)
    .replace("<body>", '<body><div id="project-loading" class="wrap notice" role="status">Loading the shared project plan…</div>')
    .replace("</head>", () => `<style>${portalCss}</style><script>${appearance}</script></head>`);
  return new Response(document, { headers: {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "private, no-store",
  } });
}

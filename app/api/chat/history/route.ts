import { auth } from "@/auth";
import type { Session } from "next-auth";
import { CHAT_AGENTS } from "@/app/lib/agents";
import { loadChatPage } from "@/app/lib/chat-page";
import { repos } from "@/app/lib/repos";
import { withUser } from "@/lib/db";

async function conversationRequest(request: Request, session: Session | null) {
  if (!session?.user.id || !session.user.role) return Response.json({ error: "Sign in to read your conversations." }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const repo = params.get("repo") ?? "";
  const issue = Number(params.get("issue"));
  const agent = params.get("agent") ?? "";
  const before = params.get("before") ?? undefined;
  if (!Number.isInteger(issue) || issue < 1 || issue > 2147483647 || !CHAT_AGENTS.includes(agent) ||
      (before && !/^\d{1,18}$/.test(before))) {
    return Response.json({ error: "Choose a valid conversation." }, { status: 400 });
  }
  if (!(await repos()).some((item) => item.full === repo)) return Response.json({ error: "This repository is unavailable." }, { status: 404 });
  return { viewer: { id: session.user.id, role: session.user.role }, repo, issue, agent, before };
}

export const GET = auth(async (request) => {
  try {
    const input = await conversationRequest(request, request.auth);
    if (input instanceof Response) return input;
    const { viewer, repo, issue, agent, before } = input;
    return Response.json(await loadChatPage(viewer, repo, issue, agent, before),
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Could not load chat history", error);
    return Response.json({ error: "Conversation history could not be loaded. Try again." }, { status: 503 });
  }
});

export const PATCH = auth(async (request) => {
  const body = await request.json().catch(() => null);
  if (typeof body?.archived !== "boolean") return Response.json({ error: "Choose whether to archive or restore the conversation." }, { status: 400 });
  try {
    const input = await conversationRequest(request, request.auth);
    if (input instanceof Response) return input;
    const { viewer, repo, issue, agent } = input;
    const [thread] = await withUser(viewer.id, viewer.role, (tx) => tx<{ archived: boolean }[]>`
      update chat_thread set archived_at = case when ${body.archived}::boolean then coalesce(archived_at, now()) else null end
      where user_id = ${viewer.id} and repo = ${repo} and issue_number = ${issue} and agent = ${agent}
      returning archived_at is not null as archived`);
    return thread ? Response.json(thread) : Response.json({ error: "Conversation not found." }, { status: 404 });
  } catch (error) {
    console.error("Could not change chat archive", error);
    return Response.json({ error: "The conversation could not be updated. Try again." }, { status: 503 });
  }
});

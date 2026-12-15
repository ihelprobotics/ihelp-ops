import { auth } from "@/auth";
import { CHAT_AGENTS } from "@/app/lib/agents";
import { loadChatPage } from "@/app/lib/chat-page";
import { repos } from "@/app/lib/repos";

export async function GET(request: Request) {
  const session = await auth();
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
  try {
    if (!(await repos()).some((item) => item.full === repo)) return Response.json({ error: "This repository is unavailable." }, { status: 404 });
    return Response.json(await loadChatPage({ id: session.user.id, role: session.user.role }, repo, issue, agent, before),
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Could not load chat history", error);
    return Response.json({ error: "Conversation history could not be loaded. Try again." }, { status: 503 });
  }
}

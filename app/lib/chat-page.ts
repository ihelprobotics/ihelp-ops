import { withUser } from "@/lib/db";

export type ChatPage = {
  agent: string;
  archived?: boolean;
  messages: { role: "user" | "assistant"; content: string; cost?: number }[];
  before?: string;
};

export async function loadChatPage(
  viewer: { id: string; role: string }, repo: string, issue: number, agent: string, before?: string,
): Promise<ChatPage> {
  return withUser(viewer.id, viewer.role, async (tx) => {
    const [thread] = await tx<{ id: string; archived: boolean }[]>`
      select id, archived_at is not null as archived from chat_thread
      where user_id = ${viewer.id} and repo = ${repo} and issue_number = ${issue} and agent = ${agent}`;
    if (!thread) return { agent, messages: [] };
    const rows = await tx<{ id: string; role: "user" | "assistant"; content: string; cost_usd: string | null }[]>`
      select m.id::text, m.role, m.content, m.cost_usd
      from chat_message m where m.thread_id = ${thread.id}
        ${before ? tx`and m.id < ${before}::bigint` : tx``}
      order by m.id desc limit 51`;
    const page = rows.slice(0, 50).reverse();
    return {
      agent,
      archived: thread.archived,
      messages: page.map((row) => ({
        role: row.role, content: row.content, cost: row.cost_usd ? Number(row.cost_usd) : undefined,
      })),
      before: rows.length > 50 ? page[0].id : undefined,
    };
  });
}

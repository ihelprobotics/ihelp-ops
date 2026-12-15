import { withUser } from "@/lib/db";

export type ChatPage = {
  agent: string;
  messages: { role: "user" | "assistant"; content: string; cost?: number }[];
  before?: string;
};

export async function loadChatPage(
  viewer: { id: string; role: string }, repo: string, issue: number, agent: string, before?: string,
): Promise<ChatPage> {
  return withUser(viewer.id, viewer.role, async (tx) => {
    const rows = await tx<{ id: string; role: "user" | "assistant"; content: string; cost_usd: string | null }[]>`
      select m.id::text, m.role, m.content, m.cost_usd
      from chat_thread t join chat_message m on m.thread_id = t.id
      where t.user_id = ${viewer.id} and t.repo = ${repo}
        and t.issue_number = ${issue} and t.agent = ${agent}
        ${before ? tx`and m.id < ${before}::bigint` : tx``}
      order by m.id desc limit 51`;
    const page = rows.slice(0, 50).reverse();
    return {
      agent,
      messages: page.map((row) => ({
        role: row.role, content: row.content, cost: row.cost_usd ? Number(row.cost_usd) : undefined,
      })),
      before: rows.length > 50 ? page[0].id : undefined,
    };
  });
}

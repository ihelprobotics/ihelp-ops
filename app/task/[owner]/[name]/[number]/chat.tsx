"use client";

// Talking to an agent about this task.
//
// Streamed token by token, because the alternative — a spinner for twenty
// seconds and then a wall of text — reads as broken, and the second thing
// somebody does when a thing looks broken is press the button again.
//
// The conversation is yours. It is not on the issue, nobody else can read it,
// and nothing said here moves the task. When something from it matters, put it
// on the issue with the comment box above: that is the record, this is the
// thinking. The heading says so, because a chat box next to a task is exactly
// the thing people assume is shared.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AGENTS, agentName } from "@/app/lib/agents";
import Dispatch, { type Me } from "./dispatch";

type Msg = {
  role: "user" | "assistant" | "run";
  content: string;
  cost?: number;
  thinking?: string;
};

/**
 * The little bit of Markdown an agent actually writes.
 *
 * Bold and inline code, and nothing else. The agents emphasise a phrase and
 * name a file, and left as plain text those arrive as `**like this**` and
 * backticks, which reads as broken software rather than as formatting.
 *
 * A full Markdown renderer is a dependency and an escaping problem for two
 * constructs. This returns React nodes, so nothing is ever interpreted as HTML
 * — the answer is a string from a model and must not be able to become markup.
 * Everything it does not recognise stays exactly as written, including the
 * asterisks, because silently eating a character is worse than showing it.
 */
function rich(text: string) {
  const parts: React.ReactNode[] = [];
  const pattern = /`([^`\n]+)`|\*\*([^*\n]+)\*\*/g;
  let at = 0;
  let m: RegExpExecArray | null;

  while ((m = pattern.exec(text))) {
    if (m.index > at) parts.push(text.slice(at, m.index));
    parts.push(
      m[1] !== undefined
        ? <code key={m.index}>{m[1]}</code>
        : <strong key={m.index}>{m[2]}</strong>
    );
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

export default function Chat({
  owner, name, issue, initialAgent, history, me,
}: {
  owner: string;
  name: string;
  issue: number;
  initialAgent: string;
  history: { agent: string; messages: Msg[]; before?: string; archived?: boolean };
  me: Me;
}) {
  const router = useRouter();
  const [agent, setAgent] = useState(initialAgent);
  const [msgs, setMsgs] = useState<Msg[]>(history.agent === initialAgent ? history.messages : []);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [spent, setSpent] = useState(0);
  const [before, setBefore] = useState(history.before);
  const [reading, setReading] = useState(false);
  const [archived, setArchived] = useState(history.archived ?? false);
  const [archiveNotice, setArchiveNotice] = useState("");
  const preserveScroll = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (preserveScroll.current) preserveScroll.current = false;
    else endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [msgs, busy]);

  // What to put in the brief box as a starting point: the last thing this
  // person actually asked for. The agent's reply is not used — it is the
  // agent's words, and what gets published should be the person's.
  const lastAsked = [...msgs].reverse().find((m) => m.role === "user")?.content ?? "";

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy || reading || archived) return;

    setDraft("");
    setErr("");
    setBusy(true);
    setMsgs((m) => [...m, { role: "user", content: text }, { role: "assistant", content: "" }]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, name, issue, agent, message: text }),
      });

      const type = res.headers.get("content-type") ?? "";

      // A session that lapsed while this page sat open is bounced to the
      // sign-in screen by the middleware, so what comes back is HTML. Saying
      // "the server did not answer" would send somebody to the network tab
      // over an expired cookie.
      if (res.redirected || type.includes("text/html")) {
        setErr("Your session has expired. Reload the page, sign in again, and your conversation will still be here.");
        setMsgs((m) => m.slice(0, -1));
        return;
      }

      // Any other error before the stream starts comes back as ordinary JSON.
      if (!type.includes("text/event-stream")) {
        const out = await res.json().catch(() => ({ error: `The server answered with ${res.status} and no conversation.` }));
        setErr(out.error);
        setMsgs((m) => m.slice(0, -1));
        return;
      }

      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });

        // SSE frames are separated by a blank line; a partial frame stays in
        // the buffer until the rest of it arrives.
        const frames = buf.split("\n\n");
        buf = frames.pop() ?? "";

        for (const frame of frames) {
          const ev = /^event: (.+)$/m.exec(frame)?.[1];
          const raw = /^data: (.+)$/m.exec(frame)?.[1];
          if (!ev || !raw) continue;
          const data = JSON.parse(raw);

          if (ev === "thinking") {
            setMsgs((m) => {
              const next = [...m];
              const last = next[next.length - 1];
              next[next.length - 1] = { ...last, thinking: (last.thinking ?? "") + data.delta };
              return next;
            });
          } else if (ev === "text") {
            setMsgs((m) => {
              const next = [...m];
              next[next.length - 1] = { role: "assistant", content: next[next.length - 1].content + data.delta };
              return next;
            });
          } else if (ev === "error") {
            setErr(data.error);
          } else if (ev === "done") {
            setSpent((s) => s + data.cost);
            setMsgs((m) => {
              const next = [...m];
              next[next.length - 1] = { ...next[next.length - 1], cost: data.cost };
              return next;
            });
          }
        }
      }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function loadMessages(next: string, older?: string) {
    if (reading || busy) return;
    setReading(true);
    setErr("");
    setArchiveNotice("");
    try {
      const query = new URLSearchParams({ repo: `${owner}/${name}`, issue: String(issue), agent: next });
      if (older) query.set("before", older);
      const response = await fetch(`/api/chat/history?${query}`, { signal: AbortSignal.timeout(12_000) });
      const page = await response.json();
      if (!response.ok) throw new Error(page.error || "Could not read the conversation.");
      preserveScroll.current = !!older;
      setAgent(next);
      setBefore(page.before);
      setArchived(page.archived ?? false);
      setMsgs((current) => older ? [...page.messages, ...current] : page.messages);
    } catch (error) {
      setErr((error as Error).message);
    } finally {
      setReading(false);
    }
  }

  async function toggleArchive() {
    if (busy || reading) return;
    setReading(true);
    setErr("");
    setArchiveNotice("");
    try {
      const params = new URLSearchParams({ repo: `${owner}/${name}`, issue: String(issue), agent });
      const response = await fetch(`/api/chat/history?${params}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived: !archived }), signal: AbortSignal.timeout(12_000),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) throw new Error(data?.error ?? "Could not update this conversation. Try again.");
      setArchived(data.archived);
      setArchiveNotice(data.archived ? "Conversation archived. You can reopen it from Agents." : "Conversation restored.");
      router.refresh();
    } catch (error) {
      setErr((error as Error).message);
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="chat">
      <div className="chat-top">
        <select aria-label="Agent" value={agent} disabled={busy || reading} onChange={(e) => loadMessages(e.target.value)}>
          {AGENTS.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        {spent > 0 && <span className="muted small">{`$${spent.toFixed(4)} this session`}</span>}
        {(msgs.length > 0 || archived) && <button type="button" className="flat chat-archive"
          disabled={busy || reading} onClick={toggleArchive}>
          {archived ? "Restore conversation" : "Archive conversation"}
        </button>}
      </div>
      {archiveNotice ? <p className="chat-archive-status" role="status">{archiveNotice}</p>
        : archived && <p className="chat-archive-status" role="status">Conversation archived. Restore it to send a new message.</p>}

      <div className="msgs">
        {before && <button type="button" disabled={reading || busy} onClick={() => loadMessages(agent, before)}>
          {reading ? "Loading messages…" : "Load older messages"}
        </button>}
        {msgs.length === 0 && !busy && (
          <p className="muted small" style={{ margin: 0 }}>
            Ask about this task — what it needs, how the code around it works,
            whether the approach is right. The agent can read the repository and
            think with you. It cannot change anything itself: when you know what
            should happen, <strong>Have {agentName(agent)} do this</strong> sends
            it to a real run in GitHub Actions, which opens a pull request.
          </p>
        )}
        {msgs.map((m, i) => (
          <div className={"msg " + m.role} key={i}>
            <span className="from">
              {m.role === "user" ? "You" : m.role === "run" ? "Run" : agentName(agent)}
            </span>
            {m.thinking && !m.content && (
              <p className="thinking">{m.thinking}</p>
            )}
            {(m.content || !m.thinking) && (
              <p className="body">
                {m.role === "assistant" && m.content
                  ? rich(m.content)
                  : m.content || (busy && i === msgs.length - 1 ? "…" : "")}
              </p>
            )}
            {m.cost ? <span className="muted small">{`$${m.cost.toFixed(4)}`}</span> : null}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {err && <div className="error" role="alert">{err}</div>}

      {/* Where the conversation becomes work. The chat cannot change anything;
          this dispatches agent-run.yml, which can. */}
      {!archived && <Dispatch
        owner={owner}
        name={name}
        issue={issue}
        agent={agent}
        suggested={lastAsked}
        me={me}
        onDispatched={(text) =>
          // Local only, and deliberately not written to chat_message: the
          // record of a run is the agent_run row and the pull request that
          // comes back through the webhook. This line is a receipt for the
          // person who pressed the button, not a second copy of the truth.
          setMsgs((m) => [
            ...m,
            {
              role: "run",
              content: `Dispatched to ${agentName(agent)} in GitHub Actions: “${text}” — the pull request will appear under “What proves it” when it opens.`,
            },
          ])
        }
      />}

      {!archived && <form className="ask" onSubmit={send}>
        <textarea
          value={draft}
          disabled={busy || reading}
          aria-label={`Message for ${agentName(agent)}`}
          placeholder={`Ask ${agentName(agent)} about this task…`}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends, Shift+Enter is a new line — the way every chat box
            // people already use behaves.
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(e as any); }
          }}
          rows={2}
        />
        <button className="go" disabled={busy || reading || !draft.trim()}>{busy ? "…" : "Send"}</button>
      </form>}

      <p className="muted small" style={{ margin: 0 }}>
        This conversation is yours alone — not on the issue, not visible to your
        lead or the CTO, and not a record of work. If something here matters, say
        it on the issue above.
      </p>
    </div>
  );
}

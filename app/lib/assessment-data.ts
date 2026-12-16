import type { TransactionSql } from "postgres";
import { withUser } from "@/lib/db";
import { isAdmin } from "./roles";
import type { AssessmentActor, AssessmentAttempt, AssessmentCandidate, AssessmentCard, AssessmentHistoryEntry } from "./assessment-model";

async function attachOriginalBriefings(tx: TransactionSql, history: AssessmentHistoryEntry[]) {
  if (!history.length) return history;
  const briefings = await tx<(AssessmentCard & { attempt_id: string })[]>`
    select b.attempt_id, t.id, t.title, t.instructions, coalesce(jsonb_agg(jsonb_build_object(
      'id', f.id, 'filename', f.filename, 'size_bytes', f.size_bytes, 'content_type', f.content_type
    ) order by f.position) filter (where f.id is not null), '[]'::jsonb) as files
    from assessment_original_briefing b join assessment_task t on t.id = b.briefing_id
    left join assessment_attachment f on f.task_id = t.id
    where b.attempt_id in ${tx(history.map((entry) => entry.id))}
    group by b.attempt_id, t.id`;
  const byAttempt = new Map(briefings.map((briefing) => [briefing.attempt_id, briefing]));
  return history.map((entry) => {
    const originalBriefing = byAttempt.get(entry.id);
    return originalBriefing ? { ...entry, title: originalBriefing.title, originalBriefing } : entry;
  });
}

async function ownHistory(tx: TransactionSql) {
  return attachOriginalBriefings(tx, await tx<AssessmentHistoryEntry[]>`select * from assessment_own_history()`);
}

export function assessmentHistory(actor: AssessmentActor) {
  return withUser(actor.id, actor.role, ownHistory);
}

function staffAssessmentHistory(tx: TransactionSql, candidateId: string) {
  return tx<AssessmentHistoryEntry[]>`
    select a.id, t.title, a.state, coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id::text, 'kind', e.kind, 'note', e.note, 'work_url', e.work_url, 'created_at', e.created_at
    ) order by e.id desc) filter (where e.id is not null), '[]'::jsonb) as events
      from assessment_attempt a
      join assessment_task t on t.id = a.task_id
      left join assessment_event e on e.attempt_id = a.id
     where a.candidate_id = ${candidateId}
     group by a.id, t.title order by a.claimed_at desc`;
}

export async function assessmentWorkspace(actor: AssessmentActor) {
  return withUser(actor.id, actor.role, async (tx) => {
    const [attempt] = await tx<AssessmentAttempt[]>`
      select id, task_id, state from assessment_attempt where candidate_id = ${actor.id} and state <> 'released'`;
    const cards = await publishedCards(tx);
    const history = await ownHistory(tx);
    const [reviewer] = await tx<{ name: string | null; email: string | null }[]>`select * from assessment_candidate_reviewer()`;
    return { cards, attempt: attempt ?? null, history, reviewer };
  });
}

function publishedCards(tx: TransactionSql, taskId?: string) {
  return tx<AssessmentCard[]>`
    select t.id, t.title, t.instructions, t.archived_at,
      coalesce(jsonb_agg(jsonb_build_object(
        'id', f.id, 'filename', f.filename, 'size_bytes', f.size_bytes, 'content_type', f.content_type
      ) order by f.position) filter (where f.id is not null), '[]'::jsonb) as files
      from assessment_task t left join assessment_attachment f on f.task_id = t.id
     where t.published_at is not null and t.replaces_task_id is null
       ${taskId ? tx`and t.id::text = ${taskId}` : tx``}
     group by t.id order by t.published_at desc, t.id`;
}

export function assessmentReviewers(actor: AssessmentActor) {
  if (!isAdmin(actor.role)) return [];
  return withUser(actor.id, actor.role, (tx) => tx<{ id: string; label: string }[]>`
    select id, coalesce(name, email) as label from app_user
     where active and email is not null and role in ('lead', 'cto', 'founder')
     order by coalesce(name, email)`);
}

export function assessmentTaskLibrary(actor: AssessmentActor, taskId?: string, draftId?: string) {
  return withUser(actor.id, actor.role, async (tx) => {
    const drafts = await tx<{ id: string; title: string; canResume: boolean; replaces_task_id: string | null }[]>`
      select id, title, created_by = ${actor.id} as "canResume", replaces_task_id
      from assessment_task where published_at is null order by created_at desc`;
    if (draftId) {
      const draft = drafts.find((row) => row.id === draftId);
      return { tasks: [], drafts, draft: draft?.canResume ? draft : undefined, canManage: false, canEdit: false };
    }
    if (taskId) {
      const tasks = await publishedCards(tx, taskId);
      if (tasks.length) {
        const [owner] = await tx<Pick<AssessmentCandidate, "id" | "email">[]>`
          select c.id, c.email
            from assessment_attempt a join assessment_candidate c on c.id = a.candidate_id
           where a.task_id = ${tasks[0].id} and a.state <> 'released'`;
        const [info] = await tx<{ canManage: boolean; canEdit: boolean }[]>`
          select assessment_manages_task(created_by) as "canManage",
                 assessment_task_can_edit(id) as "canEdit" from assessment_task where id = ${taskId}`;
        return { tasks, owner, drafts, ...info };
      }
    }
    return { tasks: await publishedCards(tx), owner: undefined, drafts, canManage: false, canEdit: false };
  });
}

export function assessmentCandidateDirectory(actor: AssessmentActor, candidateId?: string) {
  return withUser(actor.id, actor.role, async (tx) => {
    const candidates = await tx<AssessmentCandidate[]>`
      select c.id, c.email, c.github_login, c.state, c.lead_id, c.google_identity_sub is null as email_editable,
             coalesce(lead.name, lead.email) as lead_label,
             a.id as attempt_id, a.task_id, t.title as task_title, a.state as attempt_state,
             case a.state when 'submitted' then latest.submitted_at when 'approved' then latest.approved_at
               else coalesce(a.claimed_at, c.created_at) end as waiting_since,
             s.work_url, s.note as submission_note, s.id as submission_id, r.note as review_note
        from assessment_candidate c
        join app_user lead on lead.id = c.lead_id
        left join assessment_attempt a on a.candidate_id = c.id and a.state <> 'released'
        left join assessment_task t on t.id = a.task_id
        left join lateral (
          select max(e.created_at) filter (where e.kind = 'submitted') as submitted_at,
                 max(e.created_at) filter (where e.kind = 'approved') as approved_at
          from assessment_event e where e.attempt_id = a.id and a.state in ('submitted', 'approved')
        ) latest on true
        left join lateral (
          select e.id::text, e.work_url, e.note from assessment_event e where e.attempt_id = a.id and e.kind = 'submitted'
             and c.id::text = ${candidateId ?? null}
           order by e.id desc limit 1
        ) s on true
        left join lateral (
          select note from assessment_event where attempt_id = a.id and kind = 'changes_requested'
             and c.id::text = ${candidateId ?? null}
           order by id desc limit 1
        ) r on true
       order by (a.state = 'submitted') desc nulls last, c.created_at desc`;
    const candidate = candidateId && candidates.find((person) => person.id === candidateId);
    if (!candidate) return { candidates, detail: null };
    const task = candidate.task_id ? (await publishedCards(tx, candidate.task_id))[0] : undefined;
    const history = await attachOriginalBriefings(tx, await staffAssessmentHistory(tx, candidate.id));
    const changes = await tx<{ id: string; operation: string; created_at: string; actor: string | null }[]>`
      select h.id::text, h.operation, h.created_at, coalesce(u.name, u.email) as actor
      from assessment_registration_change h left join app_user u on u.id = h.actor_id
      where h.candidate_id = ${candidate.id} order by h.id desc limit 20`;
    return { candidates, detail: { candidate, task, history, changes } };
  });
}

import type { TransactionSql } from "postgres";
import { withUser } from "@/lib/db";
import { isAdmin } from "./roles";
import type { AssessmentActor, AssessmentAttempt, AssessmentCandidate, AssessmentCard, AssessmentHistoryEntry } from "./assessment-model";

function ownHistory(tx: TransactionSql) {
  return tx<AssessmentHistoryEntry[]>`select * from assessment_own_history()`;
}

export function assessmentHistory(actor: AssessmentActor) {
  return withUser(actor.id, actor.role, ownHistory);
}

function releasedAssessmentHistory(tx: TransactionSql, candidateId: string) {
  return tx<AssessmentHistoryEntry[]>`
    select a.id, t.title, a.state, coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id::text, 'kind', e.kind, 'note', e.note, 'work_url', e.work_url
    ) order by e.id desc) filter (where e.id is not null), '[]'::jsonb) as events
      from assessment_attempt a
      join assessment_task t on t.id = a.task_id
      left join assessment_event e on e.attempt_id = a.id
     where a.candidate_id = ${candidateId} and a.state = 'released'
     group by a.id, t.title order by a.claimed_at desc`;
}

export async function assessmentWorkspace(actor: AssessmentActor) {
  return withUser(actor.id, actor.role, async (tx) => {
    const [attempt] = await tx<AssessmentAttempt[]>`
      select id, task_id, state from assessment_attempt where candidate_id = ${actor.id} and state <> 'released'`;
    const cards = await publishedCards(tx);
    const history = await ownHistory(tx);
    return { cards, attempt: attempt ?? null, history };
  });
}

function publishedCards(tx: TransactionSql, taskId?: string) {
  return tx<AssessmentCard[]>`
    select t.id, t.title, t.instructions,
      coalesce(jsonb_agg(jsonb_build_object(
        'id', f.id, 'filename', f.filename, 'size_bytes', f.size_bytes, 'content_type', f.content_type
      ) order by f.position) filter (where f.id is not null), '[]'::jsonb) as files
      from assessment_task t left join assessment_attachment f on f.task_id = t.id
     where t.published_at is not null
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

export function assessmentTaskLibrary(actor: AssessmentActor, taskId?: string) {
  return withUser(actor.id, actor.role, async (tx) => {
    if (taskId) {
      const tasks = await publishedCards(tx, taskId);
      if (tasks.length) {
        const [owner] = await tx<Pick<AssessmentCandidate, "id" | "email">[]>`
          select c.id, c.email
            from assessment_attempt a join assessment_candidate c on c.id = a.candidate_id
           where a.task_id = ${tasks[0].id} and a.state <> 'released'`;
        return { tasks, owner };
      }
    }
    return { tasks: await publishedCards(tx), owner: undefined };
  });
}

export function assessmentCandidateDirectory(actor: AssessmentActor, candidateId?: string) {
  return withUser(actor.id, actor.role, async (tx) => {
    const candidates = await tx<AssessmentCandidate[]>`
      select c.id, c.email, c.github_login, c.state, coalesce(lead.name, lead.email) as lead_label,
             a.id as attempt_id, a.task_id, t.title as task_title, a.state as attempt_state,
             s.work_url, s.note as submission_note, s.id as submission_id, r.note as review_note
        from assessment_candidate c
        join app_user lead on lead.id = c.lead_id
        left join assessment_attempt a on a.candidate_id = c.id and a.state <> 'released'
        left join assessment_task t on t.id = a.task_id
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
    const releasedHistory = await releasedAssessmentHistory(tx, candidate.id);
    return { candidates, detail: { candidate, task, releasedHistory } };
  });
}

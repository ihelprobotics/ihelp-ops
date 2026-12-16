import type { TransactionSql } from "postgres";
import { withUser } from "@/lib/db";
import { isAdmin } from "./roles";
import {
  AssessmentError, assessmentUuid, assessmentText, assessmentWorkLink,
  assessmentEmail, assessmentGitHub, type AssessmentActor, type AttemptState,
} from "./assessment-model";

type Attempt = { id: string; candidate_id: string; task_id: string; state: AttemptState };

async function lock(tx: TransactionSql, key: string) {
  await tx`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}

async function findAttempt(tx: TransactionSql, id: string): Promise<Attempt> {
  const [attempt] = await tx<Attempt[]>`
    select id, candidate_id, task_id, state from assessment_attempt where id = ${id}`;
  if (!attempt) throw new AssessmentError("This assessment attempt is unavailable to you.", 404);
  return attempt;
}

async function changeAttempt(tx: TransactionSql, id: string, from: AttemptState, to: AttemptState) {
  const [updated] = await tx`
    update assessment_attempt set state = ${to} where id = ${id} and state = ${from} returning id`;
  if (!updated) throw new AssessmentError("This assessment changed. Refresh the page and try again.", 409);
}

async function record(tx: TransactionSql, actor: AssessmentActor, id: string, kind: string,
  note: string | null = null, workUrl: string | null = null) {
  await tx`
    insert into assessment_event (attempt_id, actor_id, kind, note, work_url)
    values (${id}, ${actor.id}, ${kind}, ${note}, ${workUrl})`;
}

export async function inviteCandidate(actor: AssessmentActor, body: Record<string, unknown>) {
  const email = assessmentEmail(body.email);
  const login = assessmentGitHub(body.githubLogin);
  const leadId = isAdmin(actor.role) && body.leadId ? assessmentUuid(body.leadId, "assigned lead") : actor.id;
  await withUser(actor.id, actor.role, async (tx) => {
    await lock(tx, email);
    const [member] = await tx`select id from app_user where lower(email) = ${email}`;
    if (member) throw new AssessmentError("A dashboard account already uses that email.", 409);
    await lock(tx, `assessment:github:${login.toLowerCase()}`);
    const [conflict] = await tx<{ used: boolean }[]>`select assessment_github_conflict(${login}) as used`;
    if (conflict.used) throw new AssessmentError("That GitHub username is already linked to a dashboard account or active invitation.", 409);
    const [lead] = await tx`
      select id from app_user where id = ${leadId} and active and role in ('lead', 'cto', 'founder')`;
    if (!lead) throw new AssessmentError("Select an active lead, CTO, or founder.");
    await tx`
      insert into assessment_candidate (email, github_login, lead_id, invited_by)
      values (${email}, ${login}, ${leadId}, ${actor.id})`;
  });
}

export async function preapproveMember(actor: AssessmentActor, body: Record<string, unknown>) {
  if (!isAdmin(actor.role)) throw new AssessmentError("Member pre-approval requires CTO or founder access.", 403);
  const email = assessmentEmail(body.email);
  await withUser(actor.id, actor.role, (tx) => tx`select assessment_preapprove_member(${email})`);
}

export async function updateCandidateGitHub(actor: AssessmentActor, body: Record<string, unknown>) {
  const id = assessmentUuid(body.candidateId, "candidate");
  const login = assessmentGitHub(body.githubLogin);
  await withUser(actor.id, actor.role, async (tx) => {
    await lock(tx, id);
    await lock(tx, `assessment:github:${login.toLowerCase()}`);
    const [conflict] = await tx<{ used: boolean }[]>`select assessment_github_conflict(${login}, ${id}) as used`;
    if (conflict.used) throw new AssessmentError("That GitHub username is already linked to another account or invitation.", 409);
    const [candidate] = await tx`
      update assessment_candidate set github_login = ${login}
       where id = ${id} and state = 'invited' returning id`;
    if (!candidate) throw new AssessmentError("This candidate is unavailable for changes.", 404);
  });
}

export async function changeCandidateRegistration(
  actor: AssessmentActor, operation: "email" | "reviewer" | "reopened", body: Record<string, unknown>,
) {
  const id = assessmentUuid(body.candidateId, "candidate");
  const value = operation === "email" ? assessmentEmail(body.email)
    : operation === "reviewer" ? assessmentUuid(body.leadId, "reviewer") : "";
  await withUser(actor.id, actor.role, (tx) => tx`select assessment_change_registration(${id}, ${operation}, ${value})`);
}

export async function claimAssessment(actor: AssessmentActor, rawTask: unknown) {
  const taskId = assessmentUuid(rawTask, "task");
  return withUser(actor.id, actor.role, async (tx) => {
    await lock(tx, actor.id);
    await lock(tx, taskId);
    const [owned] = await tx<Attempt[]>`
      select id, task_id from assessment_attempt where candidate_id = ${actor.id} and state <> 'released'`;
    if (owned?.task_id === taskId) return;
    if (owned) throw new AssessmentError("You already have an assessment task.", 409);
    const [attempt] = await tx<Attempt[]>`
      insert into assessment_attempt (candidate_id, task_id)
      select ${actor.id}, id from assessment_task where id = ${taskId} and published_at is not null
        and archived_at is null and replaces_task_id is null
      on conflict do nothing returning id`;
    if (!attempt) throw new AssessmentError("That task is no longer available. Refresh to choose another task.", 409);
    await record(tx, actor, attempt.id, "claimed");
  });
}

export async function submitAssessment(actor: AssessmentActor, body: Record<string, unknown>) {
  const id = assessmentUuid(body.attemptId, "assessment attempt");
  const link = assessmentWorkLink(body.workUrl);
  const note = assessmentText(body.note, "a submission note", 4000, true);
  await withUser(actor.id, actor.role, async (tx) => {
    await lock(tx, actor.id);
    const attempt = await findAttempt(tx, id);
    if (attempt.state !== "claimed" && attempt.state !== "changes_requested") {
      throw new AssessmentError("You can submit claimed tasks and tasks returned for changes.", 409);
    }
    await changeAttempt(tx, id, attempt.state, "submitted");
    await record(tx, actor, id, "submitted", note || null, link);
  });
}

export async function reviewAssessment(actor: AssessmentActor, body: Record<string, unknown>) {
  const id = assessmentUuid(body.attemptId, "assessment attempt");
  const submissionId = assessmentText(body.submissionId, "a submission to review", 19);
  const decision = body.decision;
  if (decision !== "approved" && decision !== "changes_requested") {
    throw new AssessmentError("Choose Approve assessment or Request changes.");
  }
  const note = assessmentText(body.note, "review feedback", 4000, decision === "approved");
  await withUser(actor.id, actor.role, async (tx) => {
    const { candidate_id: candidateId } = await findAttempt(tx, id);
    await lock(tx, candidateId);
    const attempt = await findAttempt(tx, id);
    if (attempt.state !== "submitted") {
      throw new AssessmentError("Review is available once the candidate submits work.", 409);
    }
    const [submission] = await tx<{ id: string }[]>`
      select id::text from assessment_event where attempt_id = ${id} and kind = 'submitted' order by assessment_event.id desc limit 1`;
    if (submission?.id !== submissionId) {
      throw new AssessmentError("The candidate submitted a newer revision. Refresh and review that submission.", 409);
    }
    await changeAttempt(tx, id, "submitted", decision);
    await record(tx, actor, id, decision, note || null);
  });
}

async function release(tx: TransactionSql, actor: AssessmentActor, attempt: Attempt) {
  await lock(tx, attempt.task_id);
  if (attempt.state === "released") return;
  if (attempt.state === "approved") throw new AssessmentError("An approved task stays on record.", 409);
  await changeAttempt(tx, attempt.id, attempt.state, "released");
  await record(tx, actor, attempt.id, "released");
}

export async function releaseAssessment(actor: AssessmentActor, rawAttempt: unknown) {
  const id = assessmentUuid(rawAttempt, "assessment attempt");
  await withUser(actor.id, actor.role, async (tx) => {
    const { candidate_id: candidateId } = await findAttempt(tx, id);
    await lock(tx, candidateId);
    await release(tx, actor, await findAttempt(tx, id));
  });
}

export async function confirmInternship(actor: AssessmentActor, body: Record<string, unknown>) {
  const id = assessmentUuid(body.candidateId, "candidate");
  if (body.githubChecked !== true) throw new AssessmentError("Check the candidate’s GitHub username before confirming.");
  const checkedLogin = assessmentGitHub(body.githubLogin);
  await withUser(actor.id, actor.role, (tx) => tx`select assessment_confirm_internship(${id}, ${checkedLogin})`);
}

export async function closeCandidacy(actor: AssessmentActor, body: Record<string, unknown>) {
  const id = assessmentUuid(body.candidateId, "candidate");
  const state = body.decision;
  if (state !== "withdrawn" && state !== "declined") throw new AssessmentError("Choose Withdrawn or Declined.");
  if (body.outcomeShared !== true) throw new AssessmentError("Share the outcome and feedback with the candidate first.");
  await withUser(actor.id, actor.role, async (tx) => {
    await lock(tx, id);
    const [candidate] = await tx`select state from assessment_candidate where id = ${id}`;
    if (!candidate) throw new AssessmentError("This candidate is unavailable to you.", 404);
    if (candidate.state === state) return;
    if (candidate.state !== "invited") throw new AssessmentError("This candidacy already has a final decision.", 409);
    const [attempt] = await tx<Attempt[]>`
      select id, task_id, state, candidate_id from assessment_attempt
       where candidate_id = ${id} and state in ('claimed','submitted','changes_requested')`;
    if (attempt) await release(tx, actor, attempt);
    const [updated] = await tx`
      update assessment_candidate set state = ${state}, decided_by = ${actor.id}, decided_at = now()
       where id = ${id} and state = 'invited' returning id`;
    if (!updated) throw new AssessmentError("This candidacy changed. Refresh the page and try again.", 409);
  });
}

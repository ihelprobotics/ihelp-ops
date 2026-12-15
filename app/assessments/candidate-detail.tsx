import Link from "next/link";
import { AssessmentAction, CopyInvitationLink } from "@/app/assessment/assessment-action";
import { AssessmentAttachments } from "@/app/assessment/assessment-card";
import AssessmentHistory from "@/app/assessment/assessment-history";
import type { AssessmentCandidate, AssessmentCard, AssessmentHistoryEntry } from "@/app/lib/assessment-model";
import { CandidateStatus, candidateStage } from "./directory";

function CandidateDecision({ candidate }: { candidate: AssessmentCandidate }) {
  const { id, attempt_id, attempt_state, submission_id, github_login } = candidate;
  if (candidate.state === "invited" && attempt_state === "submitted" && attempt_id && submission_id) {
    return (
      <>
        <h3>Review submission</h3>
        <p className="staff-muted">Open the work, then approve the assessment or return it for changes.</p>
        <AssessmentAction key={submission_id} action="review"
          values={{ attemptId: attempt_id, submissionId: submission_id }} label="Save review" success="Review saved.">
          <fieldset className="staff-options">
            <legend>Decision</legend>
            <label><input type="radio" name="decision" value="approved" required />Approve assessment</label>
            <label><input type="radio" name="decision" value="changes_requested" />Request changes</label>
          </fieldset>
          <label>Feedback<textarea name="note" rows={4} maxLength={4000} aria-describedby="review-feedback" /></label>
          <small id="review-feedback" className="staff-muted">Required when requesting changes.</small>
        </AssessmentAction>
      </>
    );
  }
  if (candidate.state === "invited" && attempt_state === "approved") {
    return (
      <>
        <h3>Confirm internship</h3>
        <p>The assessment is approved. Confirmation gives the candidate standard dashboard access at Week 1.</p>
        <AssessmentAction key={github_login} action="confirm" values={{ candidateId: id, githubLogin: github_login }}
          label="Confirm internship" success="Internship confirmed.">
          <label className="check">
            <input name="githubChecked" type="checkbox" required />
            <span>I verified the GitHub username <strong>@{github_login}</strong>.</span>
          </label>
        </AssessmentAction>
      </>
    );
  }
  const stage = candidateStage(candidate);
  return (
    <>
      <h3>{stage === "invited" ? "Send the sign-in link" : "Next step"}</h3>
      {stage === "invited" ? (
        <><p>Share this link with the candidate so they can open the Assessment Workspace.</p><CopyInvitationLink /></>
      ) : (
        <p>{{
          claimed: "The candidate is working on the task. Their submission will appear here.",
          submitted: "The submitted work will appear here when it is available.",
          changes_requested: "The candidate can revise their work and submit it again.",
          approved: "The candidate is ready for internship confirmation.",
          released: "The candidate can claim an available task.",
          confirmed: "This candidate has standard dashboard access.",
          declined: "This candidate’s assessment access has ended.",
          withdrawn: "This candidate withdrew from the assessment.",
        }[stage]}</p>
      )}
    </>
  );
}

export default function CandidateDetail({ candidate, task, history, changes, reviewers, backHref, backLabel }: {
  candidate: AssessmentCandidate;
  task?: AssessmentCard;
  history: AssessmentHistoryEntry[];
  changes: { id: string; operation: string; created_at: string; actor: string | null }[];
  reviewers: { id: string; label: string }[];
  backHref: string;
  backLabel: string;
}) {
  const { id, email, github_login: login, attempt_id: attempt, attempt_state: state } = candidate;
  const open = candidate.state === "invited";
  return (
    <section aria-labelledby="candidate-name" className="staff-candidate-detail">
      <Link className="staff-back" href={backHref}>← {backLabel}</Link>
      <header className="staff-record-heading">
        <div><h2 id="candidate-name">{email}</h2><p>Candidate record</p></div>
        <CandidateStatus candidate={candidate} />
      </header>

      <div className="staff-detail-grid">
        <div className="staff-stack">
          <section className="staff-panel staff-inner" aria-label="Candidate details">
            <h3>Candidate details</h3>
            <dl className="staff-facts">
              <div><dt>GitHub username</dt><dd><a href={`https://github.com/${login}`} target="_blank" rel="noreferrer">@{login}</a></dd></div>
              <div><dt>Assigned reviewer</dt><dd>{candidate.lead_label ?? "Unassigned"}</dd></div>
            </dl>
          </section>
          <section className="staff-panel staff-inner" aria-label="Assessment and submission">
            <h3>Assessment and submission</h3>
            <p className="staff-assessment-title">{candidate.task_title ?? "No active assessment task"}</p>
            {candidate.work_url && <a className="staff-button" href={candidate.work_url} target="_blank" rel="noreferrer">Open submission ↗</a>}
            {candidate.submission_note && (
              <div className="staff-note"><strong>Candidate note</strong><p className="description">{candidate.submission_note}</p></div>
            )}
            {candidate.review_note && (
              <div className="staff-note"><strong>Latest revision feedback</strong><p className="description">{candidate.review_note}</p></div>
            )}
            {task && (
              <details className="staff-disclosure staff-divider">
                <summary>Task brief and files</summary>
                <p className="description">{task.instructions}</p>
                <AssessmentAttachments files={task.files} />
              </details>
            )}
          </section>
          {history.length > 0 && (
            <div className="staff-panel staff-inner staff-disclosure">
              <AssessmentHistory entries={history} />
            </div>
          )}
          {!!changes.length && <section className="staff-panel staff-inner">
            <h3>Invitation changes</h3>
            <ul>{changes.map((change) => (
              <li key={change.id}>
                {{ email: "Email corrected", reviewer: "Reviewer reassigned", reopened: "Invitation reopened" }[change.operation]}
                {change.actor && ` by ${change.actor}`} · <time dateTime={change.created_at}>{new Date(change.created_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</time>
              </li>
            ))}</ul>
          </section>}
        </div>
        <aside className="staff-stack" aria-label="Candidate actions">
          <section className="staff-panel staff-inner staff-decision"><CandidateDecision candidate={candidate} /></section>
          {open && (
            <section className="staff-panel staff-inner" aria-label="Other actions">
              <h3>Other actions</h3>
              {candidate.email_editable && <details className="staff-disclosure">
                <summary>Correct Google email</summary>
                <AssessmentAction action="correctEmail" values={{ candidateId: id }} secondary
                  label="Save email" success="Invitation email corrected.">
                  <label>Google email<input name="email" type="email" defaultValue={email} maxLength={254} required /></label>
                </AssessmentAction>
              </details>}
              {!!reviewers.length && <details className="staff-disclosure">
                <summary>Reassign reviewer</summary>
                <AssessmentAction action="reassignReviewer" values={{ candidateId: id }} secondary
                  label="Save reviewer" success="Reviewer reassigned.">
                  <label>Assigned reviewer<select name="leadId" defaultValue={candidate.lead_id} required>
                    {reviewers.map((reviewer) => <option key={reviewer.id} value={reviewer.id}>{reviewer.label}</option>)}
                  </select></label>
                </AssessmentAction>
              </details>}
              <details className="staff-disclosure">
                <summary>Edit GitHub username</summary>
                <AssessmentAction action="updateGitHub" values={{ candidateId: id }} secondary
                  label="Save username" success="GitHub username updated.">
                  <label>Personal GitHub username<input name="githubLogin" defaultValue={login} maxLength={39} required /></label>
                </AssessmentAction>
              </details>
              {attempt && state !== "approved" && (
                <details className="staff-disclosure staff-divider">
                  <summary>Release task</summary>
                  <p className="staff-muted">Use this if the candidate has given up the task. Non-archived tasks return to the available list.</p>
                  <AssessmentAction action="release" values={{ attemptId: attempt }} secondary
                    label="Release task" success="Task claim released." />
                </details>
              )}
              <details className="staff-disclosure staff-divider">
                <summary>End candidate access</summary>
                <p className="staff-muted">Use this when the internship is declined or the candidate withdraws. Share the outcome and any feedback with the candidate before recording it here. This ends their sign-in access.</p>
                <AssessmentAction action="close" values={{ candidateId: id }} danger
                  label="End access" success="Assessment access ended.">
                  <label>Outcome
                    <select name="decision" defaultValue="" required>
                      <option value="" disabled>Choose an outcome</option>
                      <option value="declined">Internship declined</option>
                      <option value="withdrawn">Candidate withdrew</option>
                    </select>
                  </label>
                  <label className="check"><input name="outcomeShared" type="checkbox" required /><span>I shared the outcome and feedback with the candidate.</span></label>
                </AssessmentAction>
              </details>
            </section>
          )}
          {(candidate.state === "declined" || candidate.state === "withdrawn") && state !== "approved" && (
            <section className="staff-panel staff-inner">
              <AssessmentAction action="reopenInvitation" values={{ candidateId: id }} secondary
                label="Reopen invitation" success="Invitation reopened." />
            </section>
          )}
        </aside>
      </div>
    </section>
  );
}

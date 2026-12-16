import { redirect } from "next/navigation";
import Link from "next/link";
import { requirePortalSession } from "@/app/lib/page-session";
import PortalHeader from "@/app/ui/portal-header";
import { assessmentCandidateActor } from "@/app/lib/assessment-actors";
import { assessmentHistory, assessmentWorkspace } from "@/app/lib/assessment-data";
import { ASSESSMENT_CSS } from "./assessment-css";
import { AssessmentAction } from "./assessment-action";
import AssessmentTaskCard from "./assessment-card";
import AssessmentHistory from "./assessment-history";

export const metadata = { title: "Assessment workspace | iHelp Ops" };
export const dynamic = "force-dynamic";

const STATUS = {
  claimed: "In progress",
  submitted: "Waiting for review",
  changes_requested: "Changes requested",
  approved: "Assessment approved · Internship confirmation pending",
  released: "Released",
};

const NEXT_STEP = {
  claimed: "Read the briefing and submit a link to your work when it is ready.",
  submitted: "Your reviewer has your submission. Check back here for feedback or a decision.",
  changes_requested: "Read the reviewer’s feedback, make the changes, and resubmit your work.",
  approved: "Your assessment passed. Wait for your reviewer to confirm the internship.",
  released: "Choose another task when one is available.",
};

export default async function AssessmentPage() {
  const session = await requirePortalSession(true);
  if (session.user.access === "dashboard") {
    if (!session.user.id || !session.user.role) redirect("/");
    const history = await assessmentHistory({ id: session.user.id, role: session.user.role });
    if (!history.length) redirect("/");
    return (
      <main className="wrap assessment">
        <PortalHeader email={session.user.email} role={session.user.role ?? ""} title="Internship confirmed"
          actions={<Link className="portal-back" href="/">Open dashboard →</Link>} />
        <AssessmentHistory entries={history} />
        <style dangerouslySetInnerHTML={{ __html: ASSESSMENT_CSS }} />
      </main>
    );
  }
  const { cards, attempt, history, reviewer } = await assessmentWorkspace(assessmentCandidateActor(session));
  const current = cards.find((card) => card.id === attempt?.task_id);
  const available = cards.filter((card) => card.id !== current?.id);
  const currentHistory = history.find((entry) => entry.id === attempt?.id);
  const events = currentHistory?.events;
  const incompleteAssessment = attempt && (!current || !events?.length);
  const submitted = events?.find((event) => event.kind === "submitted");
  const feedback = events?.find((event) => event.kind === "changes_requested");
  const approval = events?.find((event) => event.kind === "approved");

  return (
    <main className="wrap assessment">
      <PortalHeader email={session.user.email} role="assessment_candidate" title="Assessment workspace" />
      {!incompleteAssessment && <section className="candidate-next" aria-labelledby="candidate-next-heading">
        <h2 id="candidate-next-heading">Your next step</h2>
        <p>{attempt ? NEXT_STEP[attempt.state] : available.length
          ? "Choose an available task below and claim it to get started."
          : "Ask your reviewer when new tasks will be available."}</p>
        {reviewer?.email && <a href={`mailto:${reviewer.email}`}>Contact {reviewer.name || reviewer.email}</a>}
      </section>}

      {incompleteAssessment && (
        <p className="notice" role="alert">
          Your current assessment could not be loaded. Refresh the page and contact your reviewer if the problem continues.
        </p>
      )}
      {attempt && current && !incompleteAssessment && (
        <section aria-label="Your assessment">
          <h2>Your assessment</h2>
          {currentHistory?.originalBriefing && <p className="notice" role="status">
            Staff updated the task briefing. Your original briefing is saved in <a href="#assessment-history">Assessment history</a>.
          </p>}
          <AssessmentTaskCard card={current}>
                <div className="action-divider">
                  <p className="status">{STATUS[attempt.state]}</p>
                  {submitted?.work_url && <p><a href={submitted.work_url} rel="noreferrer" target="_blank">Open your submitted work</a>
                    {submitted.created_at && <> · Submitted <time dateTime={submitted.created_at}>{new Date(submitted.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</time></>}
                  </p>}
                  {submitted?.note && <p className="description">{submitted.note}</p>}
                  {feedback?.note && (attempt.state === "changes_requested" || attempt.state === "submitted") && (
                    <p className="notice description">{feedback.note}</p>
                  )}
                  {attempt.state === "approved" && approval?.note && <p className="notice description">{approval.note}</p>}
                  {(attempt.state === "claimed" || attempt.state === "changes_requested") && (
                    <AssessmentAction action="submit" values={{ attemptId: attempt.id }}
                      label={attempt.state === "changes_requested" ? "Resubmit work" : "Submit work"} success="Submitted for review.">
                      <label>Submission URL
                        <input name="workUrl" type="url" maxLength={2048}
                          placeholder="https://github.com/owner/repo/pull/123" aria-describedby="submission-url-help" required />
                      </label>
                      <p id="submission-url-help" className="sub">Paste a GitHub pull request, repository, or shared document URL.</p>
                      <label>Note (optional)<textarea name="note" rows={3} maxLength={4000} /></label>
                    </AssessmentAction>
                  )}
                </div>
          </AssessmentTaskCard>
        </section>
      )}
      {!incompleteAssessment && attempt?.state !== "approved" && (
        <section aria-label="Available tasks">
          <h2>Available tasks</h2>
          {!available.length && <p className="notice">No tasks are available. Ask your inviter when new tasks will be published.</p>}
          <div className="grid">
            {available.map((card) => (
              <AssessmentTaskCard key={card.id} card={card}>
                {!attempt && <AssessmentAction action="claim" values={{ taskId: card.id }} label="Claim task" success="Task claimed." />}
              </AssessmentTaskCard>
            ))}
          </div>
        </section>
      )}
      <div id="assessment-history"><AssessmentHistory entries={history} /></div>
      <style dangerouslySetInnerHTML={{ __html: ASSESSMENT_CSS }} />
    </main>
  );
}

import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";
import AccountMenu from "@/app/ui/account-menu";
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

export default async function AssessmentPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.access === "dashboard") {
    if (!session.user.id || !session.user.role) redirect("/");
    const history = await assessmentHistory({ id: session.user.id, role: session.user.role });
    if (!history.length) redirect("/");
    return (
      <main className="wrap assessment">
        <header className="top"><div><h1>Internship confirmed</h1><p className="sub">{session.user.email}</p></div>
          <Link href="/">Open dashboard</Link>
          <AccountMenu email={session.user.email} role={session.user.role} />
        </header>
        <AssessmentHistory entries={history} />
        <style dangerouslySetInnerHTML={{ __html: ASSESSMENT_CSS }} />
      </main>
    );
  }
  const { cards, attempt, history, reviewer } = await assessmentWorkspace(assessmentCandidateActor(session));
  const current = cards.find((card) => card.id === attempt?.task_id);
  const available = cards.filter((card) => card.id !== current?.id);
  const events = history.find((entry) => entry.id === attempt?.id)?.events;
  const incompleteAssessment = attempt && (!current || !events?.length);
  const submitted = events?.find((event) => event.kind === "submitted");
  const feedback = events?.find((event) => event.kind === "changes_requested");
  const approval = events?.find((event) => event.kind === "approved");

  return (
    <main className="wrap assessment">
      <header className="top">
        <div><h1>Assessment workspace</h1><p className="sub">{session.user.email}</p></div>
        <AccountMenu email={session.user.email} role="assessment_candidate" />
      </header>
      {reviewer?.email && <p className="sub">Your reviewer is <a href={`mailto:${reviewer.email}`}>{reviewer.name || reviewer.email}</a>.</p>}

      {incompleteAssessment && (
        <p className="notice" role="alert">
          Your current assessment could not be loaded. Refresh the page and contact your reviewer if the problem continues.
        </p>
      )}
      {attempt && current && !incompleteAssessment && (
        <section aria-label="Your assessment">
          <h2>Your assessment</h2>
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
      <AssessmentHistory entries={history} />
      <style dangerouslySetInnerHTML={{ __html: ASSESSMENT_CSS }} />
    </main>
  );
}

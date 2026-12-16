import Link from "next/link";
import { Suspense } from "react";
import { requireDashboardSession } from "@/app/lib/page-session";
import { assessmentStaffActor } from "@/app/lib/assessment-actors";
import { assessmentCandidateDirectory, assessmentReviewers, assessmentTaskLibrary } from "@/app/lib/assessment-data";
import type { AssessmentActor } from "@/app/lib/assessment-model";
import { canManageAssessments, isAdmin } from "@/app/lib/roles";
import PortalHeader from "@/app/ui/portal-header";
import { STAFF_ASSESSMENT_CSS } from "./staff-css";
import CandidateDirectory, { assessmentHref, candidateDirectory, candidateStage, type AssessmentQuery } from "./directory";
import CandidateDetail from "./candidate-detail";
import Invitations from "./invitations";
import TaskLibrary from "./task-library";
import SectionError from "./section-error";
import { LoadingIndicator } from "@/app/ui/loading-indicator";

export const metadata = { title: "Manage assessments | iHelp Ops" };
export const dynamic = "force-dynamic";

const SECTIONS = [
  ["candidates", "Candidates"], ["assignments", "Assignments"], ["tasks", "Task library"], ["invitations", "Invitations"],
] as const;

type SectionProps = {
  actor: AssessmentActor;
  section: (typeof SECTIONS)[number][0];
  query: AssessmentQuery;
};

async function AssessmentSection(props: SectionProps) {
  const start = performance.now();
  try {
    return await renderSection(props);
  } finally {
    const elapsed = Math.round(performance.now() - start);
    if (elapsed >= 400) console.info("Slow assessment section", { section: props.section, elapsedMs: elapsed });
  }
}

async function renderSection({ actor, section, query }: SectionProps) {
  if (section === "invitations") {
    const leads = await assessmentReviewers(actor);
    return <Invitations actorId={actor.id} leads={leads} allowPreapproval={isAdmin(actor.role)} />;
  }
  if (section === "tasks") {
    if (query.create === "1") return <TaskLibrary tasks={[]} composing />;
    const library = await assessmentTaskLibrary(actor, query.task, query.draft);
    const revision = query.edit === "1" && library.canEdit ? library.tasks.find((task) => task.id === query.task) : undefined;
    return <TaskLibrary {...library} selectedId={query.task} revision={revision} composing={false} />;
  }

  const { candidates, detail } = await assessmentCandidateDirectory(actor, query.candidate);
  if (query.candidate) {
    const { listQuery } = candidateDirectory(candidates, section, query);
    const backHref = assessmentHref(listQuery);
    if (detail) {
      const reviewers = await assessmentReviewers(actor);
      return <CandidateDetail key={detail.candidate.id} {...detail}
        reviewers={reviewers}
        backHref={backHref} backLabel={section === "assignments" ? "Assignments" : "Candidates"} />;
    }
    return (
      <section className="staff-panel staff-inner">
        <h2>Candidate unavailable</h2>
        <p>This candidate is unavailable to your account. Open your list to see the candidates you can manage.</p>
        <Link href={backHref}>Open candidate list</Link>
      </section>
    );
  }

  const reviewCount = candidates.filter((person) => candidateStage(person) === "submitted").length;
  const confirmCount = candidates.filter((person) => candidateStage(person) === "approved").length;
  return (
    <>
      {section === "candidates" && (
        <div className="staff-queue" aria-label="Pending decisions">
          <Link href={assessmentHref({ filter: "submitted" })}><span>Submissions to review</span><strong>{reviewCount}</strong><span aria-hidden="true">→</span></Link>
          <Link href={assessmentHref({ filter: "approved" })}><span>Internships to confirm</span><strong>{confirmCount}</strong><span aria-hidden="true">→</span></Link>
        </div>
      )}
      <CandidateDirectory candidates={candidates} section={section} query={query} />
    </>
  );
}

export default async function AssessmentManagementPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireDashboardSession();
  if (!canManageAssessments(session.user.role)) return (
    <main className="wrap portal-page">
      <PortalHeader current="board" role={session.user.role} email={session.user.email} title="Assessment access" />
      <p className="notice">Assessments are available to leads, the CTO, and the founder. If you manage assessments, ask an administrator to check your account role.</p>
      <Link href="/">Return to Board</Link>
      <style dangerouslySetInnerHTML={{ __html: STAFF_ASSESSMENT_CSS }} />
    </main>
  );
  const actor = assessmentStaffActor(session);
  const params = await searchParams;
  const query: AssessmentQuery = {};
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") query[key] = value;
  }
  const section = SECTIONS.find(([value]) => value === query.section)?.[0] ?? "candidates";

  return (
    <main className="wrap portal-page assessment staff-assessments">
      <PortalHeader current="assessments" role={actor.role} email={session.user.email} title="Assessments"
        description="Manage candidate work and internship decisions."
        actions={<Link className="staff-button primary" href={assessmentHref({ section: "invitations" })}>Invite candidate</Link>} />
      <nav className="staff-sections" aria-label="Assessment sections">
        {SECTIONS.map(([value, label]) => (
          <Link key={value} aria-current={section === value ? "page" : undefined}
            href={assessmentHref({ section: value === "candidates" ? undefined : value })}>{label}</Link>
        ))}
      </nav>

      <Suspense key={assessmentHref(query)} fallback={<LoadingIndicator label="Loading assessment section…" />}>
        <SectionError key={assessmentHref(query)}>
          <AssessmentSection actor={actor} section={section} query={query} />
        </SectionError>
      </Suspense>
      <style dangerouslySetInnerHTML={{ __html: STAFF_ASSESSMENT_CSS }} />
    </main>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { assessmentStaffActor } from "@/app/lib/assessment-actors";
import { assessmentManagement, releasedAssessmentHistory } from "@/app/lib/assessment-data";
import { canManageAssessments, isAdmin } from "@/app/lib/roles";
import Nav from "@/app/ui/nav";
import { STAFF_ASSESSMENT_CSS } from "./staff-css";
import CandidateDirectory, { assessmentHref, candidateDirectory, candidateStage, type AssessmentQuery } from "./directory";
import CandidateDetail from "./candidate-detail";
import Invitations from "./invitations";
import TaskLibrary from "./task-library";

export const metadata = { title: "Manage assessments | iHelp Ops" };
export const dynamic = "force-dynamic";

const SECTIONS = [
  ["candidates", "Candidates"], ["assignments", "Assignments"], ["tasks", "Task library"], ["invitations", "Invitations"],
] as const;

export default async function AssessmentManagementPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!canManageAssessments(session.user.role ?? "")) redirect("/");
  const actor = assessmentStaffActor(session);
  const params = await searchParams;
  const query: AssessmentQuery = {};
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") query[key] = value;
  }
  const section = SECTIONS.find(([value]) => value === query.section)?.[0] ?? "candidates";
  const { candidates, leads, tasks } = await assessmentManagement(actor);
  const candidateSection = section === "candidates" || section === "assignments";
  const selected = candidateSection ? candidates.find((person) => person.id === query.candidate) : undefined;
  const releasedHistory = selected ? await releasedAssessmentHistory(actor, selected.id) : [];
  const { listQuery } = candidateDirectory(candidates, section, query);
  const reviewCount = candidates.filter((person) => candidateStage(person) === "submitted").length;
  const confirmCount = candidates.filter((person) => candidateStage(person) === "approved").length;

  return (
    <main className="wrap assessment staff-assessments">
      <header className="staff-site-header">
        <span className="staff-wordmark">iHelp Ops</span>
        <Nav current="assessments" role={actor.role} />
      </header>
      <div className="staff-title">
        <div>
          <h1>Assessments</h1>
          <p>Manage candidate work and internship decisions.</p>
        </div>
        <Link className="staff-button primary" href={assessmentHref({ section: "invitations" })}>Invite candidate</Link>
      </div>
      <nav className="staff-sections" aria-label="Assessment sections">
        {SECTIONS.map(([value, label]) => (
          <Link key={value} aria-current={section === value ? "page" : undefined}
            href={assessmentHref({ section: value === "candidates" ? undefined : value })}>{label}</Link>
        ))}
      </nav>

      {candidateSection && (query.candidate ? (
        selected ? (
          <CandidateDetail key={selected.id} candidate={selected} task={tasks.find((task) => task.id === selected.task_id)} releasedHistory={releasedHistory}
            backHref={assessmentHref(listQuery)} backLabel={section === "assignments" ? "Assignments" : "Candidates"} />
        ) : (
          <section className="staff-panel staff-inner">
            <h2>Candidate unavailable</h2>
            <p>This candidate is unavailable to your account. Open your list to see the candidates you can manage.</p>
            <Link href={assessmentHref(listQuery)}>Open candidate list</Link>
          </section>
        )
      ) : (
        <>
          {section === "candidates" && (
            <div className="staff-queue" aria-label="Pending decisions">
              <Link href={assessmentHref({ filter: "submitted" })}><span>Submissions to review</span><strong>{reviewCount}</strong><span aria-hidden="true">→</span></Link>
              <Link href={assessmentHref({ filter: "approved" })}><span>Internships to confirm</span><strong>{confirmCount}</strong><span aria-hidden="true">→</span></Link>
            </div>
          )}
          <CandidateDirectory candidates={candidates} section={section} query={query} />
        </>
      ))}
      {section === "invitations" && <Invitations actorId={actor.id} leads={leads} allowPreapproval={isAdmin(actor.role)} />}
      {section === "tasks" && <TaskLibrary tasks={tasks} candidates={candidates} selectedId={query.task} composing={query.create === "1"} />}
      <style dangerouslySetInnerHTML={{ __html: STAFF_ASSESSMENT_CSS }} />
    </main>
  );
}

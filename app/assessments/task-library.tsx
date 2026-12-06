import Link from "next/link";
import type { AssessmentCandidate, AssessmentCard } from "@/app/lib/assessment-model";
import { AssessmentAttachments } from "@/app/assessment/assessment-card";
import AssessmentPublisher from "@/app/assessment/assessment-publisher";
import { assessmentHref } from "./directory";

export default function TaskLibrary({ tasks, candidates, selectedId, composing }: {
  tasks: AssessmentCard[];
  candidates: AssessmentCandidate[];
  selectedId?: string;
  composing: boolean;
}) {
  const selected = tasks.find((task) => task.id === selectedId);
  const owner = selected && candidates.find((candidate) => candidate.task_id === selected.id);
  const library = assessmentHref({ section: "tasks" });
  if (composing) {
    return (
      <section className="staff-panel staff-inner staff-publisher">
        <Link className="staff-back" href={library}>← Task library</Link>
        <h2>Publish an assessment task</h2>
        <p className="staff-muted">Add the instructions and briefing files candidates need before they choose a task.</p>
        <AssessmentPublisher />
      </section>
    );
  }
  if (selected) {
    return (
      <section className="staff-panel staff-inner">
        <Link className="staff-back" href={library}>← Task library</Link>
        <h2>{selected.title}</h2>
        {owner && <p>Claimed by <Link href={assessmentHref({ candidate: owner.id })}>{owner.email}</Link></p>}
        <p className="description">{selected.instructions}</p>
        <h3>Briefing files</h3>
        <AssessmentAttachments files={selected.files} />
      </section>
    );
  }
  return (
    <section className="staff-panel" aria-labelledby="published-tasks">
      <div className="staff-panel-heading">
        <div><h2 id="published-tasks">Published tasks</h2><p>Open a task to read its instructions and download materials.</p></div>
        <Link className="staff-button primary" href={assessmentHref({ section: "tasks", create: "1" })}>Publish task</Link>
      </div>
      {!tasks.length && <div className="staff-empty">No assessment tasks have been published.</div>}
      <ul className="staff-list" aria-label="Published tasks">
        {tasks.map((task) => (
          <li key={task.id}>
            <Link className="staff-library-row" href={assessmentHref({ section: "tasks", task: task.id })}>
              <strong>{task.title}</strong>
              <span>{task.files.length} {task.files.length === 1 ? "file" : "files"}</span>
              <span className="staff-row-arrow" aria-hidden="true">→</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

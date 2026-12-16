import Link from "next/link";
import type { AssessmentCandidate, AssessmentCard } from "@/app/lib/assessment-model";
import { AssessmentAttachments } from "@/app/assessment/assessment-card";
import { AssessmentAction } from "@/app/assessment/assessment-action";
import AssessmentPublisher from "@/app/assessment/assessment-publisher";
import { assessmentHref } from "./directory";

type Draft = { id: string; title: string; canResume: boolean; replaces_task_id: string | null };

export default function TaskLibrary({ tasks, owner, selectedId, composing, drafts, draft, revision, canManage, canEdit }: {
  tasks: AssessmentCard[];
  owner?: Pick<AssessmentCandidate, "id" | "email">;
  selectedId?: string;
  composing: boolean;
  drafts?: Draft[];
  draft?: Draft;
  revision?: AssessmentCard;
  canManage?: boolean;
  canEdit?: boolean;
}) {
  const selected = tasks.find((task) => task.id === selectedId);
  const library = assessmentHref({ section: "tasks" });
  if (composing || draft || revision) {
    return (
      <section className="staff-panel staff-inner staff-publisher">
        <Link className="staff-back" href={library}>← Task library</Link>
        <h2>{draft ? draft.title : revision ? "Edit assessment task" : "Publish an assessment task"}</h2>
        {revision && <p>Current claimants will see the updated briefing. Their original briefing is kept in Assessment history.</p>}
        <AssessmentPublisher existing={draft} revision={revision} />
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
        {canEdit && <Link className="staff-button" href={assessmentHref({ section: "tasks", task: selected.id, edit: "1" })}>Edit task</Link>}
        {(canManage || selected.archived_at) && <section className="staff-task-actions" aria-labelledby="task-availability">
          <h3 id="task-availability">Task availability</h3>
          {selected.archived_at ? <>
            <p role="status">Archived. Existing claims, submissions and files are kept.</p>
            {canManage && <AssessmentAction action="restoreTask" values={{ taskId: selected.id }}
              label="Restore task" success="Task restored." secondary />}
          </> : <AssessmentAction action="archiveTask" values={{ taskId: selected.id }}
            label="Archive task" success="Task archived. Current claims are retained." secondary>
            <label className="check staff-confirm-archive">
              <input type="checkbox" required />
              <span>Remove this task from future claims</span>
            </label>
          </AssessmentAction>}
        </section>}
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
              <span>{task.archived_at ? "Archived" : `${task.files.length} ${task.files.length === 1 ? "file" : "files"}`}</span>
              <span className="staff-row-arrow" aria-hidden="true">→</span>
            </Link>
          </li>
        ))}
      </ul>
      {!!drafts?.length && <section aria-labelledby="assessment-drafts">
        <h3 id="assessment-drafts">Unfinished drafts</h3>
        {drafts.map((row) => (
          <div className="staff-inner" key={row.id}>
            <strong>{row.title}</strong>{" "}
            {row.canResume && <Link href={assessmentHref({ section: "tasks", draft: row.id })}>Resume draft</Link>}
            <details>
              <summary>Delete draft</summary>
              <AssessmentAction action="deleteDraft" values={{ taskId: row.id }} label="Delete draft" success="Draft deleted." danger>
                <label><input type="checkbox" required /> Permanently delete this unpublished draft and its uploaded files</label>
              </AssessmentAction>
            </details>
          </div>
        ))}
      </section>}
    </section>
  );
}

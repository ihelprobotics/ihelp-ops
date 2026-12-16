import type { AssessmentHistoryEntry } from "@/app/lib/assessment-model";
import { AssessmentAttachments } from "./assessment-card";

const EVENTS = {
  claimed: "Task claimed",
  submitted: "Work submitted",
  changes_requested: "Changes requested",
  approved: "Assessment approved",
  released: "Task released",
};

export default function AssessmentHistory({ entries }: { entries: AssessmentHistoryEntry[] }) {
  if (!entries.length) return null;
  return (
    <section aria-label="Assessment history">
      <h2>Assessment history</h2>
      {entries.map((entry) => (
        <details key={entry.id} className="card">
          <summary>{entry.title}</summary>
          {entry.originalBriefing && <>
            <h3>Original briefing</h3>
            <p className="description">{entry.originalBriefing.instructions}</p>
            <AssessmentAttachments files={entry.originalBriefing.files} />
          </>}
          <ul>
            {entry.events.map((event) => (
              <li key={event.id}>
                {EVENTS[event.kind]}
                {event.created_at && <> · <time dateTime={event.created_at}>{new Date(event.created_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</time></>}
                {event.work_url && <> · <a href={event.work_url} rel="noreferrer">Open submission</a></>}
                {event.note && <p className="description">{event.note}</p>}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </section>
  );
}

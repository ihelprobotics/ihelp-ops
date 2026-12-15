import type { AssessmentCard, AssessmentFile } from "@/app/lib/assessment-model";
import type { ReactNode } from "react";

export function AssessmentAttachments({ files }: { files: AssessmentFile[] }) {
  return (
    <ul className="attachments" aria-label="Briefing files">
      {files.map((file) => (
        <li key={file.id}>
          <a href={`/api/assessment/attachments/${file.id}`}>
            <span>{file.filename}</span>
            <span className="filesize">{file.size_bytes >= 1024 * 1024
              ? `${(file.size_bytes / (1024 * 1024)).toFixed(1)} MB`
              : `${Math.max(1, Math.round(file.size_bytes / 1024))} KB`}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export default function AssessmentTaskCard({ card, children }: { card: AssessmentCard; children?: ReactNode }) {
  return (
    <article className="card">
      <h3>{card.title}</h3>
      <p className="description">{card.instructions}</p>
      <AssessmentAttachments files={card.files} />
      {children}
    </article>
  );
}

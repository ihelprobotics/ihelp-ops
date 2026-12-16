"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { MAX_ASSESSMENT_FILE_BYTES, MAX_ASSESSMENT_FILES } from "@/app/lib/assessment-model";
import { postAssessment } from "./assessment-action";
import { announceNavigation } from "@/app/ui/navigation-progress";

type Upload = { position: number; url: string; contentType: string; filename: string; size: number };
type Preparation = { published: boolean; uploads: Upload[]; completed: Pick<Upload, "position" | "filename">[] };
type FileState = { position: number; filename: string; uploaded: boolean };

export default function AssessmentPublisher({ existing, revision }: {
  existing?: { id: string; title: string };
  revision?: { id: string; title: string; instructions: string };
} = {}) {
  const router = useRouter();
  const draft = useRef<string | null>(null);
  const [busy, setBusy] = useState("");
  const [status, setStatus] = useState<{ text: string; error: boolean }>();
  const [fileStates, setFileStates] = useState<FileState[]>([]);
  const [fileCheck, setFileCheck] = useState(0);
  const [fileCheckFailed, setFileCheckFailed] = useState(false);
  const [checkingFiles, setCheckingFiles] = useState(!!existing);
  const existingId = existing?.id;

  useEffect(() => {
    if (!existingId) return;
    let current = true;
    setCheckingFiles(true);
    setFileCheckFailed(false);
    postAssessment<{ files: FileState[] }>({ action: "draftFiles", taskId: existingId })
      .then(({ files }) => { if (current) setFileStates(files); })
      .catch(() => { if (current) setFileCheckFailed(true); })
      .finally(() => { if (current) setCheckingFiles(false); });
    return () => { current = false; };
  }, [existingId, fileCheck]);

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || checkingFiles) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const files = fields.getAll("files").filter((item): item is File => item instanceof File && !!item.name);
    if ((!existing && !revision && !files.length) || files.length > MAX_ASSESSMENT_FILES ||
        files.some((f) => f.size < 1 || f.size > MAX_ASSESSMENT_FILE_BYTES)) {
      setStatus({ error: true, text: "Choose 1–6 nonempty briefing files, up to 20 MB each." });
      return;
    }
    setStatus(undefined);
    setBusy("Preparing files…");
    try {
      const taskId = existing?.id ?? draft.current ?? crypto.randomUUID();
      draft.current = taskId;
      const prepared = await postAssessment<Preparation>({
        action: "prepareTask", taskId, title: fields.get("title"), instructions: fields.get("instructions"),
        resume: !!existing, replacesTaskId: revision?.id,
        files: files.map(({ name, size }) => ({ name, size })),
      });
      setFileStates([
        ...prepared.completed.map((file) => ({ ...file, uploaded: true })),
        ...prepared.uploads.map(({ position, filename }) => ({ position, filename, uploaded: false })),
      ].sort((a, b) => a.position - b.position));
      const missing = [];
      for (const upload of prepared.uploads) {
        const file = existing ? files.find((item) => item.name === upload.filename && item.size === upload.size) : files[upload.position];
        if (!file) {
          missing.push(upload.filename);
          continue;
        }
        setBusy(`Uploading ${file.name}…`);
        const response = await fetch(upload.url, {
          method: "PUT", headers: { "Content-Type": upload.contentType, "Cache-Control": "max-age=0" }, body: file,
          signal: AbortSignal.timeout(60_000),
        }).catch(() => {
          throw new Error(`Could not reach Storage for "${file.name}". Check your connection and the project Storage settings, then retry.`);
        });
        if (!response.ok) throw new Error(`Could not upload "${file.name}". Try publishing again to retry the upload.`);
        setFileStates((states) => states.map((state) => state.position === upload.position ? { ...state, uploaded: true } : state));
      }
      if (missing.length) {
        setStatus({ error: false, text: `Draft saved. Select the remaining files to publish it. ${missing.join(", ")}` });
        return;
      }
      if (!prepared.published) {
        setBusy("Publishing task…");
        await postAssessment({ action: "publishTask", taskId });
      }
      form.reset();
      draft.current = null;
      if (revision || existing) {
        announceNavigation("/assessments?section=tasks");
        router.replace("/assessments?section=tasks");
      } else {
        setStatus({ error: false, text: "Task published." });
        router.refresh();
      }
    } catch (error) {
      setStatus({ error: true, text: error instanceof Error ? error.message : "Try publishing the task again." });
    } finally {
      setBusy("");
    }
  }

  return (
    <form onSubmit={publish} onChange={() => { draft.current = null; }} aria-busy={!!busy || checkingFiles}>
      {!existing && <>
        <label>Task title<input name="title" defaultValue={revision?.title} required maxLength={120} disabled={!!busy} /></label>
        <label>Instructions<textarea name="instructions" defaultValue={revision?.instructions} rows={4} required maxLength={8000} disabled={!!busy} /></label>
      </>}
      {existing && <p>Reselect any unfinished files. Files uploaded to this draft are reused.</p>}
      {revision && <p>Choose new files to replace the briefs or leave this field empty to keep them.</p>}
      <label>Briefing files<input name="files" type="file" accept=".pdf,.ppt,.pptx,.docx" multiple required={!existing && !revision} disabled={!!busy} /></label>
      <p className="sub">Up to six files. PDF, PowerPoint (.ppt or .pptx), and Word (.docx) are supported. Maximum 20 MB each.</p>
      {checkingFiles && <p role="status">Checking saved files…</p>}
      {fileCheckFailed && <div role="alert">File status could not be loaded.{" "}
        <button type="button" disabled={!!busy} onClick={() => setFileCheck((value) => value + 1)}>Retry file status</button>
      </div>}
      {!!fileStates.length && <ul aria-label="File upload status">
        {fileStates.map((file) => <li key={file.position}>{file.filename} · {file.uploaded ? "Uploaded" : "Pending"}</li>)}
      </ul>}
      <button type="submit" className="primary" disabled={!!busy || checkingFiles}>{busy || (revision ? "Save task changes" : "Publish task")}</button>
      {status && <div className={status.error ? "error" : "ok"} role={status.error ? "alert" : "status"}>{status.text}</div>}
    </form>
  );
}

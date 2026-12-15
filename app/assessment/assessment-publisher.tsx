"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { MAX_ASSESSMENT_FILE_BYTES, MAX_ASSESSMENT_FILES } from "@/app/lib/assessment-model";
import { postAssessment } from "./assessment-action";

type Upload = { position: number; url: string; contentType: string };
type Preparation = { published: boolean; uploads: Upload[] };

export default function AssessmentPublisher() {
  const router = useRouter();
  const draft = useRef<string | null>(null);
  const [busy, setBusy] = useState("");
  const [status, setStatus] = useState<{ text: string; error: boolean }>();

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const files = fields.getAll("files").filter((item): item is File => item instanceof File && !!item.name);
    if (!files.length || files.length > MAX_ASSESSMENT_FILES || files.some((f) => f.size < 1 || f.size > MAX_ASSESSMENT_FILE_BYTES)) {
      setStatus({ error: true, text: "Choose 1–6 nonempty briefing files, up to 20 MB each." });
      return;
    }
    setStatus(undefined);
    setBusy("Preparing files…");
    try {
      const taskId = draft.current ?? crypto.randomUUID();
      draft.current = taskId;
      const prepared = await postAssessment<Preparation>({
        action: "prepareTask", taskId, title: fields.get("title"), instructions: fields.get("instructions"),
        files: files.map(({ name, size }) => ({ name, size })),
      });
      for (const upload of prepared.uploads) {
        const file = files[upload.position];
        setBusy(`Uploading ${file.name}…`);
        const response = await fetch(upload.url, {
          method: "PUT", headers: { "Content-Type": upload.contentType, "Cache-Control": "max-age=0" }, body: file,
        }).catch(() => {
          throw new Error(`Could not reach Storage for "${file.name}". Check your connection and the project Storage settings, then retry.`);
        });
        if (!response.ok) throw new Error(`Could not upload "${file.name}". Try publishing again to retry the upload.`);
      }
      if (!prepared.published) {
        setBusy("Publishing task…");
        await postAssessment({ action: "publishTask", taskId });
      }
      form.reset();
      draft.current = null;
      setStatus({ error: false, text: "Task published." });
      router.refresh();
    } catch (error) {
      setStatus({ error: true, text: error instanceof Error ? error.message : "Try publishing the task again." });
    } finally {
      setBusy("");
    }
  }

  return (
    <form onSubmit={publish} onChange={() => { draft.current = null; }} aria-busy={!!busy}>
      <label>Task title<input name="title" required maxLength={120} disabled={!!busy} /></label>
      <label>Instructions<textarea name="instructions" rows={4} required maxLength={8000} disabled={!!busy} /></label>
      <label>Briefing files<input name="files" type="file" accept=".pdf,.ppt,.pptx,.docx" multiple required disabled={!!busy} /></label>
      <p className="sub">Up to six files. PDF, PowerPoint (.ppt or .pptx), and Word (.docx) are supported. Maximum 20 MB each.</p>
      <button type="submit" className="primary" disabled={!!busy}>{busy || "Publish task"}</button>
      {status && <div className={status.error ? "error" : "ok"} role={status.error ? "alert" : "status"}>{status.text}</div>}
    </form>
  );
}

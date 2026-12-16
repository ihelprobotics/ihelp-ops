import { withUser } from "@/lib/db";
import {
  ASSESSMENT_FILE_TYPES, MAX_ASSESSMENT_FILES, MAX_ASSESSMENT_FILE_BYTES,
  AssessmentError, assessmentText, assessmentUuid, type AssessmentActor, type AssessmentFile,
} from "./assessment-model";
import { assessmentStoredFile, assessmentUploadUrl, openAssessmentFile, removeAssessmentFiles } from "./assessment-storage";
import { matchesAssessmentFile } from "./assessment-file-format";

type ExpectedFile = Omit<AssessmentFile, "id">;
type DraftFile = AssessmentFile & { position: number };
type Draft = { id: string; title: string; instructions: string; published_at: string | null; replaces_task_id: string | null };

function expectedFiles(input: unknown): ExpectedFile[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_ASSESSMENT_FILES) {
    throw new AssessmentError(`Attach between one and ${MAX_ASSESSMENT_FILES} briefing files.`);
  }
  return input.map((file) => {
    const filename = assessmentText(file?.name, "an attachment filename", 180);
    const extension = /\.([^.]+)$/.exec(filename)?.[1]?.toLowerCase() ?? "";
    const type = Object.hasOwn(ASSESSMENT_FILE_TYPES, extension) ? ASSESSMENT_FILE_TYPES[extension] : undefined;
    if (!type || /[\/\\\u0000-\u001f\u007f]/.test(filename)) {
      throw new AssessmentError("Choose PDF, PowerPoint (.ppt or .pptx), or Word (.docx) briefing files.");
    }
    if (!Number.isSafeInteger(file?.size) || file.size < 1 || file.size > MAX_ASSESSMENT_FILE_BYTES) {
      throw new AssessmentError("Each briefing file must be between 1 byte and 20 MB.");
    }
    return { filename, content_type: type, size_bytes: file.size };
  });
}

async function verifyObject(taskId: string, file: DraftFile): Promise<boolean> {
  const object = await assessmentStoredFile(`${taskId}/${file.id}`);
  if (!object) return false;
  if (Number(object.size) !== file.size_bytes || object.type !== file.content_type) {
    throw new AssessmentError(`The uploaded file "${file.filename}" does not match the selected file. Choose it again in a new draft.`, 409);
  }
  return true;
}

export async function assessmentDraftFiles(actor: AssessmentActor, rawId: unknown) {
  const id = assessmentUuid(rawId, "task draft");
  const files = await withUser(actor.id, actor.role, async (tx) => {
    const [draft] = await tx`select id from assessment_task
      where id = ${id} and created_by = ${actor.id} and published_at is null`;
    if (!draft) throw new AssessmentError("This unpublished draft is unavailable to you.", 404);
    return tx<DraftFile[]>`select id, position, filename, content_type, size_bytes
      from assessment_attachment where task_id = ${id} order by position`;
  });
  return {
    files: await Promise.all(files.map(async (file) => ({
      position: file.position,
      filename: file.filename,
      uploaded: await verifyObject(id, file),
    }))),
  };
}

export async function prepareAssessmentCard(actor: AssessmentActor, body: Record<string, unknown>) {
  const id = assessmentUuid(body.taskId, "task draft");
  const resume = body.resume === true;
  const revision = body.replacesTaskId ? assessmentUuid(body.replacesTaskId, "task to edit") : null;
  const title = resume ? "" : assessmentText(body.title, "a task title", 120);
  const instructions = resume ? "" : assessmentText(body.instructions, "task instructions", 8000);
  const proposed = resume || (revision && Array.isArray(body.files) && !body.files.length) ? [] : expectedFiles(body.files);
  const draftState = await withUser(actor.id, actor.role, async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`;
    if (revision && !resume) {
      const [editable] = await tx`
        select id from assessment_task where id = ${revision} and published_at is not null
          and archived_at is null and replaces_task_id is null and assessment_manages_task(created_by)`;
      if (!editable) throw new AssessmentError("This published task is unavailable to edit.", 404);
    }
    const created = resume ? [] : await tx`
      insert into assessment_task (id, title, instructions, created_by, replaces_task_id)
      values (${id}, ${title}, ${instructions}, ${actor.id}, ${revision})
      on conflict do nothing returning id`;
    const [draft] = await tx<Draft[]>`
      select id, title, instructions, published_at, replaces_task_id
      from assessment_task where id = ${id} and created_by = ${actor.id}`;
    if (!draft || (!resume && (draft.title !== title || draft.instructions !== instructions || draft.replaces_task_id !== revision))) {
      throw new AssessmentError("This draft has changed. Start a new draft and try again.", 409);
    }
    if (draft.published_at) return { draft, files: [] };
    if (created.length && proposed.length) {
      const files = proposed.map((file, position) => ({ ...file, task_id: id, position }));
      await tx`insert into assessment_attachment ${tx(files, "task_id", "position", "filename", "content_type", "size_bytes")}`;
    }
    const files = await tx<DraftFile[]>`
      select id, position, filename, content_type, size_bytes from assessment_attachment
       where task_id = ${id} order by position`;
    if (!resume && (files.length !== proposed.length || files.some((file, position) => {
      const expected = proposed[position];
      return file.filename !== expected.filename || file.content_type !== expected.content_type || file.size_bytes !== expected.size_bytes;
    }))) {
      throw new AssessmentError("The selected files differ from the files in this draft. Start a new draft.", 409);
    }
    return { draft, files };
  });
  if (draftState.draft.published_at) return { published: true, uploads: [], completed: [] };
  const uploads = [];
  const completed = [];
  for (const file of draftState.files) {
    if (!await verifyObject(id, file)) {
      uploads.push({
        position: file.position,
        url: await assessmentUploadUrl(`${id}/${file.id}`),
        contentType: file.content_type, filename: file.filename, size: file.size_bytes,
      });
    } else {
      completed.push({ position: file.position, filename: file.filename });
    }
  }
  return { published: false, uploads, completed };
}

export async function publishAssessmentCard(actor: AssessmentActor, rawId: unknown) {
  const id = assessmentUuid(rawId, "task draft");
  const { draft, files } = await withUser(actor.id, actor.role, async (tx) => {
    const [draft] = await tx<Draft[]>`
      select id, title, instructions, published_at, replaces_task_id
      from assessment_task where id = ${id} and created_by = ${actor.id}`;
    const files = await tx<DraftFile[]>`
      select id, position, filename, size_bytes, content_type from assessment_attachment where task_id = ${id}`;
    return { draft, files };
  });
  if (!draft) throw new AssessmentError("This task draft is unavailable to you.", 404);
  if (draft.published_at) return;
  if (!files.length && !draft.replaces_task_id) throw new AssessmentError("Attach a briefing file before publishing.");
  for (const file of files) {
    if (!await verifyObject(id, file)) {
      throw new AssessmentError(`Upload "${file.filename}" before publishing the task.`, 409);
    }
    const object = await openAssessmentFile(`${id}/${file.id}`);
    const bytes = Buffer.from(await object.arrayBuffer());
    if (bytes.length !== file.size_bytes || !matchesAssessmentFile(bytes, file.content_type)) {
      throw new AssessmentError(`"${file.filename}" does not contain a supported document. Select a valid file in a new draft.`, 422);
    }
  }
  await withUser(actor.id, actor.role, async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`;
    if (draft.replaces_task_id) {
      await tx`select assessment_manage_published(${draft.replaces_task_id}, 'revise', ${id})`;
      return;
    }
    const [published] = await tx`
      update assessment_task set published_at = now() where id = ${id} and created_by = ${actor.id}
        and published_at is null returning id`;
    if (published) return;
    const [alreadyPublished] = await tx`
      select id from assessment_task where id = ${id} and created_by = ${actor.id} and published_at is not null`;
    if (!alreadyPublished) throw new AssessmentError("This task could not be published. Refresh and try again.", 409);
  });
}

export async function changeAssessmentArchive(actor: AssessmentActor, rawId: unknown, operation: "archive" | "restore") {
  const id = assessmentUuid(rawId, "task");
  await withUser(actor.id, actor.role, (tx) => tx`select assessment_manage_published(${id}, ${operation})`);
}

export async function deleteAssessmentDraft(actor: AssessmentActor, rawId: unknown) {
  const id = assessmentUuid(rawId, "draft");
  await withUser(actor.id, actor.role, async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`;
    const [draft] = await tx`
      select id from assessment_task where id = ${id} and published_at is null and assessment_manages_task(created_by)`;
    if (!draft) throw new AssessmentError("This unpublished draft is unavailable to you.", 404);
    const files = await tx<{ id: string }[]>`select id from assessment_attachment where task_id = ${id}`;
    await removeAssessmentFiles(files.map((file) => `${id}/${file.id}`));
    await tx`select assessment_delete_unused_draft(${id})`;
  });
}

export async function assessmentAttachment(actor: AssessmentActor, rawId: string, originalOnly = false) {
  const id = assessmentUuid(rawId, "attachment");
  const file = await withUser(actor.id, actor.role, async (tx) => {
    const [attachment] = await tx<{ task_id: string; object_id: string; filename: string }[]>`
      select coalesce(f.object_task_id, f.task_id) as task_id,
        coalesce(f.object_attachment_id, f.id) as object_id, f.filename
      from assessment_attachment f join assessment_task t on t.id = f.task_id
       where f.id = ${id} and t.published_at is not null
         and ((not ${originalOnly} and t.replaces_task_id is null) or assessment_original_briefing_visible(t.id))`;
    return attachment;
  });
  if (!file) throw new AssessmentError("This attachment is unavailable to you. Refresh the assessment workspace.", originalOnly ? 403 : 404);
  const object = await openAssessmentFile(`${file.task_id}/${file.object_id}`);
  const filename = encodeURIComponent(file.filename).replace(/[!'()*]/g, (char) => "%" + char.charCodeAt(0).toString(16));
  return new Response(object.body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

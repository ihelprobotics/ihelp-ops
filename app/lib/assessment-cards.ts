import { withUser } from "@/lib/db";
import {
  ASSESSMENT_FILE_TYPES, MAX_ASSESSMENT_FILES, MAX_ASSESSMENT_FILE_BYTES,
  AssessmentError, assessmentText, assessmentUuid, type AssessmentActor, type AssessmentFile,
} from "./assessment-model";
import { assessmentStoredFile, assessmentUploadUrl, openAssessmentFile } from "./assessment-storage";
import { matchesAssessmentFile } from "./assessment-file-format";

type ExpectedFile = Omit<AssessmentFile, "id">;
type DraftFile = AssessmentFile & { position: number };
type Draft = { id: string; title: string; instructions: string; published_at: string | null };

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

export async function prepareAssessmentCard(actor: AssessmentActor, body: Record<string, unknown>) {
  const id = assessmentUuid(body.taskId, "task draft");
  const title = assessmentText(body.title, "a task title", 120);
  const instructions = assessmentText(body.instructions, "task instructions", 8000);
  const proposed = expectedFiles(body.files);
  const draftState = await withUser(actor.id, actor.role, async (tx) => {
    const [created] = await tx`
      insert into assessment_task (id, title, instructions, created_by)
      values (${id}, ${title}, ${instructions}, ${actor.id})
      on conflict do nothing returning id`;
    const [draft] = await tx<Draft[]>`
      select id, title, instructions, published_at from assessment_task where id = ${id} and created_by = ${actor.id}`;
    if (!draft || draft.title !== title || draft.instructions !== instructions) {
      throw new AssessmentError("This draft has changed. Start a new draft and try again.", 409);
    }
    if (created) {
      const files = proposed.map((file, position) => ({ ...file, task_id: id, position }));
      await tx`insert into assessment_attachment ${tx(files, "task_id", "position", "filename", "content_type", "size_bytes")}`;
    }
    const files = await tx<DraftFile[]>`
      select id, position, filename, content_type, size_bytes from assessment_attachment
       where task_id = ${id} order by position`;
    if (files.length !== proposed.length || files.some((file, position) => {
      const expected = proposed[position];
      return file.filename !== expected.filename || file.content_type !== expected.content_type || file.size_bytes !== expected.size_bytes;
    })) {
      throw new AssessmentError("The selected files differ from the files in this draft. Start a new draft.", 409);
    }
    return { draft, files };
  });
  if (draftState.draft.published_at) return { published: true, uploads: [] };
  const uploads = [];
  for (const file of draftState.files) {
    if (!await verifyObject(id, file)) {
      uploads.push({
        position: file.position,
        url: await assessmentUploadUrl(`${id}/${file.id}`),
        contentType: file.content_type,
      });
    }
  }
  return { published: false, uploads };
}

export async function publishAssessmentCard(actor: AssessmentActor, rawId: unknown) {
  const id = assessmentUuid(rawId, "task draft");
  const { draft, files } = await withUser(actor.id, actor.role, async (tx) => {
    const [draft] = await tx<Draft[]>`
      select id, title, instructions, published_at from assessment_task where id = ${id} and created_by = ${actor.id}`;
    const files = await tx<DraftFile[]>`
      select id, position, filename, size_bytes, content_type from assessment_attachment where task_id = ${id}`;
    return { draft, files };
  });
  if (!draft) throw new AssessmentError("This task draft is unavailable to you.", 404);
  if (draft.published_at) return;
  if (!files.length) throw new AssessmentError("Attach a briefing file before publishing.");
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
    const [published] = await tx`
      update assessment_task set published_at = now() where id = ${id} and created_by = ${actor.id}
        and published_at is null returning id`;
    if (published) return;
    const [alreadyPublished] = await tx`
      select id from assessment_task where id = ${id} and created_by = ${actor.id} and published_at is not null`;
    if (!alreadyPublished) throw new AssessmentError("This task could not be published. Refresh and try again.", 409);
  });
}

export async function assessmentAttachment(actor: AssessmentActor, rawId: string) {
  const id = assessmentUuid(rawId, "attachment");
  const file = await withUser(actor.id, actor.role, async (tx) => {
    const [attachment] = await tx<{ task_id: string; filename: string }[]>`
      select f.task_id, f.filename from assessment_attachment f join assessment_task t on t.id = f.task_id
       where f.id = ${id} and t.published_at is not null`;
    return attachment;
  });
  if (!file) throw new AssessmentError("This attachment is unavailable to you. Refresh the assessment workspace.", 404);
  const object = await openAssessmentFile(`${file.task_id}/${id}`);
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

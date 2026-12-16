import { isValidEmail, isValidGitHubLogin } from "./roles";
import { normalizeEmail } from "./access-policy";

export const MAX_ASSESSMENT_FILES = 6;
export const MAX_ASSESSMENT_FILE_BYTES = 20 * 1024 * 1024;
export const ASSESSMENT_FILE_TYPES: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export type AssessmentActor = { id: string; role: string };
export type AssessmentFile = {
  id: string;
  filename: string;
  size_bytes: number;
  content_type: string;
};
export type AssessmentCard = {
  id: string;
  title: string;
  instructions: string;
  files: AssessmentFile[];
  archived_at?: string | null;
};

export type AttemptState = "claimed" | "submitted" | "changes_requested" | "approved" | "released";
export type AssessmentAttempt = { id: string; task_id: string; state: AttemptState };
export type AssessmentEvent = {
  id: string;
  kind: "claimed" | "submitted" | "changes_requested" | "approved" | "released";
  note: string | null;
  work_url: string | null;
  created_at?: string;
};

export type AssessmentHistoryEntry = {
  id: string;
  title: string;
  state: AttemptState;
  events: AssessmentEvent[];
  originalBriefing?: AssessmentCard;
};

export type CandidateState = "invited" | "confirmed" | "declined" | "withdrawn";
export type AssessmentCandidate = {
  id: string;
  email: string;
  github_login: string;
  state: CandidateState;
  lead_label: string | null;
  lead_id?: string;
  email_editable?: boolean;
  waiting_since?: string | null;
  attempt_id: string | null;
  task_id: string | null;
  task_title: string | null;
  attempt_state: AttemptState | null;
  work_url: string | null;
  submission_note: string | null;
  submission_id: string | null;
  review_note: string | null;
};

export class AssessmentError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function assessmentUuid(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) {
    throw new AssessmentError(`Select a valid ${label}.`);
  }
  return value.toLowerCase();
}

export function assessmentText(value: unknown, label: string, limit: number, optional = false): string {
  if (optional && (value === undefined || value === null)) return "";
  if (typeof value !== "string") throw new AssessmentError(`Enter ${label}.`);
  const text = value.trim();
  if (!text && !optional) throw new AssessmentError(`Enter ${label}.`);
  if (text.length > limit) throw new AssessmentError(`Keep ${label} to ${limit} characters or fewer.`);
  return text;
}

export function assessmentEmail(value: unknown): string {
  const email = normalizeEmail(assessmentText(value, "an email address", 254));
  if (!isValidEmail(email)) throw new AssessmentError("Enter a valid Google email address.");
  return email;
}

export function assessmentGitHub(value: unknown): string {
  const login = assessmentText(value, "a personal GitHub username", 39);
  if (!isValidGitHubLogin(login)) throw new AssessmentError("Enter a valid GitHub username, such as octocat.");
  return login;
}

export function assessmentWorkLink(value: unknown): string {
  const link = assessmentText(value, "an HTTPS submission URL", 2048);
  try {
    const url = new URL(link);
    if (url.protocol === "https:" && !url.username && !url.password && url.hostname) return url.href;
  } catch {
    // Use the same message for invalid URLs and unsupported URL types.
  }
  throw new AssessmentError("Enter a complete HTTPS submission URL.");
}

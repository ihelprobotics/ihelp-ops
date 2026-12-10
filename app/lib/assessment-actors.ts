import type { Session } from "next-auth";
import { AssessmentError, type AssessmentActor } from "./assessment-model";
import { canManageAssessments } from "./roles";

export function assessmentCandidateActor(session: Session | null): AssessmentActor {
  if (!session?.user) throw new AssessmentError("Sign in with the Google email on your invitation.", 401);
  if (session.user.access !== "assessment" || !session.user.assessmentId) {
    throw new AssessmentError("This action requires an active assessment invitation.", 403);
  }
  return { id: session.user.assessmentId, role: "assessment_candidate" };
}

export function assessmentStaffActor(session: Session | null): AssessmentActor {
  if (!session?.user) throw new AssessmentError("Sign in with an approved Google account.", 401);
  const { access, id, role } = session.user;
  if (access !== "dashboard" || !id || !role || !canManageAssessments(role)) {
    throw new AssessmentError("This action requires assessment access as a lead, CTO, or founder.", 403);
  }
  return { id, role };
}

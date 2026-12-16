import { auth } from "@/auth";
import { assessmentCandidateActor, assessmentStaffActor } from "@/app/lib/assessment-actors";
import { assessmentAttachment } from "@/app/lib/assessment-cards";
import { assessmentErrorResponse } from "@/app/lib/assessment-response";
import { canManageAssessments } from "@/app/lib/roles";

export const GET = auth(async (_request, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const session = _request.auth;
    const { id } = await params;
    if (session?.user.access === "dashboard" && session.user.id && session.user.role && !canManageAssessments(session.user.role)) {
      return await assessmentAttachment({ id: session.user.id, role: session.user.role }, id, true);
    }
    const actor = session?.user.access === "assessment" ? assessmentCandidateActor(session) : assessmentStaffActor(session);
    return await assessmentAttachment(actor, id);
  } catch (error) {
    return assessmentErrorResponse(error);
  }
});

import { auth } from "@/auth";
import { assessmentCandidateActor, assessmentStaffActor } from "@/app/lib/assessment-actors";
import { assessmentAttachment } from "@/app/lib/assessment-cards";
import { assessmentErrorResponse } from "@/app/lib/assessment-response";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    const actor = session?.user.access === "assessment" ? assessmentCandidateActor(session) : assessmentStaffActor(session);
    const { id } = await params;
    return await assessmentAttachment(actor, id);
  } catch (error) {
    return assessmentErrorResponse(error);
  }
}

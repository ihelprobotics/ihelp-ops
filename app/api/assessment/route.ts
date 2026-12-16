import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { assessmentCandidateActor, assessmentStaffActor } from "@/app/lib/assessment-actors";
import { assessmentDraftFiles, changeAssessmentArchive, deleteAssessmentDraft, prepareAssessmentCard, publishAssessmentCard } from "@/app/lib/assessment-cards";
import { AssessmentError } from "@/app/lib/assessment-model";
import { assessmentErrorResponse } from "@/app/lib/assessment-response";
import {
  changeCandidateRegistration, claimAssessment, closeCandidacy, confirmInternship, inviteCandidate,
  preapproveMember, releaseAssessment, reviewAssessment, submitAssessment,
  updateCandidateGitHub,
} from "@/app/lib/assessment-work";

export const POST = auth(async (request) => {
  try {
    if (!request.headers.get("content-type")?.startsWith("application/json")) {
      throw new AssessmentError("Send the assessment change as JSON.", 415);
    }
    const data: unknown = await request.json().catch(() => null);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new AssessmentError("The assessment form could not be read. Check it and try again.");
    }
    const body = data as Record<string, unknown>;
    const session = request.auth;
    if (body.action === "claim") {
      await claimAssessment(assessmentCandidateActor(session), body.taskId);
    } else if (body.action === "submit") {
      await submitAssessment(assessmentCandidateActor(session), body);
    } else {
      const staff = assessmentStaffActor(session);
      switch (body.action) {
        case "invite": await inviteCandidate(staff, body); break;
        case "updateGitHub": await updateCandidateGitHub(staff, body); break;
        case "correctEmail": await changeCandidateRegistration(staff, "email", body); break;
        case "reassignReviewer": await changeCandidateRegistration(staff, "reviewer", body); break;
        case "reopenInvitation": await changeCandidateRegistration(staff, "reopened", body); break;
        case "preapprove": await preapproveMember(staff, body); break;
        case "prepareTask": return NextResponse.json(await prepareAssessmentCard(staff, body));
        case "draftFiles": return NextResponse.json(await assessmentDraftFiles(staff, body.taskId));
        case "publishTask": await publishAssessmentCard(staff, body.taskId); break;
        case "archiveTask": await changeAssessmentArchive(staff, body.taskId, "archive"); break;
        case "restoreTask": await changeAssessmentArchive(staff, body.taskId, "restore"); break;
        case "deleteDraft": await deleteAssessmentDraft(staff, body.taskId); break;
        case "review": await reviewAssessment(staff, body); break;
        case "release": await releaseAssessment(staff, body.attemptId); break;
        case "confirm": await confirmInternship(staff, body); break;
        case "close": await closeCandidacy(staff, body); break;
        default: throw new AssessmentError("Choose a valid assessment action.");
      }
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return assessmentErrorResponse(error);
  }
});

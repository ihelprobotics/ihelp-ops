import { NextResponse } from "next/server";
import { dbErrorMessage } from "@/lib/db";
import { AssessmentError } from "./assessment-model";

export function assessmentErrorResponse(error: unknown) {
  const reply = (message: string, status: number) => NextResponse.json({ error: message }, { status });
  if (error instanceof AssessmentError) return reply(error.message, error.status);
  const failure = error as { code?: string; message?: string };
  if (failure?.code === "42501") return reply("You do not have access to make this assessment change.", 403);
  if (failure?.code === "P0002") return reply("This assessment record is unavailable.", 404);
  if (failure?.code === "23505") return reply("An existing account, invitation, or claim conflicts with this change.", 409);
  if (failure?.code === "40001") return reply("The assessment changed. Refresh and check the current details.", 409);
  if (failure?.code === "23514") return reply("The assessment cannot make this change in its current state. Refresh the page.", 409);
  if (failure?.code === "42P01") return reply("The assessment database schema is missing. Apply the assessment migration.", 503);
  console.error("Assessment request failed:", failure?.code ?? "unknown");
  const message = dbErrorMessage(error);
  return reply(message.startsWith("The database is not answering")
    ? "The assessment database is not answering. Check the database connection and try again."
    : "The assessment change could not be saved. Refresh and check the server logs if it persists.", 503);
}

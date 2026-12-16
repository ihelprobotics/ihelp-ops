import { auth } from "@/auth";
import { withUser } from "@/lib/db";
import { validateLeave } from "@/app/lib/leave";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export const POST = auth(async (request) => {
  const session = request.auth;
  if (!session?.user.id || !session.user.role) {
    return Response.json({ error: "Sign in to change approved leave." }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== "string" || !UUID.test(body.id)) {
    return Response.json({ error: "Choose a valid leave request." }, { status: 400 });
  }
  const actor = { id: session.user.id, role: session.user.role };
  try {
    if (body.action === "request") {
      const { value, error } = validateLeave({ kind: "planned", starts_on: body.starts, ends_on: body.ends });
      if (!value) return Response.json({ error }, { status: 400 });
      await withUser(actor.id, actor.role, (tx) => tx`
        select leave_request_date_change(${body.id}, ${value.starts_on}::date, ${value.ends_on}::date)`);
      return Response.json({ message: "Date change requested. The approved dates stay in effect until a decision." });
    }
    if (body.action !== "approved" && body.action !== "rejected") {
      return Response.json({ error: "Choose approve or reject." }, { status: 400 });
    }
    await withUser(actor.id, actor.role, (tx) => tx`select leave_decide_date_change(${body.id}, ${body.action})`);
    return Response.json({ message: body.action === "approved" ? "New leave dates approved." : "Date change rejected." });
  } catch (error) {
    const failure = error as { code?: string; message?: string };
    if (failure.code === "42501") return Response.json({ error: failure.message }, { status: 403 });
    if (failure.code === "23514") return Response.json({ error: failure.message }, { status: 409 });
    if (failure.code === "23505") return Response.json({ error: "A date change is already awaiting review." }, { status: 409 });
    return Response.json({ error: "Could not save the leave change. Try again." }, { status: 503 });
  }
});

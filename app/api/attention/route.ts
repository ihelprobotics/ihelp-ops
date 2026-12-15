import { auth } from "@/auth";
import { withUser } from "@/lib/db";

export async function GET() {
  const session = await auth();
  if (!session?.user.id || !session.user.role) return Response.json({ error: "Sign in first." }, { status: 401 });
  const user = session.user;
  try {
    const [counts] = await withUser(user.id, user.role, (tx) => tx`
      select (
        select count(*)::int from leave_request r join app_user u on u.id = r.user_id
        where r.status = 'pending' and r.user_id <> ${user.id}
          and (${user.role} in ('cto','founder') or (${user.role} = 'lead' and lower(u.lead_email) = lower(${user.email})))
      ) as leave,
      (
        select count(*)::int from assessment_attempt a join assessment_candidate c on a.candidate_id = c.id
        where a.state = 'submitted' and c.state = 'invited'
      ) as submissions,
      (
        select count(*)::int from assessment_attempt a join assessment_candidate c on a.candidate_id = c.id
        where a.state = 'approved' and c.state = 'invited'
      ) as confirmations`);
    return Response.json(counts, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "Could not check pending actions. Open the relevant section to try again." }, { status: 503 });
  }
}

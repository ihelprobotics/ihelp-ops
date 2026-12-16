import type { Session } from "next-auth";

export function requireDashboardApiSession(session: Session | null) {
  if (session?.user.accessUnavailable) {
    return Response.json({ error: "Account access could not be checked. Try again or ask an administrator to check the database and sign-in setup." }, { status: 503 });
  }
  if (session?.user.access === "assessment") {
    return Response.json({ error: "Your account can only access the assessment workspace." }, { status: 403 });
  }
  if (!session?.user.id || !session.user.role || session.user.access !== "dashboard") {
    return Response.json({ error: "Sign in with an approved Google account." }, { status: 401 });
  }
  return { ...session, user: { ...session.user, id: session.user.id, role: session.user.role } };
}

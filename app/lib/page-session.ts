import { redirect } from "next/navigation";
import { auth } from "@/auth";

export async function requirePortalSession(allowAssessment = false) {
  const session = await auth();
  if (session?.user.accessUnavailable) redirect("/login?error=Configuration");
  if (!session?.user.access) redirect("/login");
  if (session.user.access === "assessment" && !allowAssessment) redirect("/assessment");
  return session;
}

export async function requireDashboardSession() {
  const session = await requirePortalSession();
  const { id, role } = session.user;
  if (!id || !role) redirect("/login?error=Configuration");
  return { ...session, user: { ...session.user, id, role } };
}

import { redirect } from "next/navigation";
import { auth } from "@/auth";

export async function requirePortalSession(allowAssessment = false, retryDestination?: "/team") {
  const session = await auth();
  if (session?.user.accessUnavailable) {
    redirect(retryDestination ? "/login?error=AccountCheck&returnTo=%2Fteam" : "/login?error=AccountCheck");
  }
  if (!session?.user.access) redirect("/login");
  if (session.user.access === "assessment" && !allowAssessment) redirect("/assessment");
  return session;
}

export async function requireDashboardSession(retryDestination?: "/team") {
  const session = await requirePortalSession(false, retryDestination);
  const { id, role } = session.user;
  if (!id || !role) redirect("/login?error=Configuration");
  return { ...session, user: { ...session.user, id, role } };
}

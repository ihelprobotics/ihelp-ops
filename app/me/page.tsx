// /me — your own goals, notes, feedback and delivered work.
//
// The same loader and the same component as /person/[id]. What is different is
// only what Postgres returns, because you are the subject of everything written
// about you and the policies say so. Building a separate "my page" would mean
// two implementations of one rule, and the day they disagreed the disagreement
// would be somebody seeing a note about themselves on one screen and not the
// other.

import { requireDashboardSession } from "@/app/lib/page-session";
import { loadPerson } from "@/app/lib/person";
import { PEOPLE_CSS } from "@/app/ui/people-css";
import PortalHeader from "@/app/ui/portal-header";
import Person from "@/app/person/view";

export const dynamic = "force-dynamic";

export default async function MePage() {
  const session = await requireDashboardSession();
  const { id, role, email } = session.user;

  let view: Awaited<ReturnType<typeof loadPerson>> = null;
  let error = "";

  try {
    view = await loadPerson({ id, role }, id);
    if (!view) error = "Your profile is unavailable. Ask an administrator to check your account.";
  } catch {
    error = "Your profile could not be loaded. Refresh this page to try again.";
  }

  if (view) return <Person view={view} self role={role} email={email} />;

  return (
    <main className="wrap portal-page">
      <PortalHeader current="me" role={role} email={email} title="Me" />
      <div className="error" role="alert">{error}</div>
      <style dangerouslySetInnerHTML={{ __html: PEOPLE_CSS }} />
    </main>
  );
}

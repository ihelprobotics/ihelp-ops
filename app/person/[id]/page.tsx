// /person/[id] — a colleague's page.
//
// The id in the URL chooses the subject. It does not choose the reader: the
// reader is always the session, and every query about goals, 1:1s and feedback
// runs through withUser() with the session's identity. Changing the id in the
// address bar changes whose page you are looking at, never what you are allowed
// to see on it — that is decided by Postgres.
//
// If you land here and the notes are empty, the page says whether that is
// because none exist or because none are yours to read. Reporting the two
// identically is how people end up believing a colleague has no record.

import { notFound } from "next/navigation";
import { requireDashboardSession } from "@/app/lib/page-session";
import { loadPerson } from "@/app/lib/person";
import { PEOPLE_CSS } from "@/app/ui/people-css";
import PortalHeader from "@/app/ui/portal-header";
import Person from "@/app/person/view";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  const session = await requireDashboardSession();
  const { id: viewerId, role, email } = session.user;

  // Postgres answers a malformed uuid with "invalid input syntax for type
  // uuid", which is a message about a parser rather than about the page.
  if (!UUID.test(id)) notFound();

  let view: Awaited<ReturnType<typeof loadPerson>> = null;
  let error = "";

  try {
    view = await loadPerson({ id: viewerId, role }, id);
  } catch {
    error = "This profile could not be loaded. Refresh this page to try again.";
  }

  if (!error && !view) notFound();
  if (view) return <Person view={view} self={view.isSelf} role={role} email={email} />;

  return (
    <main className="wrap portal-page">
      <PortalHeader current="team" role={role} email={session?.user?.email} title="Person" />
      <div className="error">{error}</div>
      <style dangerouslySetInnerHTML={{ __html: PEOPLE_CSS }} />
    </main>
  );
}

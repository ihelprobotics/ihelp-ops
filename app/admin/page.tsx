// /admin — accounts, roles and tiers, and what each role actually means.
//
// Only the CTO and the founder reach this page. Everybody else gets told so
// rather than getting a blank screen: a page that renders nothing looks broken,
// and somebody then spends ten minutes deciding whether it is.
//
// The permission table is rendered from app/lib/roles.ts, not written out here.
// A table in a document and a check in the code drift apart within a month, and
// then nobody can answer "what can a lead actually do" without reading source.
// Each row names where it is enforced, so a reader can go and confirm it.

import { auth } from "@/auth";
import { sql } from "@/lib/db";
import { isAdmin, PERMISSIONS, ROLES } from "@/app/lib/roles";
import { PEOPLE_CSS } from "@/app/ui/people-css";
import Nav from "@/app/ui/nav";
import PersonRow, { type Person } from "./person-row";
import AddPerson from "./add-person";

export const dynamic = "force-dynamic";

export default async function AdminPage({ searchParams }: {
  searchParams: Promise<{ q?: string; role?: string; status?: string }>;
}) {
  const session = await auth();
  const filters = await searchParams;
  const query = typeof filters.q === "string" ? filters.q.trim().slice(0, 120) : "";
  const roleFilter = ROLES.find((role) => role === filters.role) ?? "";
  const statusFilter = filters.status === "active" || filters.status === "inactive" ? filters.status : "";

  // Read the role from the database rather than the session. A token lives for
  // days; a role granted this morning should work this morning.
  const [me] = session?.user?.email
    ? await sql<{ id: string; role: string; name: string | null }[]>`
        select id, role, name from app_user where email = ${session.user.email}`
    : [];

  const allowed = !!me && isAdmin(me.role);
  const role = me?.role ?? "";

  const people = allowed
    ? await sql<Person[]>`
        select id, name, email, gh_login, role, agent_tier, pod, lead_email, active
          from app_user
         order by active desc,
                  case role when 'founder' then 0 when 'cto' then 1 when 'lead' then 2 else 3 end,
                  name nulls last`
    : [];

  const admins = people.filter((p) => p.active && isAdmin(p.role));
  const visible = people.filter((person) =>
    (!roleFilter || person.role === roleFilter) &&
    (!statusFilter || person.active === (statusFilter === "active")) &&
    [person.email, person.name, person.gh_login].some((field) => field?.toLowerCase().includes(query.toLowerCase()) || !query));

  // Read as the owner, like the rest of this page. The policy on role_change
  // lets an admin read everything and a person read their own; this page is
  // already behind the admin check above.
  const history = allowed
    ? await sql<{ changed: Record<string, { from: string | boolean | null; to: string | boolean | null }>; changed_at: string; subject: string | null; actor: string | null }[]>`
        select c.changed, c.changed_at,
               coalesce(s.name, s.email) as subject, coalesce(a.name, a.email) as actor
          from role_change c
          join app_user s on s.id = c.subject_id
          join app_user a on a.id = c.actor_id
         order by c.changed_at desc limit 25`
    : [];

  return (
    <main className="wrap">
      <header className="top">
        <div>
          <h1>Accounts and roles</h1>
          <p className="sub">{allowed ? `${people.length} accounts · ${admins.length} can change roles` : "restricted"}</p>
          <Nav current="admin" role={role} email={session?.user?.email} />
        </div>
        {me && (
          <div className="who">
            <b>{me.name}</b>
            <span>{me.role}</span>
          </div>
        )}
      </header>

      {!allowed && (
        <div className="notice">
          This page is for the CTO and the founder — it is where roles, agent
          tiers and GitHub logins are set, so it is deliberately narrow.
          {me ? ` Your role is "${me.role}".` : " Sign in to see your own role."}{" "}
          The table below is the whole of what each role can do, and is worth
          reading whatever yours is.
        </div>
      )}

      {allowed && (
        <>
          <section>
            <h2>People</h2>
            <AddPerson />
            <form className="row" role="search">
              <label>Find a person <input type="search" name="q" defaultValue={query} maxLength={120} /></label>
              <label>Role <select name="role" defaultValue={roleFilter}><option value="">All roles</option>
                {ROLES.map((role) => <option key={role}>{role}</option>)}
              </select></label>
              <label>Account status <select name="status" defaultValue={statusFilter}>
                <option value="">Any status</option><option value="active">Active</option><option value="inactive">Inactive</option>
              </select></label>
              <button type="submit">Apply filters</button>
            </form>
            <div className="card">
              {!visible.length && <p>No accounts match these filters.</p>}
              {visible.map((p) => (
                <PersonRow key={p.id} person={p} isSelf={p.id === me.id} />
              ))}
            </div>
            <p className="muted small">
              Approve the email before the person signs in with Google. New accounts start at <code>week1</code>.
            </p>
            <p className="muted small">
              <b>The GitHub login is the one that matters.</b> Until it is set,
              that person can read, comment and book leave, but cannot take a
              task, start one, or run an agent — work has to be attributable to a
              git identity. It must be the username exactly: not a URL, not an
              @handle, not a display name.
            </p>
          </section>

          {admins.length === 1 && (
            <div className="notice">
              <b>{admins[0].name ?? "One account"}</b> is the only person who can
              change roles. Nothing can take that role away from them — the last
              admin is protected, because the way back would otherwise be a
              hand-written SQL statement. Give somebody else <code>cto</code> or{" "}
              <code>founder</code> so this does not rest on one account.
            </div>
          )}
        </>
      )}

      {allowed && (
        <section>
          <h2>Changes</h2>
          <div className="card">
            {history.length === 0 ? (
              <p className="muted small">
                No account has been changed since this record started. Every
                change from now on appears here, and on the page of the person it
                was about.
              </p>
            ) : (
              history.map((h, i) => (
                <div className="row" key={i}>
                  <span className="when">{new Date(h.changed_at).toLocaleString()}</span>
                  <span className="what">
                    <b>{h.subject ?? "an account"}</b>
                    <span className="muted small">{` · by ${h.actor ?? "unknown"}`}</span>
                    {/* postgres.js types every column through its own Row,
                        which widens a jsonb column to unknown. The shape is
                        written by this route and by nothing else. */}
                    <p className="body">
                      {Object.entries(h.changed as Record<string, { from: unknown; to: unknown }>)
                        .map(([k, v]) => `${k}: ${v.from ?? "none"} → ${v.to ?? "none"}`)
                        .join(" · ")}
                    </p>
                  </span>
                </div>
              ))
            )}
          </div>
          <p className="muted small">
            A role used to change because somebody set it, and the only record
            was the value itself — you could see that a person was a lead, not
            when, or who decided, or what they were before. Nothing here can be
            edited or removed through this application, including by an admin.
          </p>
        </section>
      )}

      <section>
        <h2>What each role can do</h2>
        <div className="card">
          <div className="perms">
            <div className="phead">
              <span>Can</span>
              {ROLES.map((r) => <span key={r} className="pcol">{r}</span>)}
            </div>
            {PERMISSIONS.map((p) => (
              <div className="prow2" key={p.what}>
                <span className="pwhat">
                  {p.what}
                  <span className="muted small">{` · ${p.where}`}</span>
                </span>
                <span className={"pcol " + (p.member === "—" ? "no" : "yes")}>{p.member}</span>
                <span className={"pcol " + (p.lead === "—" ? "no" : "yes")}>{p.lead}</span>
                <span className={"pcol " + (p.cto === "—" ? "no" : "yes")}>{p.cto}</span>
                <span className={"pcol " + (p.founder === "—" ? "no" : "yes")}>{p.founder}</span>
              </div>
            ))}
          </div>
          <p className="muted small" style={{ marginTop: 12 }}>
            Two of these are worth saying out loud. <b>Only the CTO reads a 1:1
            they did not write</b> — not the founder, not a lead — and every such
            read appears in the subject&apos;s own access log. And <b>nothing is
            written about a person that the person cannot read</b>: there are no
            private manager files, which is enforced by Postgres rather than
            asked for in a guideline.
          </p>
        </div>
      </section>

      <style dangerouslySetInnerHTML={{ __html: PEOPLE_CSS }} />
    </main>
  );
}

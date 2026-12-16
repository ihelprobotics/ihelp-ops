import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { sql } from "@/lib/db";
import { normalizeEmail } from "@/app/lib/access-policy";
import { isAdmin, isValidEmail, isValidGitHubLogin, ROLES } from "@/app/lib/roles";
import { githubLoginInUse } from "@/app/lib/dashboard-github-login";

export const POST = auth(async (request) => {
  const session = request.auth;
  if (!session?.user?.id || !isAdmin(session.user.role ?? "")) {
    return NextResponse.json({ error: "Sign in as a CTO or founder to approve dashboard accounts." }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  const email = normalizeEmail(typeof body?.email === "string" ? body.email : null);
  const role = body?.role;
  const login = typeof body?.githubLogin === "string" ? body.githubLogin.trim() || null : null;
  if (!isValidEmail(email) || email.length > 254 || !ROLES.includes(role) || (login && !isValidGitHubLogin(login))) {
    return NextResponse.json({ error: "Enter a valid Google email, role, and optional GitHub username." }, { status: 400 });
  }
  const actorId = session.user.id;
  try {
    const result = await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${email}, 0))`;
      if (login) await tx`select pg_advisory_xact_lock(hashtextextended('assessment:github:' || lower(${login}), 0))`;
      const [actor] = await tx`select id from app_user where id = ${actorId} and active and role in ('cto','founder') for share`;
      if (!actor) return { status: 403, error: "Your account can no longer approve dashboard members." };
      const [registered] = await tx`select id from app_user where lower(email) = ${email}
        union all select id from assessment_candidate where email = ${email} limit 1`;
      if (registered) return { status: 409, error: "That email is already registered. Open its existing account or candidate record." };
      if (login && await githubLoginInUse(tx, login)) {
        return { status: 409, error: "That GitHub username belongs to another account or an active assessment invitation." };
      }
      const [person] = await tx<{ id: string }[]>`insert into app_user (email, gh_login, role)
        values (${email}, ${login}, ${role}) returning id`;
      const changed = { email: { from: null, to: email }, role: { from: null, to: role }, gh_login: { from: null, to: login } };
      await tx`insert into role_change (subject_id, actor_id, changed) values (${person.id}, ${actorId}, ${tx.json(changed)})`;
      return { status: 201, id: person.id };
    });
    return NextResponse.json(result, { status: result.status });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      return NextResponse.json({ error: "This email or GitHub username was just registered. Refresh the account list." }, { status: 409 });
    }
    console.error("Dashboard account approval failed", (error as { code?: string }).code);
    return NextResponse.json({ error: "Could not approve the account. Check the database and try again." }, { status: 503 });
  }
});

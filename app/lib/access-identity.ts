import { sql } from "@/lib/db";
import { normalizeEmail, type DashboardAccess } from "./access-policy";

type AccessIdentity = {
  access: DashboardAccess;
  id: string;
  email: string;
  login: string | null;
  role: string | null;
  tier: string | null;
  pod: string | null;
  google_subject: string | null;
};

export async function loadAccessIdentity(email: string): Promise<AccessIdentity | null> {
  const registeredEmail = normalizeEmail(email);
  const [identity, duplicate] = await sql<AccessIdentity[]>`
    select 'dashboard' as access, id, email, gh_login as login, role, agent_tier as tier, pod,
           google_identity_sub as google_subject
      from app_user
     where lower(email) = ${registeredEmail} and active
    union all
    select 'assessment', id, email, null, null, null, null, google_identity_sub
      from assessment_candidate
     where email = ${registeredEmail} and state = 'invited'
    limit 2`;
  return duplicate ? null : identity ?? null;
}

export async function recordGoogleSignIn(email: string, subject: string, name: string | null): Promise<boolean> {
  const identity = await loadAccessIdentity(email);
  if (!identity) return false;
  const records = identity.access === "assessment" ? await sql`
    update assessment_candidate set google_identity_sub = ${subject}
     where id = ${identity.id} and state = 'invited'
       and (google_identity_sub is null or google_identity_sub = ${subject})
     returning id` : await sql`
    update app_user set google_identity_sub = ${subject}, name = coalesce(${name}, name), last_seen_at = now()
     where id = ${identity.id} and active
       and (google_identity_sub is null or google_identity_sub = ${subject})
     returning id`;
  return records.length === 1;
}

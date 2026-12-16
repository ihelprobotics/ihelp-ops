import { normalizeEmail, type DashboardAccess } from "./access-policy";
import { queryAccountDatabase } from "./account-database";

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
  const [identity, duplicate] = await queryAccountDatabase((sql) => sql<AccessIdentity[]>`
    select 'dashboard' as access, id, email, gh_login as login, role, agent_tier as tier, pod,
           google_identity_sub as google_subject
      from app_user
     where lower(email) = ${registeredEmail} and active
    union all
    select 'assessment', id, email, null, null, null, null, google_identity_sub
      from assessment_candidate
     where email = ${registeredEmail} and state = 'invited'
    limit 2`);
  return duplicate ? null : identity ?? null;
}

export async function recordGoogleSignIn(email: string, subject: string, name: string | null): Promise<AccessIdentity | null> {
  const registeredEmail = normalizeEmail(email);
  const [identity] = await queryAccountDatabase((sql) => sql<AccessIdentity[]>`
    with matches as materialized (
      select id, 'dashboard' as access from app_user
      where lower(email) = ${registeredEmail} and active
      union all
      select id, 'assessment' from assessment_candidate
      where email = ${registeredEmail} and state = 'invited'
      limit 2
    ), eligible as (
      select id, access from matches where (select count(*) from matches) = 1
    ), member as (
      update app_user u
      set google_identity_sub = ${subject}, name = coalesce(${name}, u.name), last_seen_at = now()
      from eligible e
      where e.access = 'dashboard' and u.id = e.id and u.active and lower(u.email) = ${registeredEmail}
        and (u.google_identity_sub is null or u.google_identity_sub = ${subject})
      returning e.access, u.id, u.email, u.gh_login as login, u.role, u.agent_tier as tier, u.pod,
        u.google_identity_sub as google_subject
    ), candidate as (
      update assessment_candidate c
      set google_identity_sub = ${subject}
      from eligible e
      where e.access = 'assessment' and c.id = e.id and c.state = 'invited' and c.email = ${registeredEmail}
        and (c.google_identity_sub is null or c.google_identity_sub = ${subject})
      returning e.access, c.id, c.email, null::text as login, null::text as role, null::text as tier, null::text as pod,
        c.google_identity_sub as google_subject
    )
    select * from member
    union all
    select * from candidate`);
  return identity ?? null;
}

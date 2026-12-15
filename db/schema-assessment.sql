-- Apply after schema-people-growth.sql and schema-leave-rls.sql.
-- Candidates stay outside the standard account directory until confirmation.
begin;

-- Legacy google_sub values could contain Auth.js user IDs rather than Google subjects.
alter table app_user add column if not exists google_identity_sub text;

create table if not exists assessment_candidate (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(btrim(email)) and email <> ''),
  github_login text not null check (github_login <> ''),
  lead_id uuid not null references app_user(id),
  invited_by uuid not null references app_user(id),
  state text not null default 'invited' check (state in ('invited', 'confirmed', 'declined', 'withdrawn')),
  member_id uuid unique references app_user(id),
  decided_by uuid references app_user(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check ((state = 'confirmed') = (member_id is not null)),
  check ((state = 'invited') = (decided_at is null and decided_by is null)),
  check ((decided_at is null) = (decided_by is null))
);

create table if not exists assessment_task (
  id uuid primary key,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  instructions text not null check (char_length(btrim(instructions)) between 1 and 8000),
  created_by uuid not null references app_user(id),
  created_at timestamptz not null default now(),
  published_at timestamptz
);

alter table assessment_candidate add column if not exists google_identity_sub text;

create table if not exists assessment_attachment (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references assessment_task(id),
  position integer not null check (position between 0 and 5),
  filename text not null,
  content_type text not null,
  size_bytes integer not null check (size_bytes between 1 and 20971520),
  unique (task_id, position)
);

create table if not exists assessment_attempt (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references assessment_candidate(id),
  task_id uuid not null references assessment_task(id),
  state text not null default 'claimed'
    check (state in ('claimed', 'submitted', 'changes_requested', 'approved', 'released')),
  claimed_at timestamptz not null default now()
);

create unique index if not exists assessment_attempt_exclusive_task
  on assessment_attempt (task_id) where state <> 'released';
create unique index if not exists assessment_attempt_exclusive_candidate
  on assessment_attempt (candidate_id) where state <> 'released';
create index if not exists assessment_candidate_lead on assessment_candidate (lead_id);

create table if not exists assessment_event (
  id bigint generated always as identity primary key,
  attempt_id uuid not null references assessment_attempt(id),
  actor_id uuid not null,
  kind text not null check (kind in ('claimed', 'submitted', 'changes_requested', 'approved', 'released')),
  work_url text,
  note text,
  created_at timestamptz not null default now(),
  check ((kind = 'submitted') = (work_url is not null))
);
create index if not exists assessment_event_attempt on assessment_event (attempt_id, id);

create or replace function assessment_staff_role() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select role from app_user
   where id = app_current_user() and active and role = app_current_role()
     and role in ('lead', 'cto', 'founder')
$$;

create or replace function assessment_active_candidate() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select app_current_role() = 'assessment_candidate' and exists (
    select 1 from assessment_candidate where id = app_current_user() and state = 'invited'
  )
$$;

create or replace function assessment_reviews(subject uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(assessment_staff_role() in ('cto', 'founder')
    or (assessment_staff_role() = 'lead' and exists (
      select 1 from assessment_candidate where id = subject and lead_id = app_current_user()
    )), false)
$$;

-- Visibility needs to consider claims by other candidates without exposing them.
create or replace function assessment_task_visible(task uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select assessment_active_candidate() and exists (
    select 1 from assessment_task t where t.id = task and t.published_at is not null
      and (
        exists (select 1 from assessment_attempt a
                 where a.task_id = t.id and a.candidate_id = app_current_user() and a.state <> 'released')
        or (
          not exists (select 1 from assessment_attempt a where a.task_id = t.id and a.state <> 'released')
          and not exists (select 1 from assessment_attempt a
                           where a.candidate_id = app_current_user() and a.state = 'approved')
        )
      )
  )
$$;

create or replace function assessment_own_history()
returns table (id uuid, title text, state text, events jsonb)
language sql stable security definer set search_path = public, pg_temp as $$
  select a.id, t.title, a.state, coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id::text, 'kind', e.kind, 'note', e.note, 'work_url', e.work_url
  ) order by e.id desc) filter (where e.id is not null), '[]'::jsonb)
    from assessment_candidate c
    join assessment_attempt a on a.candidate_id = c.id
    join assessment_task t on t.id = a.task_id
    left join assessment_event e on e.attempt_id = a.id
   where (c.id = app_current_user() and assessment_active_candidate())
      or (c.state = 'confirmed' and c.member_id = app_current_user() and exists (
        select 1 from app_user u where u.id = c.member_id and u.active and u.role = app_current_role()
      ))
   group by a.id, t.title
   order by a.claimed_at desc
$$;

alter table assessment_candidate enable row level security;
alter table assessment_task enable row level security;
alter table assessment_attachment enable row level security;
alter table assessment_attempt enable row level security;
alter table assessment_event enable row level security;

drop policy if exists assessment_dashboard_directory_read on app_user;
create policy assessment_dashboard_directory_read on app_user as restrictive for select
  using (app_current_role() <> 'assessment_candidate');

drop policy if exists assessment_candidate_read on assessment_candidate;
create policy assessment_candidate_read on assessment_candidate for select using (
  (id = app_current_user() and assessment_active_candidate()) or assessment_reviews(id)
);
drop policy if exists assessment_candidate_invite on assessment_candidate;
create policy assessment_candidate_invite on assessment_candidate for insert with check (
  invited_by = app_current_user() and state = 'invited'
  and (assessment_staff_role() in ('cto', 'founder')
    or (assessment_staff_role() = 'lead' and lead_id = app_current_user()))
);
drop policy if exists assessment_candidate_decide on assessment_candidate;
create policy assessment_candidate_decide on assessment_candidate for update
  using (state = 'invited' and assessment_reviews(id)) with check (assessment_reviews(id));

drop policy if exists assessment_task_read on assessment_task;
create policy assessment_task_read on assessment_task for select using (
  (assessment_staff_role() is not null and
    (published_at is not null or created_by = app_current_user()))
  or assessment_task_visible(id)
);
drop policy if exists assessment_task_create on assessment_task;
create policy assessment_task_create on assessment_task for insert with check (
  assessment_staff_role() is not null and created_by = app_current_user() and published_at is null
);
drop policy if exists assessment_task_publish on assessment_task;
create policy assessment_task_publish on assessment_task for update
  using (assessment_staff_role() is not null and created_by = app_current_user() and published_at is null)
  with check (assessment_staff_role() is not null and created_by = app_current_user());

drop policy if exists assessment_attachment_read on assessment_attachment;
create policy assessment_attachment_read on assessment_attachment for select using (
  exists (select 1 from assessment_task t where t.id = task_id)
);
drop policy if exists assessment_attachment_add on assessment_attachment;
create policy assessment_attachment_add on assessment_attachment for insert with check (
  assessment_staff_role() is not null and exists (
    select 1 from assessment_task t
     where t.id = task_id and t.created_by = app_current_user() and t.published_at is null
  )
);

drop policy if exists assessment_attempt_read on assessment_attempt;
create policy assessment_attempt_read on assessment_attempt for select using (
  (candidate_id = app_current_user() and assessment_active_candidate()) or assessment_reviews(candidate_id)
);
drop policy if exists assessment_attempt_claim on assessment_attempt;
create policy assessment_attempt_claim on assessment_attempt for insert with check (
  candidate_id = app_current_user() and assessment_active_candidate()
  and state = 'claimed' and assessment_task_visible(task_id)
);
drop policy if exists assessment_attempt_submit on assessment_attempt;
create policy assessment_attempt_submit on assessment_attempt for update
  using (candidate_id = app_current_user() and assessment_active_candidate() and state in ('claimed', 'changes_requested'))
  with check (candidate_id = app_current_user() and assessment_active_candidate() and state = 'submitted');
drop policy if exists assessment_attempt_decide on assessment_attempt;
create policy assessment_attempt_decide on assessment_attempt for update
  using (assessment_reviews(candidate_id)) with check (assessment_reviews(candidate_id));

drop policy if exists assessment_event_read on assessment_event;
create policy assessment_event_read on assessment_event for select using (
  exists (select 1 from assessment_attempt a where a.id = attempt_id)
);
drop policy if exists assessment_event_record on assessment_event;
create policy assessment_event_record on assessment_event for insert with check (
  actor_id = app_current_user() and exists (
    select 1 from assessment_attempt a where a.id = attempt_id and (
      (kind in ('claimed', 'submitted') and a.candidate_id = app_current_user() and assessment_active_candidate())
      or (kind in ('changes_requested', 'approved', 'released') and assessment_reviews(a.candidate_id))
    )
  )
);

-- These account transitions retain app_user's existing owner-only write boundary.
create or replace function assessment_preapprove_member(registration_email text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare new_id uuid;
begin
  if assessment_staff_role() is null or assessment_staff_role() not in ('cto', 'founder') then
    raise exception using errcode = '42501', message = 'Member pre-approval requires CTO or founder access.';
  end if;
  registration_email := lower(btrim(registration_email));
  if registration_email is null or registration_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
      or char_length(registration_email) > 254 then
    raise exception using errcode = '23514', message = 'Use a valid Google email address.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(registration_email, 0));
  if exists (select 1 from assessment_candidate where email = registration_email)
      or exists (select 1 from app_user where lower(email) = registration_email) then
    raise exception using errcode = '23505', message = 'An account or assessment invitation already uses this email.';
  end if;
  insert into app_user (email) values (registration_email) returning id into new_id;
  return new_id;
end;
$$;

drop function if exists assessment_confirm_internship(uuid);
create or replace function assessment_confirm_internship(subject uuid, checked_github_login text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare candidate assessment_candidate%rowtype;
declare new_id uuid;
begin
  if not assessment_reviews(subject) then
    raise exception using errcode = '42501', message = 'Confirmation requires the assigned lead, CTO, or founder.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(subject::text, 0));
  select * into candidate from assessment_candidate where id = subject for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'This assessment candidate is unavailable.';
  end if;
  if candidate.state = 'confirmed' then
    return candidate.member_id;
  end if;
  if candidate.state <> 'invited' or not exists (
    select 1 from assessment_attempt where candidate_id = subject and state = 'approved'
  ) then
    raise exception using errcode = '23514', message = 'Approve an assessment before confirming the internship.';
  end if;
  if candidate.github_login is distinct from checked_github_login then
    raise exception using errcode = '40001', message = 'The GitHub username changed. Refresh and check it again.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(candidate.email, 0));
  perform pg_advisory_xact_lock(hashtextextended('assessment:github:' || lower(candidate.github_login), 0));
  if exists (select 1 from app_user where lower(email) = candidate.email)
      or exists (select 1 from app_user where lower(gh_login) = lower(candidate.github_login)) then
    raise exception using errcode = '23505', message = 'A dashboard account already uses this email or GitHub username.';
  end if;
  insert into app_user (email, gh_login, gh_linked_at, role, agent_tier, lead_email, google_identity_sub)
    values (candidate.email, candidate.github_login, now(), 'member', 'week1',
      (select email from app_user where id = candidate.lead_id), candidate.google_identity_sub)
    returning id into new_id;
  update assessment_candidate
     set state = 'confirmed', member_id = new_id, decided_by = app_current_user(), decided_at = now()
   where id = subject;
  return new_id;
end;
$$;

revoke all on function assessment_staff_role(), assessment_active_candidate(), assessment_reviews(uuid),
  assessment_task_visible(uuid), assessment_own_history(), assessment_preapprove_member(text), assessment_confirm_internship(uuid, text) from public;
grant execute on function assessment_staff_role(), assessment_active_candidate(), assessment_reviews(uuid),
  assessment_task_visible(uuid), assessment_own_history(), assessment_preapprove_member(text), assessment_confirm_internship(uuid, text) to authenticated;
grant select, insert, update on assessment_candidate, assessment_task, assessment_attempt to authenticated;
grant select, insert on assessment_attachment, assessment_event to authenticated;
grant usage, select on sequence assessment_event_id_seq to authenticated;

-- Supabase provisions this schema. Local Postgres can exercise the rest of the migration.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('assessment-materials', 'assessment-materials', false, 20971520, array[
      'application/pdf', 'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ])
    on conflict (id) do update set public = false,
      file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  end if;
end;
$$;

commit;

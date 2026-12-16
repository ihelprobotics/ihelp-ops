-- Apply after schema-assessment.sql.
begin;

create or replace view leave_taken as
select l.user_id, extract(year from y.starts)::int as year,
  sum(case when l.half_day then 0.5
    else least(l.ends_on, (y.starts + interval '1 year - 1 day')::date)
      - greatest(l.starts_on, y.starts::date) + 1 end) as days
from leave_request l
cross join lateral generate_series(
  date_trunc('year', l.starts_on::timestamp),
  date_trunc('year', l.ends_on::timestamp),
  interval '1 year'
) as y(starts)
where l.status = 'approved' and l.kind in ('planned', 'unpaid')
group by l.user_id, extract(year from y.starts);

create or replace view team_upcoming_leave as
select r.id, r.user_id, coalesce(u.name, u.email) as name, u.pod,
       r.starts_on, r.ends_on, r.half_day
from leave_request r join app_user u on u.id = r.user_id
where r.status = 'approved' and u.active
  and r.ends_on >= (now() at time zone 'Asia/Kolkata')::date
  and r.starts_on <= (now() at time zone 'Asia/Kolkata')::date + 30;

create table if not exists leave_change_request (
  id uuid primary key default gen_random_uuid(),
  leave_id uuid not null references leave_request(id),
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on and ends_on - starts_on < 60),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  decided_by uuid references app_user(id),
  decided_at timestamptz
);
create unique index if not exists leave_change_one_pending on leave_change_request(leave_id) where status = 'pending';
alter table leave_change_request enable row level security;
drop policy if exists leave_change_read on leave_change_request;
create policy leave_change_read on leave_change_request for select using (
  exists (select 1 from leave_request r where r.id = leave_id)
);
grant select on leave_change_request to authenticated;

create or replace function leave_request_date_change(target uuid, start_day date, end_day date)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare request leave_request%rowtype; change_id uuid;
begin
  select * into request from leave_request where id = target and user_id = app_current_user()
    and status = 'approved' for update;
  if not found then raise exception using errcode = '42501', message = 'Choose your own approved leave request.'; end if;
  if start_day is null or end_day is null or end_day < start_day or end_day - start_day >= 60
    or (request.half_day and start_day <> end_day) then
    raise exception using errcode = '23514', message = 'Choose valid replacement dates.';
  end if;
  insert into leave_change_request (leave_id, starts_on, ends_on) values (target, start_day, end_day)
    returning id into change_id;
  return change_id;
end
$$;

create or replace function leave_decide_date_change(target uuid, decision text)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare change leave_change_request%rowtype; request leave_request%rowtype; viewer app_user%rowtype;
begin
  select * into viewer from app_user where id = app_current_user() and active;
  select * into change from leave_change_request where id = target for update;
  if not found or viewer.id is null then raise exception using errcode = '42501', message = 'This request is unavailable.'; end if;
  select * into request from leave_request where id = change.leave_id;
  if request.user_id = viewer.id or (
    viewer.role not in ('cto','founder') and not (
      viewer.role = 'lead' and coalesce(lower(viewer.email) = (select lower(lead_email) from app_user where id = request.user_id), false)
    )
  ) then raise exception using errcode = '42501', message = 'Assign this decision to the requester’s lead or an administrator.'; end if;
  if change.status <> 'pending' or request.status <> 'approved' or decision not in ('approved','rejected') then
    raise exception using errcode = '23514', message = 'This change has already been decided. Refresh Leave.';
  end if;
  if decision = 'approved' then
    perform pg_advisory_xact_lock(hashtextextended('leave:' || request.user_id::text, 0));
    if exists (select 1 from leave_request r where r.user_id = request.user_id and r.id <> request.id
      and r.status in ('pending','approved') and r.starts_on <= change.ends_on and r.ends_on >= change.starts_on)
    then raise exception using errcode = '23514', message = 'The new dates overlap another leave request.'; end if;
    update leave_request set starts_on = change.starts_on, ends_on = change.ends_on where id = request.id;
  end if;
  update leave_change_request set status = decision, decided_by = viewer.id, decided_at = now() where id = target;
  return decision;
end
$$;
revoke all on function leave_request_date_change(uuid, date, date), leave_decide_date_change(uuid, text) from public;
grant execute on function leave_request_date_change(uuid, date, date), leave_decide_date_change(uuid, text) to authenticated;

alter table assessment_task add column if not exists archived_at timestamptz;
alter table assessment_task add column if not exists revised_at timestamptz;
alter table assessment_task add column if not exists replaces_task_id uuid references assessment_task(id);
alter table assessment_attachment add column if not exists object_task_id uuid;
alter table assessment_attachment add column if not exists object_attachment_id uuid;

create table if not exists assessment_original_briefing (
  attempt_id uuid primary key references assessment_attempt(id) on delete cascade,
  briefing_id uuid not null references assessment_task(id)
);
alter table assessment_original_briefing enable row level security;
grant select on assessment_original_briefing to authenticated;
create index if not exists assessment_original_briefing_task_idx on assessment_original_briefing(briefing_id);

create or replace function assessment_reads_briefing(attempt uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from assessment_attempt a join assessment_candidate c on c.id = a.candidate_id
    where a.id = attempt and (assessment_reviews(c.id)
      or (c.id = app_current_user() and assessment_active_candidate())
      or (c.state = 'confirmed' and c.member_id = app_current_user() and exists (
        select 1 from app_user u where u.id = c.member_id and u.active and u.role = app_current_role()
      ))
    )
  )
$$;
create or replace function assessment_original_briefing_visible(briefing uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from assessment_original_briefing b where b.briefing_id = briefing
    and assessment_reads_briefing(b.attempt_id))
$$;
revoke all on function assessment_reads_briefing(uuid), assessment_original_briefing_visible(uuid) from public;
grant execute on function assessment_reads_briefing(uuid), assessment_original_briefing_visible(uuid) to authenticated;
drop policy if exists assessment_original_briefing_read on assessment_original_briefing;
create policy assessment_original_briefing_read on assessment_original_briefing for select
  using (assessment_reads_briefing(attempt_id));

create or replace function assessment_manages_task(creator uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(assessment_staff_role() in ('cto', 'founder')
    or (assessment_staff_role() = 'lead' and creator = app_current_user()), false)
$$;

create or replace function assessment_task_can_edit(task uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from assessment_task t where t.id = task and t.published_at is not null
      and t.archived_at is null and t.replaces_task_id is null
      and assessment_manages_task(t.created_by)
  )
$$;

create or replace function assessment_task_visible(task uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select assessment_active_candidate() and exists (
    select 1 from assessment_task t
    where t.id = task and t.published_at is not null and t.replaces_task_id is null
      and (exists (
        select 1 from assessment_attempt a
        where a.task_id = task and a.candidate_id = app_current_user() and a.state <> 'released'
      ) or (
        t.archived_at is null
        and not exists (select 1 from assessment_attempt a where a.task_id = task and a.state <> 'released')
        and not exists (select 1 from assessment_attempt a where a.candidate_id = app_current_user() and a.state = 'approved')
      ))
  )
$$;

create or replace function assessment_manage_published(target uuid, operation text, revision uuid default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  original assessment_task%rowtype;
  draft assessment_task%rowtype;
  briefing uuid;
  replacing_files boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended(target::text, 0));
  select * into original from assessment_task where id = target for update;
  if not found or original.published_at is null or original.replaces_task_id is not null
    or not assessment_manages_task(original.created_by) then
    raise exception using errcode = 'P0002', message = 'This published task is unavailable to you.';
  end if;
  if operation in ('archive', 'restore') then
    update assessment_task
    set archived_at = case when operation = 'archive' then coalesce(archived_at, now()) else null end
    where id = target;
    return target;
  end if;
  if operation is distinct from 'revise' or original.archived_at is not null then
    raise exception using errcode = '23514', message = 'Choose a published task that can still be revised.';
  end if;
  select * into draft from assessment_task where id = revision and replaces_task_id = target
    and created_by = app_current_user() for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'This revision draft is unavailable to you.';
  end if;
  if draft.published_at is not null then return target; end if;
  if original.revised_at > draft.created_at then
    raise exception using errcode = '40001', message = 'This task was revised after the draft was created.';
  end if;
  replacing_files := exists (select 1 from assessment_attachment where task_id = revision);
  if exists (select 1 from assessment_attempt a where a.task_id = target
    and not exists (select 1 from assessment_original_briefing b where b.attempt_id = a.id)) then
    briefing := gen_random_uuid();
    insert into assessment_task (id, title, instructions, created_by, published_at, replaces_task_id)
      values (briefing, original.title, original.instructions, original.created_by, original.published_at, target);
    insert into assessment_original_briefing (attempt_id, briefing_id)
      select id, briefing from assessment_attempt where task_id = target on conflict (attempt_id) do nothing;
    if replacing_files then
      update assessment_attachment set object_task_id = coalesce(object_task_id, target), task_id = briefing
      where task_id = target;
    else
      insert into assessment_attachment (task_id, position, filename, content_type, size_bytes, object_task_id, object_attachment_id)
        select briefing, position, filename, content_type, size_bytes,
          coalesce(object_task_id, target), coalesce(object_attachment_id, id)
        from assessment_attachment where task_id = target;
    end if;
  end if;
  update assessment_task set title = draft.title, instructions = draft.instructions, revised_at = clock_timestamp() where id = target;
  if replacing_files then
    delete from assessment_attachment where task_id = target;
    update assessment_attachment set object_task_id = revision, task_id = target where task_id = revision;
  end if;
  update assessment_task set published_at = now() where id = revision;
  return target;
end
$$;

create or replace function assessment_delete_unused_draft(target uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare draft assessment_task%rowtype;
begin
  select * into draft from assessment_task where id = target for update;
  if not found or draft.published_at is not null or not assessment_manages_task(draft.created_by) then
    raise exception using errcode = 'P0002', message = 'This unpublished draft is unavailable to you.';
  end if;
  delete from assessment_attachment where task_id = target;
  delete from assessment_task where id = target;
  return target;
end
$$;

drop policy if exists assessment_task_read on assessment_task;
create policy assessment_task_read on assessment_task for select using (
  (assessment_staff_role() is not null and (
    (published_at is not null and replaces_task_id is null) or assessment_manages_task(created_by)
  )) or assessment_task_visible(id) or assessment_original_briefing_visible(id)
);

revoke all on function assessment_manages_task(uuid), assessment_task_can_edit(uuid), assessment_manage_published(uuid, text, uuid),
  assessment_delete_unused_draft(uuid) from public;
grant execute on function assessment_manages_task(uuid), assessment_task_can_edit(uuid), assessment_manage_published(uuid, text, uuid),
  assessment_delete_unused_draft(uuid) to authenticated;

create table if not exists assessment_registration_change (
  id bigint generated always as identity primary key,
  candidate_id uuid not null references assessment_candidate(id),
  actor_id uuid not null references app_user(id),
  operation text not null check (operation in ('email', 'reviewer', 'reopened')),
  old_value text not null,
  new_value text not null,
  created_at timestamptz not null default now()
);
alter table assessment_registration_change enable row level security;
drop policy if exists assessment_registration_change_read on assessment_registration_change;
create policy assessment_registration_change_read on assessment_registration_change for select using (assessment_reviews(candidate_id));
grant select on assessment_registration_change to authenticated;

create or replace function assessment_change_registration(target uuid, operation text, new_value text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  candidate assessment_candidate%rowtype;
  previous text;
  new_lead uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(target::text, 0));
  select * into candidate from assessment_candidate where id = target for update;
  if not found or not assessment_reviews(target) then
    raise exception using errcode = 'P0002', message = 'This candidate is unavailable to you.';
  end if;
  if operation = 'email' then
    if candidate.state <> 'invited' or candidate.google_identity_sub is not null then
      raise exception using errcode = '23514', message = 'The email can be corrected before the candidate signs in.';
    end if;
    new_value := lower(btrim(new_value));
    if new_value is null or new_value !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or length(new_value) > 254 then
      raise exception using errcode = '23514', message = 'Enter a valid Google email address.';
    end if;
    previous := candidate.email;
    if previous = new_value then return; end if;
    perform pg_advisory_xact_lock(hashtextextended(new_value, 0));
    if exists (select 1 from app_user where lower(email) = new_value)
      or exists (select 1 from assessment_candidate where email = new_value) then
      raise exception using errcode = '23505', message = 'This Google email is already registered.';
    end if;
    update assessment_candidate set email = new_value where id = target;
  elsif operation = 'reviewer' then
    if assessment_staff_role() not in ('cto', 'founder') or candidate.state <> 'invited' then
      raise exception using errcode = '42501', message = 'Reviewer reassignment requires an active invitation and CTO or founder access.';
    end if;
    select id into new_lead from app_user where id = new_value::uuid and active and role in ('lead', 'cto', 'founder');
    if not found then
      raise exception using errcode = '23514', message = 'Choose an active reviewer.';
    end if;
    previous := candidate.lead_id::text;
    if previous = new_value then return; end if;
    update assessment_candidate set lead_id = new_lead where id = target;
  elsif operation = 'reopened' then
    if candidate.state not in ('declined', 'withdrawn') or exists (
      select 1 from assessment_attempt where candidate_id = target and state = 'approved'
    ) then
      raise exception using errcode = '23514', message = 'This invitation cannot be reopened after approval or confirmation.';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(candidate.email, 0));
    if exists (select 1 from app_user where lower(email) = candidate.email) then
      raise exception using errcode = '23505', message = 'A dashboard account now uses this email.';
    end if;
    previous := candidate.state;
    new_value := 'invited';
    update assessment_candidate set state = 'invited', decided_by = null, decided_at = null where id = target;
  else
    raise exception using errcode = '23514', message = 'Choose a valid invitation change.';
  end if;
  insert into assessment_registration_change (candidate_id, actor_id, operation, old_value, new_value)
  values (target, app_current_user(), operation, previous, new_value);
end
$$;

create or replace function assessment_candidate_reviewer()
returns table (name text, email text) language sql stable security definer set search_path = public, pg_temp as $$
  select u.name, u.email
  from assessment_candidate c join app_user u on u.id = c.lead_id
  where c.id = app_current_user() and assessment_active_candidate() and u.active
$$;

revoke all on function assessment_change_registration(uuid, text, text), assessment_candidate_reviewer() from public;
grant execute on function assessment_change_registration(uuid, text, text), assessment_candidate_reviewer() to authenticated;

create or replace function assessment_github_conflict(username text, candidate uuid default null)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select assessment_staff_role() is not null and (
    exists (select 1 from app_user where lower(gh_login) = lower(username))
    or exists (select 1 from assessment_candidate c where lower(c.github_login) = lower(username)
      and c.id is distinct from candidate and c.state = 'invited')
  )
$$;
revoke all on function assessment_github_conflict(text, uuid) from public;
grant execute on function assessment_github_conflict(text, uuid) to authenticated;

create or replace function assessment_own_history()
returns table (id uuid, title text, state text, events jsonb)
language sql stable security definer set search_path = public, pg_temp as $$
  select a.id, t.title, a.state, coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id::text, 'kind', e.kind, 'note', e.note, 'work_url', e.work_url, 'created_at', e.created_at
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

create table if not exists plan_issue_publication (
  requester_id uuid not null references app_user(id),
  repo text not null,
  item_id uuid not null,
  state text not null check (state in ('sending', 'rejected', 'created')),
  issue_number int,
  issue_url text,
  started_at timestamptz not null default now(),
  primary key (requester_id, repo, item_id)
);
alter table plan_issue_publication enable row level security;

alter table agent_run add column if not exists dispatch_expired boolean not null default false;

alter table chat_thread add column if not exists archived_at timestamptz;
drop policy if exists chat_thread_archive_own on chat_thread;
create policy chat_thread_archive_own on chat_thread for update to authenticated
  using (user_id = app_current_user()) with check (user_id = app_current_user());
revoke update on chat_thread from public, authenticated;
grant update (archived_at) on chat_thread to authenticated;

commit;

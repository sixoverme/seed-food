-- People and sign-in links.
--
-- There is no public signup. An admin makes a single-use link and texts it.
-- The person opens it and sets their own password. Someone who is locked out
-- gets a new link for the same person, which sets a new password and signs
-- out their old devices.
--
-- The claim Edge Function is the only thing that creates accounts. It calls
-- take_invite, add_person, release_invite and end_sessions as the service role.

create table people (
  id          uuid primary key references auth.users (id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 60),
  email       text not null,
  role        text not null default 'volunteer' check (role in ('admin', 'volunteer')),
  active      boolean not null default true,
  invited_by  uuid references people (id) on delete set null,
  created_at  timestamptz not null default now()
);

-- A link is either for a new person (role set) or a fresh password for
-- someone who already exists (person_id set). Never both.

create table invites (
  code        text primary key default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  label       text check (length(label) <= 60),
  role        text check (role in ('admin', 'volunteer')),
  person_id   uuid references people (id) on delete cascade,
  created_by  uuid references people (id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '14 days',
  claimed_at  timestamptz,
  claimed_by  uuid references people (id) on delete set null,
  check ((role is null) <> (person_id is null))
);

create index invites_open_idx on invites (expires_at) where claimed_at is null;


-- ── who is asking ────────────────────────────────────────────────────────────

create function is_member() returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from people where id = auth.uid() and active)
$$;

create function is_admin() returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from people where id = auth.uid() and active and role = 'admin')
$$;


-- ── row rules ────────────────────────────────────────────────────────────────

-- Everyone signed in sees the crew list, so the app can say who logged what.
-- Only admins change it, and only name, role and active.

alter table people enable row level security;
create policy people_read on people for select using (is_member());
create policy people_admin on people for update using (is_admin()) with check (is_admin());
revoke all on people from anon, authenticated;
grant select on people to authenticated;
grant update (name, role, active) on people to authenticated;

alter table invites enable row level security;
create policy invites_read on invites for select using (is_admin());
revoke all on invites from anon, authenticated;
grant select on invites to authenticated;

-- Seed always keeps one working admin.

create function keep_an_admin() returns trigger
  language plpgsql set search_path = public as $$
begin
  if old.role = 'admin' and old.active
     and not (new.role = 'admin' and new.active)
     and not exists (select 1 from people where role = 'admin' and active and id <> old.id) then
    raise exception 'Seed needs at least one admin.';
  end if;
  return new;
end $$;

create trigger people_keep_an_admin before update on people
  for each row execute function keep_an_admin();


-- ── admin actions ────────────────────────────────────────────────────────────

create function make_invite(p_role text, p_label text default null) returns text
  language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not is_admin() then raise exception 'Only admins can invite people.'; end if;
  insert into invites (role, label, created_by)
  values (p_role, nullif(trim(p_label), ''), auth.uid())
  returning code into c;
  return c;
end $$;

-- A new link for someone who already has an account. Their older open links
-- stop working so only the newest one can set a password.

create function make_link(p_person uuid) returns text
  language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not is_admin() then raise exception 'Only admins can make sign-in links.'; end if;
  if not exists (select 1 from people where id = p_person and active) then
    raise exception 'Turn their access back on first.';
  end if;
  update invites set expires_at = now()
   where person_id = p_person and claimed_at is null and expires_at > now();
  insert into invites (person_id, label, created_by)
  select p_person, name, auth.uid() from people where id = p_person
  returning code into c;
  return c;
end $$;

create function cancel_invite(p_code text) returns void
  language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only admins can cancel links.'; end if;
  update invites set expires_at = now() where code = p_code and claimed_at is null;
end $$;

revoke execute on function make_invite(text, text), make_link(uuid), cancel_invite(text) from public, anon;
grant execute on function make_invite(text, text), make_link(uuid), cancel_invite(text) to authenticated;


-- ── the join page ────────────────────────────────────────────────────────────

-- Anyone holding a live code may learn what it is for. The code is the secret.

create function invite_info(p_code text) returns json
  language sql stable security definer set search_path = public as $$
  select json_build_object(
    'kind',  case when i.person_id is null then 'new' else 'relink' end,
    'role',  coalesce(i.role, p.role),
    'name',  p.name,
    'email', p.email)
    from invites i left join people p on p.id = i.person_id
   where i.code = p_code and i.claimed_at is null and i.expires_at > now()
     and (i.person_id is null or p.active)
$$;

revoke execute on function invite_info(text) from public;
grant execute on function invite_info(text) to anon, authenticated;


-- ── claiming, service role only ──────────────────────────────────────────────

-- One UPDATE with the open-link test in its WHERE, so two people opening the
-- same forwarded link cannot both get in.

create function take_invite(p_code text) returns json
  language sql security definer set search_path = public as $$
  with taken as (
    update invites set claimed_at = now()
     where code = p_code and claimed_at is null and expires_at > now()
    returning *)
  select json_build_object(
    'code', t.code, 'role', t.role, 'person_id', t.person_id, 'created_by', t.created_by,
    'email', p.email, 'active', p.active)
    from taken t left join people p on p.id = t.person_id
$$;

-- Puts a link back when the account step after take_invite fails.

create function release_invite(p_code text) returns void
  language sql security definer set search_path = public as $$
  update invites set claimed_at = null, claimed_by = null where code = p_code
$$;

create function add_person(p_id uuid, p_name text, p_email text, p_code text) returns void
  language plpgsql security definer set search_path = public as $$
declare inv invites;
begin
  select * into inv from invites where code = p_code and claimed_at is not null and claimed_by is null and role is not null;
  if not found then raise exception 'invite not taken'; end if;
  insert into people (id, name, email, role, invited_by)
  values (p_id, trim(p_name), lower(trim(p_email)), inv.role, inv.created_by);
  update invites set claimed_by = p_id where code = p_code;
end $$;

-- Signs a person out everywhere. Their refresh tokens go with the sessions.

create function end_sessions(p_user uuid, p_code text) returns void
  language sql security definer set search_path = public as $$
  delete from auth.sessions where user_id = p_user;
  update invites set claimed_by = p_user where code = p_code;
$$;

revoke execute on function take_invite(text), release_invite(text),
  add_person(uuid, text, text, text), end_sessions(uuid, text) from public, anon, authenticated;
grant execute on function take_invite(text), release_invite(text),
  add_person(uuid, text, text, text), end_sessions(uuid, text) to service_role;


-- ── first admin ──────────────────────────────────────────────────────────────

-- Daniel claims this one, then invites Elizabeth from the People screen.
--   select code from invites where label = 'first admin' and claimed_at is null;

insert into invites (role, label, expires_at) values ('admin', 'first admin', now() + interval '30 days');

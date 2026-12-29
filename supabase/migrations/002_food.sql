-- Food: donors, intakes, store spots, fridge boxes, drop-offs, compost.
--
-- Every time food changes places it is one row in `events`. What sits in a
-- store spot, a fridge box, or the compost bin is what went in minus what came
-- out (the `stock` view). The grant spreadsheets read the same rows.
--
-- Food moves only through the functions in this file, so amounts always add
-- up. Nobody writes `events` directly.


-- ── drivers ──────────────────────────────────────────────────────────────────

-- Partner-org drivers sign in too. They see the boxes going out and the
-- drop-off steps. They never see client names, donors, or the crew list.

alter table people drop constraint people_role_check;
alter table people add constraint people_role_check check (role in ('admin', 'volunteer', 'driver'));
alter table people add column org text check (length(org) <= 80);
grant update (org) on people to authenticated;

alter table invites drop constraint invites_role_check;
alter table invites add constraint invites_role_check check (role in ('admin', 'volunteer', 'driver'));
alter table invites add column org text check (length(org) <= 80);

create function is_staff() returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from people where id = auth.uid() and active and role in ('admin', 'volunteer'))
$$;

drop policy people_read on people;
create policy people_read on people for select using (is_staff() or (id = auth.uid() and is_member()));

drop function make_invite(text, text);
create function make_invite(p_role text, p_label text default null, p_org text default null) returns text
  language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not is_admin() then raise exception 'Only admins can invite people.'; end if;
  insert into invites (role, label, org, created_by)
  values (p_role, nullif(trim(p_label), ''), nullif(trim(p_org), ''), auth.uid())
  returning code into c;
  return c;
end $$;

revoke execute on function make_invite(text, text, text) from public, anon;
grant execute on function make_invite(text, text, text) to authenticated;

create or replace function add_person(p_id uuid, p_name text, p_email text, p_code text) returns void
  language plpgsql security definer set search_path = public as $$
declare inv invites;
begin
  select * into inv from invites where code = p_code and claimed_at is not null and claimed_by is null and role is not null;
  if not found then raise exception 'invite not taken'; end if;
  insert into people (id, name, email, role, org, invited_by)
  values (p_id, trim(p_name), lower(trim(p_email)), inv.role, inv.org, inv.created_by);
  update invites set claimed_by = p_id where code = p_code;
end $$;


-- ── vocabulary ───────────────────────────────────────────────────────────────

-- Seed works on Chattanooga time. A sort at 9pm counts for that day.

create function seed_today() returns date
  language sql stable as $$ select (now() at time zone 'America/New_York')::date $$;

-- Feeding America's retail donation categories, plus Other with a typed kind.

create function is_kind(k text) returns boolean
  language sql immutable as $$
  select k in ('bakery', 'produce', 'refrig', 'frozen', 'meat', 'grocery', 'nonfood', 'other')
$$;


-- ── tables ───────────────────────────────────────────────────────────────────

-- Grant reports count food by organization. A person who gives on their own
-- goes in by their full name. Archived donors keep their history.

create table donors (
  id          uuid primary key default gen_random_uuid(),
  org         text check (length(org) <= 120),
  kind        text check (length(kind) <= 40),
  address     text check (length(address) <= 200),
  contact     text check (length(contact) <= 120),
  reach       text check (length(reach) <= 200),
  aka         text[] not null default '{}',
  archived_at date,
  created_by  uuid references people (id) on delete set null,
  created_at  timestamptz not null default now(),
  check (coalesce(trim(org), '') <> '' or coalesce(trim(contact), '') <> '')
);

create table intakes (
  id          uuid primary key default gen_random_uuid(),
  on_date     date not null,
  donor_id    uuid references donors (id),
  wrote       text check (length(wrote) <= 120),
  created_by  uuid references people (id) on delete set null,
  created_at  timestamptz not null default now()
);

create index intakes_date_idx on intakes (on_date);
create index intakes_donor_idx on intakes (donor_id);

-- weigh = the whole lot on the scale, in lb. count = how many x what one weighs.
-- scan = how many of a barcode with a known net weight. sheet = imported from
-- the old spreadsheet, pounds estimated from the container.
-- per_pack is how many pieces one package holds. lb_per is what one unit
-- weighs, and stays empty on counted food until someone weighs one.

create table lines (
  id          bigint generated always as identity primary key,
  intake_id   uuid not null references intakes (id) on delete cascade,
  item        text not null check (length(trim(item)) between 1 and 80),
  kind        text not null check (is_kind(kind)),
  other_kind  text check (length(other_kind) <= 40),
  how         text not null check (how in ('weigh', 'count', 'scan', 'sheet')),
  qty         numeric not null check (qty > 0),
  unit        text not null check (length(unit) between 1 and 20),
  per_pack    numeric check (per_pack > 0),
  lb_per      numeric check (lb_per > 0),
  upc         text,
  note        text check (length(note) <= 120),
  check (kind <> 'other' or coalesce(trim(other_kind), '') <> ''),
  check (case how when 'weigh' then unit = 'lb' and lb_per is not distinct from 1
                  when 'sheet' then true
                  else unit <> 'lb' end)
);

create index lines_intake_idx on lines (intake_id);

-- Barcodes Seed has logged. A new one is typed in once and remembered.

create table products (
  upc         text primary key check (upc ~ '^[0-9]{8,14}$'),
  item        text not null check (length(trim(item)) between 1 and 80),
  kind        text not null check (is_kind(kind)),
  other_kind  text check (length(other_kind) <= 40),
  unit        text not null default 'each' check (unit <> 'lb'),
  per_pack    numeric check (per_pack > 0),
  lb_per      numeric check (lb_per > 0),
  found       text check (length(found) <= 200),
  created_by  uuid references people (id) on delete set null,
  created_at  timestamptz not null default now()
);

-- A shelf, fridge, rack, or bin in Seed's store. Removing one hides it and
-- keeps its name for old records. Only an empty spot can be removed.

create table spots (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 1 and 60),
  kinds       text[] not null default '{}'
              check (kinds <@ array['bakery', 'produce', 'refrig', 'frozen', 'meat', 'grocery', 'nonfood']),
  counted_at  timestamptz,
  removed_at  timestamptz,
  created_at  timestamptz not null default now()
);

-- One box per fridge or blessing box on the live map. The fridge's name and
-- address are copied in when its first box starts. An out box is in a car and
-- stays shut until its drop-off closes.

create table boxes (
  fridge_id   uuid primary key,
  name        text not null check (length(trim(name)) between 1 and 120),
  addr        text check (length(addr) <= 200),
  state       text not null default 'packing' check (state in ('packing', 'ready', 'out')),
  taken_by    uuid references people (id) on delete set null,
  changed_at  timestamptz not null default now()
);

create table drops (
  id            uuid primary key default gen_random_uuid(),
  fridge_id     uuid not null,
  fridge_name   text not null,
  fridge_addr   text,
  on_date       date not null default seed_today(),
  at            timestamptz not null default now(),
  by            uuid references people (id) on delete set null,
  org           text,
  status        text not null check (status in ('stocked', 'low', 'empty')),
  photo         text not null,
  checks        jsonb not null default '{}',
  note          text check (length(note) <= 500),
  lb            numeric not null default 0,
  map_posted_at timestamptz,
  map_error     text check (length(map_error) <= 500)
);

create index drops_date_idx on drops (on_date);

create table pickups (
  id          uuid primary key default gen_random_uuid(),
  on_date     date not null default seed_today(),
  at          timestamptz not null default now(),
  lb          numeric not null check (lb >= 0),
  who         text check (length(who) <= 80),
  by          uuid references people (id) on delete set null
);

-- From and to:
--   line     a new intake line, being sorted (from_id = line id)
--   spot     a store spot (id = spot id)
--   box      a fridge box (id = fridge id)
--   compost  the compost bin
--   clients  went home with a client: scanned out, or a lower count
--   fridge   dropped in a fridge on a drop-off
--   pickup   hauled off by the compost people
--   adjust   a count that came out higher or lower than what was logged
-- lb_per is what one unit weighs, so pounds = amt x lb_per. It's empty for
-- food nobody has weighed yet.

create table events (
  id          bigint generated always as identity primary key,
  on_date     date not null default seed_today(),
  at          timestamptz not null default now(),
  by          uuid references people (id) on delete set null,
  item        text not null,
  kind        text not null check (is_kind(kind)),
  other_kind  text,
  unit        text not null,
  lb_per      numeric check (lb_per > 0),
  amt         numeric not null check (amt > 0),
  from_kind   text not null check (from_kind in ('line', 'spot', 'box', 'compost', 'adjust')),
  from_id     text,
  to_kind     text not null check (to_kind in ('spot', 'box', 'compost', 'clients', 'fridge', 'pickup', 'adjust')),
  to_id       text,
  how         text check (how in ('scan', 'count')),
  line_id     bigint references lines (id),
  drop_id     uuid references drops (id),
  pickup_id   uuid references pickups (id),
  check ((from_kind = 'line') = (line_id is not null))
);

create index events_date_idx on events (on_date);
create index events_from_idx on events (from_kind, from_id);
create index events_to_idx on events (to_kind, to_id);
create index events_line_idx on events (line_id) where line_id is not null;

-- Today's appointments from Elizabeth's Google booking page. Names stay in the
-- app and never go out in a spreadsheet.

create table appointments (
  id          text primary key,
  starts_at   timestamptz not null,
  name        text not null default '' check (length(name) <= 120),
  cancelled   boolean not null default false,
  done_at     timestamptz,
  done_by     uuid references people (id) on delete set null,
  updated_at  timestamptz not null default now()
);

create index appointments_start_idx on appointments (starts_at);


-- ── views ────────────────────────────────────────────────────────────────────

-- What is in each spot, box, and the bin right now. The same item in the same
-- unit is one row, whatever line it came from. If only some of it has a weight,
-- the rest borrows that weight. If none does, lb is empty.

create view stock with (security_invoker = true) as
  with flow as (
    select to_kind as place, to_id as place_id, item, kind, other_kind, unit, amt, amt * lb_per as lb, at
      from events where to_kind in ('spot', 'box', 'compost')
    union all
    select from_kind, from_id, item, kind, other_kind, unit, -amt, -amt * lb_per, at
      from events where from_kind in ('spot', 'box', 'compost'))
  select place, place_id, lower(item) as key, unit,
         (array_agg(item order by at desc))[1] as item,
         (array_agg(kind order by at desc))[1] as kind,
         (array_agg(other_kind order by at desc))[1] as other_kind,
         round(sum(amt), 3) as amt,
         case when bool_and(lb is not null) then round(sum(lb), 3)
              else round(sum(amt) * (sum(lb) filter (where amt > 0))
                         / (sum(amt) filter (where amt > 0 and lb is not null)), 3) end as lb
    from flow
   group by place, place_id, lower(item), unit
  having round(sum(amt), 3) > 0;

-- New lines with food that has no place yet, and the parts sorted so far.
-- Lines from the old spreadsheet were put away long ago and never show here.

create view to_sort with (security_invoker = true) as
  select l.id, l.intake_id, i.on_date, i.donor_id, l.item, l.kind, l.other_kind, l.how,
         l.qty, l.unit, l.per_pack, l.lb_per, l.qty - coalesce(p.amt, 0) as amt_left, coalesce(p.parts, '[]') as parts
    from lines l
    join intakes i on i.id = l.intake_id
    left join lateral (
      select sum(e.amt) as amt,
             json_agg(json_build_object('id', e.id, 'to_kind', e.to_kind, 'to_id', e.to_id, 'amt', e.amt) order by e.id) as parts
        from events e where e.line_id = l.id) p on true
   where l.how <> 'sheet' and l.qty - coalesce(p.amt, 0) > 0;

-- Households served, one row per day. Counts only.

create view visits with (security_invoker = true) as
  select (starts_at at time zone 'America/New_York')::date as on_date,
         count(*) filter (where not cancelled) as booked,
         count(*) filter (where not cancelled and done_at is not null) as done
    from appointments
   group by 1;


-- ── row rules ────────────────────────────────────────────────────────────────

alter table donors enable row level security;
create policy donors_staff on donors for all using (is_staff()) with check (is_staff());
revoke all on donors from anon, authenticated;
grant select, insert, update (org, kind, address, contact, reach, aka, archived_at) on donors to authenticated;

alter table intakes enable row level security;
create policy intakes_staff on intakes for select using (is_staff());
revoke all on intakes from anon, authenticated;
grant select on intakes to authenticated;

alter table lines enable row level security;
create policy lines_staff on lines for select using (is_staff());
revoke all on lines from anon, authenticated;
grant select on lines to authenticated;

alter table products enable row level security;
create policy products_staff on products for all using (is_staff()) with check (is_staff());
revoke all on products from anon, authenticated;
grant select, insert, update (item, kind, other_kind, unit, per_pack, lb_per, found) on products to authenticated;

alter table spots enable row level security;
create policy spots_staff on spots for all using (is_staff()) with check (is_staff());
revoke all on spots from anon, authenticated;
grant select, insert, update (name, kinds, removed_at) on spots to authenticated;

alter table boxes enable row level security;
create policy boxes_staff on boxes for select using (is_staff());
revoke all on boxes from anon, authenticated;
grant select on boxes to authenticated;

alter table drops enable row level security;
create policy drops_read on drops for select using (is_staff() or by = auth.uid());
revoke all on drops from anon, authenticated;
grant select on drops to authenticated;

alter table pickups enable row level security;
create policy pickups_staff on pickups for select using (is_staff());
revoke all on pickups from anon, authenticated;
grant select on pickups to authenticated;

alter table events enable row level security;
create policy events_staff on events for select using (is_staff());
revoke all on events from anon, authenticated;
grant select on events to authenticated;

alter table appointments enable row level security;
create policy appointments_staff on appointments for select using (is_staff());
revoke all on appointments from anon, authenticated;
grant select on appointments to authenticated;

revoke all on stock, visits, to_sort from anon, authenticated;
grant select on stock, visits, to_sort to authenticated;

-- A spot comes off the list only when nothing is in it.

create function spot_removable() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if new.removed_at is not null and old.removed_at is null
     and exists (select 1 from stock where place = 'spot' and place_id = old.id::text) then
    raise exception 'Move everything out before you remove it.';
  end if;
  return new;
end $$;

create trigger spots_removable before update on spots
  for each row execute function spot_removable();


-- ── inside helpers ───────────────────────────────────────────────────────────

create function held(p_place text, p_id text, p_item text, p_unit text)
  returns table (item text, kind text, other_kind text, amt numeric, lb numeric)
  language sql stable security definer set search_path = public as $$
  select item, kind, other_kind, amt, lb from stock
   where place = p_place and place_id is not distinct from p_id
     and key = lower(trim(p_item)) and unit = p_unit
$$;

-- Checks a place food can go to and returns its id. A fridge's box starts here
-- the first time food goes to it.

create function open_place(p_kind text, p_id text, p_name text, p_addr text) returns text
  language plpgsql security definer set search_path = public as $$
declare st text;
begin
  if p_kind = 'compost' then return null; end if;
  if p_kind = 'spot' then
    if not exists (select 1 from spots where id::text = p_id and removed_at is null) then
      raise exception 'That spot is gone. Pick another.';
    end if;
    return p_id;
  end if;
  if p_kind <> 'box' then raise exception 'Food can go to a spot, a fridge box, or compost.'; end if;
  select state into st from boxes where fridge_id::text = p_id for update;
  if not found then
    if coalesce(trim(p_name), '') = '' then raise exception 'Which fridge is this box for?'; end if;
    insert into boxes (fridge_id, name, addr) values (p_id::uuid, trim(p_name), nullif(trim(p_addr), ''));
  elsif st = 'out' then
    raise exception 'That box is out for delivery.';
  end if;
  return p_id;
end $$;

-- A box with nothing left goes back to packing.

create function settle_box(p_id text) returns void
  language sql security definer set search_path = public as $$
  update boxes set state = 'packing', changed_at = now()
   where fridge_id::text = p_id and state <> 'packing'
     and not exists (select 1 from stock where place = 'box' and place_id = p_id)
$$;

create function box_shut(p_id text) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from boxes where fridge_id::text = p_id and state = 'out')
$$;

revoke execute on function held(text, text, text, text), open_place(text, text, text, text),
  settle_box(text), box_shut(text), spot_removable() from public, anon, authenticated;


-- ── intake ───────────────────────────────────────────────────────────────────

-- p_lines: [{item, kind, other_kind, how, qty, unit, per_pack, lb_per, upc, note}]

create function save_intake(p_date date, p_donor uuid, p_lines jsonb) returns uuid
  language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not is_staff() then raise exception 'Only Seed''s crew can log food.'; end if;
  if p_date is null or p_date > seed_today() then raise exception 'Pick a date that isn''t in the future.'; end if;
  if not exists (select 1 from donors where id = p_donor) then raise exception 'Pick who it''s from.'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one line.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) e where coalesce(e->>'how', '') not in ('weigh', 'count', 'scan')) then
    raise exception 'Each line is weighed, counted, or scanned.';
  end if;
  insert into intakes (on_date, donor_id, created_by) values (p_date, p_donor, auth.uid()) returning id into v;
  insert into lines (intake_id, item, kind, other_kind, how, qty, unit, per_pack, lb_per, upc, note)
  select v, trim(x.item), x.kind, nullif(trim(x.other_kind), ''), x.how, x.qty, trim(x.unit), x.per_pack, x.lb_per,
         nullif(trim(x.upc), ''), nullif(trim(x.note), '')
    from jsonb_to_recordset(p_lines)
      as x(item text, kind text, other_kind text, how text, qty numeric, unit text, per_pack numeric, lb_per numeric, upc text, note text);
  update donors set archived_at = null where id = p_donor and archived_at is not null;
  return v;
end $$;

-- Someone weighed one. Fills the weight in on every line of that item in the
-- same package that has none, and wherever that food has gone since. Weights
-- already typed stay as they are. Returns how many lines it filled in.

create function set_weight(p_line bigint, p_lb_per numeric) returns int
  language plpgsql security definer set search_path = public as $$
declare l lines; n int;
begin
  if not is_staff() then raise exception 'Only Seed''s crew can add weights.'; end if;
  if p_lb_per is null or p_lb_per <= 0 then raise exception 'Type what one weighs.'; end if;
  select * into l from lines where id = p_line;
  if not found then raise exception 'That line is gone.'; end if;
  if l.lb_per is not null then raise exception 'That already has a weight.'; end if;
  update lines set lb_per = p_lb_per
   where lb_per is null and lower(item) = lower(l.item) and unit = l.unit and per_pack is not distinct from l.per_pack;
  get diagnostics n = row_count;
  update products set lb_per = p_lb_per
   where lb_per is null and lower(item) = lower(l.item) and unit = l.unit and per_pack is not distinct from l.per_pack;
  update events e set lb_per = x.lb_per from lines x
   where x.id = e.line_id and e.lb_per is null and x.lb_per is not null;
  update events set lb_per = p_lb_per
   where lb_per is null and line_id is null and lower(item) = lower(l.item) and unit = l.unit;
  update drops d set lb = (select round(coalesce(sum(e.amt * e.lb_per), 0), 1) from events e where e.drop_id = d.id)
   where exists (select 1 from events e where e.drop_id = d.id and lower(e.item) = lower(l.item) and e.unit = l.unit);
  return n;
end $$;

-- Fold one donor name into another. Its intakes count for the one kept.

create function merge_donors(p_keep uuid, p_other uuid) returns void
  language plpgsql security definer set search_path = public as $$
declare o donors;
begin
  if not is_staff() then raise exception 'Only Seed''s crew can merge donors.'; end if;
  if p_keep = p_other then raise exception 'Pick a different donor to merge.'; end if;
  select * into o from donors where id = p_other for update;
  if not found or not exists (select 1 from donors where id = p_keep) then raise exception 'That donor is gone.'; end if;
  update intakes set donor_id = p_keep where donor_id = p_other;
  update donors d set
    aka     = (select coalesce(array_agg(distinct a), '{}') from unnest(d.aka || o.aka || array[o.org, o.contact]) a
                where coalesce(trim(a), '') <> ''),
    org     = coalesce(nullif(trim(d.org), ''), o.org),
    kind    = coalesce(nullif(trim(d.kind), ''), o.kind),
    address = coalesce(nullif(trim(d.address), ''), o.address),
    contact = coalesce(nullif(trim(d.contact), ''), o.contact),
    reach   = coalesce(nullif(trim(d.reach), ''), o.reach)
   where id = p_keep;
  delete from donors where id = p_other;
end $$;


-- ── sorting ──────────────────────────────────────────────────────────────────

-- Put part of a new line in a spot, a fridge box, or compost. Counted food
-- can't go past what came in. Weighed food may read a little over, because a
-- second weigh never matches the first.

create function sort_part(p_line bigint, p_to text, p_to_id text, p_amt numeric,
                          p_name text default null, p_addr text default null) returns bigint
  language plpgsql security definer set search_path = public as $$
declare l lines; v_left numeric; v_to text; e bigint;
begin
  if not is_staff() then raise exception 'Only Seed''s crew can sort food.'; end if;
  select * into l from lines where id = p_line for update;
  if not found then raise exception 'That line is gone.'; end if;
  if p_amt is null or p_amt <= 0 then raise exception 'Type how much.'; end if;
  select l.qty - coalesce(sum(amt), 0) into v_left from events where line_id = p_line;
  if v_left <= 0 then raise exception 'This line is all sorted.'; end if;
  if l.unit <> 'lb' and p_amt > v_left then raise exception 'Only % left to sort.', trim_scale(v_left); end if;
  v_to := open_place(p_to, p_to_id, p_name, p_addr);
  insert into events (by, item, kind, other_kind, unit, lb_per, amt, from_kind, from_id, to_kind, to_id, line_id)
  values (auth.uid(), l.item, l.kind, l.other_kind, l.unit, l.lb_per, p_amt, 'line', p_line::text, p_to, v_to, p_line)
  returning id into e;
  return e;
end $$;

-- Take a sorted part back. Refused once some of it has moved on.

create function undo_part(p_event bigint) returns void
  language plpgsql security definer set search_path = public as $$
declare ev events; v_have numeric;
begin
  if not is_staff() then raise exception 'Only Seed''s crew can sort food.'; end if;
  select * into ev from events where id = p_event and from_kind = 'line' for update;
  if not found then raise exception 'That part is gone.'; end if;
  if ev.to_kind = 'box' and box_shut(ev.to_id) then raise exception 'That box is out for delivery.'; end if;
  select amt into v_have from held(ev.to_kind, ev.to_id, ev.item, ev.unit);
  if coalesce(v_have, 0) < ev.amt then
    raise exception 'Some of it already moved on. Fix the count where it is now.';
  end if;
  delete from events where id = p_event;
  if ev.to_kind = 'box' then perform settle_box(ev.to_id); end if;
end $$;


-- ── store and boxes ──────────────────────────────────────────────────────────

-- Move part of an item between spots and boxes, or to compost. Weighed food
-- may read over what's logged. The difference goes in first as an adjustment.

create function move_food(p_from text, p_from_id text, p_item text, p_unit text,
                          p_to text, p_to_id text, p_amt numeric,
                          p_name text default null, p_addr text default null) returns void
  language plpgsql security definer set search_path = public as $$
declare h record; v_to text; per numeric;
begin
  if not is_staff() then raise exception 'Only Seed''s crew can move food.'; end if;
  if p_from not in ('spot', 'box') then raise exception 'Food moves out of a spot or a box.'; end if;
  if p_from = 'box' and box_shut(p_from_id) then raise exception 'That box is out for delivery.'; end if;
  if p_from = p_to and p_from_id = p_to_id then raise exception 'Pick somewhere else.'; end if;
  if p_amt is null or p_amt <= 0 then raise exception 'Type how much.'; end if;
  select * into h from held(p_from, p_from_id, p_item, p_unit);
  if not found then raise exception 'None of that is there.'; end if;
  if p_unit <> 'lb' and p_amt > h.amt then raise exception 'Only % there.', trim_scale(h.amt); end if;
  v_to := open_place(p_to, p_to_id, p_name, p_addr);
  per := round(h.lb / h.amt, 6);
  if p_amt > h.amt then
    insert into events (by, item, kind, other_kind, unit, lb_per, amt, from_kind, to_kind, to_id)
    values (auth.uid(), h.item, h.kind, h.other_kind, p_unit, per, p_amt - h.amt, 'adjust', p_from, p_from_id);
  end if;
  insert into events (by, item, kind, other_kind, unit, lb_per, amt, from_kind, from_id, to_kind, to_id)
  values (auth.uid(), h.item, h.kind, h.other_kind, p_unit, per, p_amt, p_from, p_from_id, p_to, v_to);
  if p_from = 'box' then perform settle_box(p_from_id); end if;
end $$;

-- Save the real counts for a spot or a box: [{item, unit, amt}]. A lower count
-- in a spot means clients took it. A lower count in a box is a correction.

create function save_count(p_place text, p_id text, p_counts jsonb) returns void
  language plpgsql security definer set search_path = public as $$
declare c record; h record; d numeric; per numeric;
begin
  if not is_staff() then raise exception 'Only Seed''s crew can count.'; end if;
  if p_place not in ('spot', 'box') then raise exception 'Count a spot or a box.'; end if;
  if p_place = 'box' and box_shut(p_id) then raise exception 'That box is out for delivery.'; end if;
  if p_place = 'spot' and not exists (select 1 from spots where id::text = p_id and removed_at is null) then
    raise exception 'That spot is gone.';
  end if;
  for c in select * from jsonb_to_recordset(p_counts) as x(item text, unit text, amt numeric) loop
    if c.amt is null or c.amt < 0 then raise exception 'Counts can''t be below zero.'; end if;
    select * into h from held(p_place, p_id, c.item, c.unit);
    if not found then continue; end if;
    d := c.amt - h.amt;
    per := round(h.lb / h.amt, 6);
    if d < 0 then
      insert into events (by, item, kind, other_kind, unit, lb_per, amt, from_kind, from_id, to_kind, how)
      values (auth.uid(), h.item, h.kind, h.other_kind, c.unit, per, -d, p_place, p_id,
              case p_place when 'spot' then 'clients' else 'adjust' end,
              case p_place when 'spot' then 'count' end);
    elsif d > 0 then
      insert into events (by, item, kind, other_kind, unit, lb_per, amt, from_kind, to_kind, to_id)
      values (auth.uid(), h.item, h.kind, h.other_kind, c.unit, per, d, 'adjust', p_place, p_id);
    end if;
  end loop;
  if p_place = 'spot' then update spots set counted_at = now() where id::text = p_id;
  else perform settle_box(p_id); end if;
end $$;

-- A client takes something at the store and it gets scanned on the way out.

create function scan_out(p_spot text, p_item text, p_unit text, p_amt numeric default 1) returns void
  language plpgsql security definer set search_path = public as $$
declare h record;
begin
  if not is_staff() then raise exception 'Only Seed''s crew can scan out.'; end if;
  select * into h from held('spot', p_spot, p_item, p_unit);
  if not found or h.amt < p_amt then raise exception 'The count says that spot has none left.'; end if;
  insert into events (by, item, kind, other_kind, unit, lb_per, amt, from_kind, from_id, to_kind, how)
  values (auth.uid(), h.item, h.kind, h.other_kind, p_unit, round(h.lb / h.amt, 6), p_amt, 'spot', p_spot, 'clients', 'scan');
end $$;

-- packing → ready → out. A driver can take a ready box out, and put back only
-- a box they took. Seed's crew can put back any box.

create function set_box(p_fridge uuid, p_state text) returns void
  language plpgsql security definer set search_path = public as $$
declare st text; who uuid; driver boolean := not is_staff();
begin
  if not is_member() then raise exception 'Sign in first.'; end if;
  select state, taken_by into st, who from boxes where fridge_id = p_fridge for update;
  if not found then raise exception 'That box is gone.'; end if;
  if st = p_state then return; end if;
  if driver and st = 'out' and p_state = 'ready' then
    if who is distinct from auth.uid() then raise exception 'You can only put back a box you took.'; end if;
  elsif driver and not (st = 'ready' and p_state = 'out') then
    raise exception 'Drivers can only pick up ready boxes.';
  end if;
  if (st, p_state) not in (('packing', 'ready'), ('ready', 'packing'), ('ready', 'out'), ('out', 'ready')) then
    raise exception 'A box goes packing, then ready, then out.';
  end if;
  if p_state = 'ready' and not exists (select 1 from stock where place = 'box' and place_id = p_fridge::text) then
    raise exception 'Pack something first.';
  end if;
  update boxes set state = p_state, changed_at = now(), taken_by = case when p_state = 'out' then auth.uid() end
   where fridge_id = p_fridge;
end $$;

-- Boxes ready to go or out with a driver, with what's in them. Drivers read
-- boxes only through this.

create function boxes_going() returns json
  language plpgsql stable security definer set search_path = public as $$
begin
  if not is_member() then raise exception 'Sign in first.'; end if;
  return (select coalesce(json_agg(json_build_object(
      'fridge_id', b.fridge_id, 'name', b.name, 'addr', b.addr, 'state', b.state,
      'taken_by', (select p.name from people p where p.id = b.taken_by), 'mine', coalesce(b.taken_by = auth.uid(), false),
      'lines', (select coalesce(json_agg(json_build_object(
                  'item', s.item, 'kind', s.kind, 'other_kind', s.other_kind,
                  'unit', s.unit, 'amt', s.amt, 'lb', s.lb) order by s.item), '[]')
                  from stock s where s.place = 'box' and s.place_id = b.fridge_id::text))
      order by b.name), '[]')
    from boxes b where b.state in ('ready', 'out'));
end $$;


-- ── drop-off ─────────────────────────────────────────────────────────────────

-- Close out a drop at a fridge. Everything in the box went in except p_skip
-- ([{item, unit}]), which stays in the box and comes back. The photo is
-- required. Returns the drop id so the app can post it to the map.

create function close_drop(p_fridge uuid, p_status text, p_photo text,
                           p_skip jsonb default '[]', p_checks jsonb default '{}', p_note text default null) returns uuid
  language plpgsql security definer set search_path = public as $$
declare b boxes; v uuid; s record; total numeric := 0;
begin
  if not is_member() then raise exception 'Sign in first.'; end if;
  select * into b from boxes where fridge_id = p_fridge for update;
  if not found or b.state <> 'out' or not (is_staff() or b.taken_by is not distinct from auth.uid()) then
    raise exception 'You''re not carrying a box for this one.';
  end if;
  if p_status not in ('stocked', 'low', 'empty') then raise exception 'Say how full it is now.'; end if;
  if coalesce(p_photo, '') not like p_fridge::text || '/%' then raise exception 'A photo is required to close.'; end if;
  insert into drops (fridge_id, fridge_name, fridge_addr, by, org, status, photo, checks, note)
  select p_fridge, b.name, b.addr, auth.uid(), p.org, p_status, p_photo,
         coalesce(p_checks, '{}'), nullif(trim(p_note), '')
    from people p where p.id = auth.uid()
  returning id into v;
  for s in select * from stock st where st.place = 'box' and st.place_id = p_fridge::text
             and not exists (select 1 from jsonb_to_recordset(coalesce(p_skip, '[]')) as k(item text, unit text)
                              where lower(trim(k.item)) = st.key and k.unit = st.unit) loop
    insert into events (by, item, kind, other_kind, unit, lb_per, amt, from_kind, from_id, to_kind, to_id, drop_id)
    values (auth.uid(), s.item, s.kind, s.other_kind, s.unit, round(s.lb / s.amt, 6), s.amt,
            'box', p_fridge::text, 'fridge', p_fridge::text, v);
    total := total + coalesce(s.lb, 0);
  end loop;
  update drops set lb = round(total, 1) where id = v;
  update boxes set state = 'packing', changed_at = now(), taken_by = null where fridge_id = p_fridge;
  return v;
end $$;

-- The app posts the drop to the fridge map, then records how that went.

create function mark_posted(p_drop uuid, p_error text default null) returns void
  language plpgsql security definer set search_path = public as $$
begin
  update drops set map_posted_at = case when p_error is null then now() end, map_error = left(p_error, 500)
   where id = p_drop and (is_staff() or (by = auth.uid() and is_member()));
  if not found then raise exception 'That drop is gone.'; end if;
end $$;


-- ── compost ──────────────────────────────────────────────────────────────────

-- Staff close this out when the compost people come. It never posts to the map.

create function compost_pickup(p_lb numeric default null, p_who text default null) returns uuid
  language plpgsql security definer set search_path = public as $$
declare v uuid; est numeric;
begin
  if not is_staff() then raise exception 'Only Seed''s crew can close out compost.'; end if;
  if not exists (select 1 from stock where place = 'compost') then raise exception 'The compost bin is empty.'; end if;
  select sum(lb) into est from stock where place = 'compost';
  if p_lb is null and est is null then raise exception 'Nothing in the bin has a weight yet. Weigh it and type the pounds.'; end if;
  if p_lb is not null and p_lb < 0 then raise exception 'Weight can''t be below zero.'; end if;
  insert into pickups (lb, who, by) values (round(coalesce(p_lb, est), 1), nullif(trim(p_who), ''), auth.uid())
  returning id into v;
  insert into events (by, item, kind, other_kind, unit, lb_per, amt, from_kind, to_kind, pickup_id)
  select auth.uid(), item, kind, other_kind, unit, round(lb / amt, 6), amt, 'compost', 'pickup', v
    from stock where place = 'compost';
  return v;
end $$;


-- ── appointments ─────────────────────────────────────────────────────────────

create function set_done(p_appt text, p_done boolean) returns void
  language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Only Seed''s crew can mark appointments.'; end if;
  update appointments set done_at = case when p_done then now() end,
                          done_by = case when p_done then auth.uid() end
   where id = p_appt and not cancelled;
  if not found then raise exception 'That appointment is gone.'; end if;
end $$;


-- ── who may call what ────────────────────────────────────────────────────────

revoke execute on function is_staff(), save_intake(date, uuid, jsonb), set_weight(bigint, numeric), merge_donors(uuid, uuid),
  sort_part(bigint, text, text, numeric, text, text), undo_part(bigint),
  move_food(text, text, text, text, text, text, numeric, text, text), save_count(text, text, jsonb),
  scan_out(text, text, text, numeric), set_box(uuid, text), boxes_going(),
  close_drop(uuid, text, text, jsonb, jsonb, text), mark_posted(uuid, text),
  compost_pickup(numeric, text), set_done(text, boolean) from public, anon;

grant execute on function is_staff(), save_intake(date, uuid, jsonb), set_weight(bigint, numeric), merge_donors(uuid, uuid),
  sort_part(bigint, text, text, numeric, text, text), undo_part(bigint),
  move_food(text, text, text, text, text, text, numeric, text, text), save_count(text, text, jsonb),
  scan_out(text, text, text, numeric), set_box(uuid, text), boxes_going(),
  close_drop(uuid, text, text, jsonb, jsonb, text), mark_posted(uuid, text),
  compost_pickup(numeric, text), set_done(text, boolean) to authenticated;


-- ── drop photos ──────────────────────────────────────────────────────────────

-- Private bucket. Anyone signed in may add a photo under a fridge's folder.
-- Only Seed's crew can look at them later.

insert into storage.buckets (id, name, public) values ('drops', 'drops', false);

create policy drops_photo_add on storage.objects for insert to authenticated
  with check (bucket_id = 'drops' and is_member());
create policy drops_photo_read on storage.objects for select to authenticated
  using (bucket_id = 'drops' and is_staff());

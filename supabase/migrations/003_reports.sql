-- Reports: the rows behind Seed's grant spreadsheets. Both views read through
-- the row rules of the tables under them, so drivers and anon see nothing.


-- One row per intake line, with its donor and where its pounds went.
-- Spreadsheet lines were put away before the app, so their sorting columns
-- stay empty. A line nobody has weighed has no pounds in any column.

create view food_in with (security_invoker = true) as
  select i.on_date, i.id as intake_id, l.id as line_id, i.donor_id,
         d.org, d.kind as donor_kind, d.address, d.contact,
         l.item, l.kind, l.other_kind, l.how, l.qty, l.unit, l.per_pack,
         l.qty * l.per_pack as pieces, l.lb_per,
         round(l.qty * l.lb_per, 3) as lb,
         case when l.how <> 'sheet' and l.lb_per is not null then round(coalesce(s.spot, 0), 3) end as lb_to_store,
         case when l.how <> 'sheet' and l.lb_per is not null then round(coalesce(s.box, 0), 3) end as lb_to_boxes,
         case when l.how <> 'sheet' and l.lb_per is not null then round(coalesce(s.compost, 0), 3) end as lb_to_compost,
         case when l.how <> 'sheet' then round(greatest(l.qty - coalesce(s.amt, 0), 0) * l.lb_per, 3) end as lb_left
    from lines l
    join intakes i on i.id = l.intake_id
    left join donors d on d.id = i.donor_id
    left join lateral (
      select sum(e.amt) as amt,
             sum(e.amt * e.lb_per) filter (where e.to_kind = 'spot') as spot,
             sum(e.amt * e.lb_per) filter (where e.to_kind = 'box') as box,
             sum(e.amt * e.lb_per) filter (where e.to_kind = 'compost') as compost
        from events e where e.line_id = l.id) s on true;


-- Every time food changed places, with the places named the way a person
-- would say them.

create view ledger with (security_invoker = true) as
  select e.id, e.on_date, e.at, e.item, e.kind, e.other_kind, e.unit, e.amt,
         round(e.amt * e.lb_per, 3) as lb, e.from_kind, e.to_kind, e.how,
         case e.from_kind
           when 'line' then 'Intake from ' || coalesce(nullif(trim(d.org), ''), nullif(trim(d.contact), ''), 'no donor recorded')
           when 'spot' then fs.name
           when 'box' then fb.name || ' box'
           when 'compost' then 'Compost bin'
           when 'adjust' then 'Count fix'
         end as from_name,
         case e.to_kind
           when 'spot' then ts.name
           when 'box' then tb.name || ' box'
           when 'compost' then 'Compost bin'
           when 'clients' then 'Clients'
           when 'fridge' then coalesce(dr.fridge_name, tb.name)
           when 'pickup' then coalesce('Picked up by ' || pk.who, 'Picked up')
           when 'adjust' then 'Count fix'
         end as to_name,
         p.name as by_name,
         e.drop_id, dr.at as drop_at, dr.fridge_id, dr.fridge_addr, dr.org as drop_org, dr.status as drop_status,
         e.pickup_id
    from events e
    left join lines l on l.id = e.line_id
    left join intakes i on i.id = l.intake_id
    left join donors d on d.id = i.donor_id
    left join spots fs on e.from_kind = 'spot' and fs.id::text = e.from_id
    left join boxes fb on e.from_kind = 'box' and fb.fridge_id::text = e.from_id
    left join spots ts on e.to_kind = 'spot' and ts.id::text = e.to_id
    left join boxes tb on e.to_kind in ('box', 'fridge') and tb.fridge_id::text = e.to_id
    left join drops dr on dr.id = e.drop_id
    left join pickups pk on pk.id = e.pickup_id
    left join people p on p.id = e.by;


revoke all on food_in, ledger from anon, authenticated;
grant select on food_in, ledger to authenticated;

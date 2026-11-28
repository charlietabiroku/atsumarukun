-- Apply before deploying the matching application. Existing rows are preserved.
begin;

-- All application access goes through server routes using service_role.
alter table public.events enable row level security;
alter table public.event_dates enable row level security;
alter table public.responses enable row level security;
alter table public.response_items enable row level security;
revoke all on public.events, public.event_dates, public.responses, public.response_items from public, anon, authenticated;
grant select, insert, update, delete on public.events, public.event_dates, public.responses, public.response_items to service_role;

create or replace function public.save_response_atomic(
  p_event_id uuid, p_name text, p_items jsonb,
  p_response_id uuid default null, p_comment text default null,
  p_require_open boolean default true
) returns public.responses
language plpgsql security invoker set search_path = '' as $$
declare
  event_row public.events;
  response_row public.responses;
  expected_count integer;
begin
  select * into event_row from public.events where id = p_event_id for update;
  if not found then raise exception 'Event not found'; end if;
  if p_require_open and (not event_row.share_enabled or event_row.reception_status <> 'open'
    or event_row.response_deadline <= now()) then
    raise exception 'Responses are closed';
  end if;
  select count(*) into expected_count from public.event_dates where event_id = p_event_id;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or expected_count = 0 then
    raise exception 'Invalid response items';
  end if;
  if jsonb_array_length(p_items) <> expected_count
    or (select count(distinct item->>'eventDateId') from jsonb_array_elements(p_items) item) <> expected_count
    or exists (
      select 1 from jsonb_array_elements(p_items) item
      where not exists (select 1 from public.event_dates d
        where d.id = (item->>'eventDateId')::uuid and d.event_id = p_event_id)
    ) then raise exception 'All event dates must be answered exactly once'; end if;

  if p_response_id is null then
    insert into public.responses(event_id, name, comment)
      values(p_event_id, p_name, nullif(p_comment, '')) returning * into response_row;
  else
    select * into response_row from public.responses
      where id = p_response_id and event_id = p_event_id for update;
    if not found then raise exception 'Response not found'; end if;
    update public.responses set name = p_name,
      comment = case when p_comment is null then response_row.comment else nullif(p_comment, '') end
      where id = p_response_id returning * into response_row;
    delete from public.response_items where response_id = p_response_id;
  end if;
  insert into public.response_items(response_id, event_date_id, status)
    select response_row.id, (item->>'eventDateId')::uuid, item->>'status'
    from jsonb_array_elements(p_items) item;
  return response_row;
end;
$$;

create or replace function public.create_event_atomic(
  p_title text, p_description text, p_language text, p_slug text, p_dates jsonb
) returns public.events
language plpgsql security invoker set search_path = '' as $$
declare event_row public.events;
begin
  if p_dates is null or jsonb_typeof(p_dates) <> 'array' or jsonb_array_length(p_dates) = 0 then
    raise exception 'Candidate dates are required';
  end if;
  insert into public.events(title, description, language, slug)
    values(p_title, nullif(p_description, ''), p_language, p_slug) returning * into event_row;
  insert into public.event_dates(event_id, candidate_date, display_order)
    select event_row.id, value::timestamptz, ordinality - 1
    from jsonb_array_elements_text(p_dates) with ordinality;
  return event_row;
end;
$$;

create or replace function public.update_event_atomic(p_event_id uuid, p_event jsonb)
returns public.events
language plpgsql security invoker set search_path = '' as $$
declare
  event_row public.events;
  item jsonb;
  dates jsonb := p_event->'candidateDates';
begin
  select * into event_row from public.events where id = p_event_id for update;
  if not found then raise exception 'Event not found'; end if;
  if dates is null or jsonb_typeof(dates) <> 'array' or jsonb_array_length(dates) = 0 then
    raise exception 'Candidate dates are required';
  end if;
  if exists (select 1 from jsonb_array_elements(dates) d where d->>'id' is not null
    and not exists (select 1 from public.event_dates e
      where e.id = (d->>'id')::uuid and e.event_id = p_event_id)) then
    raise exception 'Invalid candidate ID';
  end if;
  if (select count(d->>'id') from jsonb_array_elements(dates) d) <>
     (select count(distinct d->>'id') from jsonb_array_elements(dates) d) then
    raise exception 'Duplicate candidate ID';
  end if;
  update public.events set title = p_event->>'title', description = nullif(p_event->>'description', ''),
    language = p_event->>'language', response_deadline = (p_event->>'responseDeadline')::timestamptz,
    reception_status = p_event->>'receptionStatus', share_enabled = (p_event->>'shareEnabled')::boolean
    where id = p_event_id returning * into event_row;
  delete from public.event_dates e where e.event_id = p_event_id
    and not exists (select 1 from jsonb_array_elements(dates) d where (d->>'id')::uuid = e.id);
  for item in select value from jsonb_array_elements(dates) loop
    if item->>'id' is null then
      insert into public.event_dates(event_id, candidate_date, display_order)
        values(p_event_id, (item->>'candidateDate')::timestamptz, (item->>'displayOrder')::integer);
    else
      update public.event_dates set candidate_date = (item->>'candidateDate')::timestamptz,
        display_order = (item->>'displayOrder')::integer where id = (item->>'id')::uuid;
    end if;
  end loop;
  return event_row;
end;
$$;

revoke all on function public.save_response_atomic(uuid,text,jsonb,uuid,text,boolean) from public, anon, authenticated;
revoke all on function public.create_event_atomic(text,text,text,text,jsonb) from public, anon, authenticated;
revoke all on function public.update_event_atomic(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.save_response_atomic(uuid,text,jsonb,uuid,text,boolean) to service_role;
grant execute on function public.create_event_atomic(text,text,text,text,jsonb) to service_role;
grant execute on function public.update_event_atomic(uuid,jsonb) to service_role;
commit;

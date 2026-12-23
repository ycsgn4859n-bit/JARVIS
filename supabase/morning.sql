alter table public.jarvis_reminders add column kind text not null default 'reminder' check(kind in ('reminder','morning'));
create table public.jarvis_morning_settings (
  id integer primary key check(id=1), enabled boolean not null default false,
  weekday_time time not null default '07:00', weekend_time time not null default '08:00',
  city text not null default 'Stockholm' check(length(city) between 2 and 80),
  next_at timestamptz not null, lease_token uuid, lease_until timestamptz
);
create table public.jarvis_morning_reports (
  report_date date primary key, body text not null check(length(body) <= 6000),
  sources jsonb not null default '[]'::jsonb, notification_id bigint references public.jarvis_reminders(id),
  created_at timestamptz not null default now()
);
alter table public.jarvis_morning_settings enable row level security;
alter table public.jarvis_morning_reports enable row level security;
revoke all on public.jarvis_morning_settings,public.jarvis_morning_reports from public,anon,authenticated;
grant select,insert,update,delete on public.jarvis_morning_settings,public.jarvis_morning_reports to service_role;

create function public.jarvis_next_morning(p_after timestamptz,p_weekday time,p_weekend time)
returns timestamptz language sql stable security invoker set search_path='' as $$
  select min(t) from (
    select ((d + case when extract(isodow from d) in (6,7) then p_weekend else p_weekday end) at time zone 'Europe/Stockholm') as t
    from (select ((p_after at time zone 'Europe/Stockholm')::date + i) as d from generate_series(0,7) i) days
  ) choices where t > p_after;
$$;
revoke all on function public.jarvis_next_morning(timestamptz,time,time) from public,anon,authenticated;
grant execute on function public.jarvis_next_morning(timestamptz,time,time) to service_role;

create function public.jarvis_claim_morning()
returns setof public.jarvis_morning_settings language plpgsql security invoker set search_path='' as $$
begin
  update public.jarvis_morning_settings s set next_at=public.jarvis_next_morning(now(),weekday_time,weekend_time),lease_token=null,lease_until=null
    where id=1 and enabled and next_at<now()-interval '3 hours' and (lease_until is null or lease_until<=now());
  return query update public.jarvis_morning_settings s set lease_token=gen_random_uuid(),lease_until=now()+interval '3 minutes'
  where id=1 and enabled and next_at<=now()+interval '2 minutes' and (lease_until is null or lease_until<=now()) returning s.*;
end; $$;
revoke all on function public.jarvis_claim_morning() from public,anon,authenticated;
grant execute on function public.jarvis_claim_morning() to service_role;

create function public.jarvis_complete_morning(p_lease uuid,p_body text,p_sources jsonb,p_summary text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare s public.jarvis_morning_settings; d date; nid bigint;
begin
  select * into s from public.jarvis_morning_settings where id=1 and enabled and lease_token=p_lease for update;
  if not found then return false; end if;
  d := (s.next_at at time zone 'Europe/Stockholm')::date;
  -- Prevent duplicate reports if a schedule changes after a report is already sent.
  if not exists(select 1 from public.jarvis_morning_reports mr join public.jarvis_reminders r on r.id=mr.notification_id where mr.report_date=d and r.status in ('pending','sending','sent')) then
    insert into public.jarvis_reminders (body,due_at,kind) values(left(p_summary,400),s.next_at,'morning') returning id into nid;
    insert into public.jarvis_morning_reports(report_date,body,sources,notification_id) values(d,left(p_body,6000),p_sources,nid)
      on conflict(report_date) do update set body=excluded.body,sources=excluded.sources,notification_id=excluded.notification_id,created_at=now();
  end if;
  update public.jarvis_morning_settings set next_at=public.jarvis_next_morning(greatest(now(),s.next_at),s.weekday_time,s.weekend_time),lease_token=null,lease_until=null where id=1;
  return true;
end; $$;
revoke all on function public.jarvis_complete_morning(uuid,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.jarvis_complete_morning(uuid,text,jsonb,text) to service_role;

create function public.jarvis_configure_morning(p_enabled boolean default null,p_weekday time default null,p_weekend time default null,p_city text default null)
returns setof public.jarvis_morning_settings language plpgsql security invoker set search_path='' as $$
declare s public.jarvis_morning_settings;
begin
  select * into s from public.jarvis_morning_settings where id=1 for update;
  if not found then return; end if;
  update public.jarvis_reminders set status='cancelled' where kind='morning' and status='pending';
  return query update public.jarvis_morning_settings set enabled=coalesce(p_enabled,s.enabled), weekday_time=coalesce(p_weekday,s.weekday_time),weekend_time=coalesce(p_weekend,s.weekend_time),city=coalesce(p_city,s.city),
    next_at=public.jarvis_next_morning(now(),coalesce(p_weekday,s.weekday_time),coalesce(p_weekend,s.weekend_time)),lease_token=null,lease_until=null where id=1 returning *;
end; $$;
revoke all on function public.jarvis_configure_morning(boolean,time,time,text) from public,anon,authenticated;
grant execute on function public.jarvis_configure_morning(boolean,time,time,text) to service_role;
insert into public.jarvis_morning_settings(id,enabled,weekday_time,weekend_time,city,next_at) values(1,false,'07:00','08:00','Stockholm',public.jarvis_next_morning(now(),'07:00','08:00'));

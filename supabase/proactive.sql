-- Private rule-based proactive notifications, reusing the existing push queue.
alter table public.jarvis_reminders drop constraint jarvis_reminders_kind_check;
alter table public.jarvis_reminders add constraint jarvis_reminders_kind_check check(kind in ('reminder','morning','proactive'));
alter table public.jarvis_reminders add column proactive_key text unique, add column proactive_expires_at timestamptz,
  add column proactive_parent_id bigint, add column proactive_parent_due timestamptz;
create table public.jarvis_proactive_settings (
  id integer primary key check(id=1), enabled boolean not null default false,
  reminder_alerts boolean not null default true, weather_alerts boolean not null default true
);
insert into public.jarvis_proactive_settings(id) values(1);
alter table public.jarvis_proactive_settings enable row level security;
revoke all on public.jarvis_proactive_settings from public,anon,authenticated;
grant select,insert,update,delete on public.jarvis_proactive_settings to service_role;

-- Quiet until the established weekday/weekend morning time, and from 21:00.
create function public.jarvis_proactive_window(p_now timestamptz default now()) returns boolean
language sql stable security invoker set search_path='' as $$
  select coalesce((select (p_now at time zone 'Europe/Stockholm')::time >=
    case when extract(isodow from p_now at time zone 'Europe/Stockholm') in (6,7)
      then weekend_time else weekday_time end
    and (p_now at time zone 'Europe/Stockholm')::time < time '21:00'
    from public.jarvis_morning_settings where id=1),false);
$$;
revoke all on function public.jarvis_proactive_window(timestamptz) from public,anon,authenticated;
grant execute on function public.jarvis_proactive_window(timestamptz) to service_role;

create function public.jarvis_configure_proactive(p_enabled boolean default null,p_reminder boolean default null,p_weather boolean default null)
returns setof public.jarvis_proactive_settings language plpgsql security invoker set search_path='' as $$
declare s public.jarvis_proactive_settings;
begin
  update public.jarvis_proactive_settings set enabled=coalesce(p_enabled,enabled),reminder_alerts=coalesce(p_reminder,reminder_alerts),
    weather_alerts=coalesce(p_weather,weather_alerts) where id=1 returning * into s;
  update public.jarvis_reminders set status='cancelled' where kind='proactive' and status='pending'
    and (not s.enabled or (proactive_parent_id is not null and not s.reminder_alerts)
      or (proactive_parent_id is null and not s.weather_alerts));
  return next s;
end; $$;
revoke all on function public.jarvis_configure_proactive(boolean,boolean,boolean) from public,anon,authenticated;
grant execute on function public.jarvis_configure_proactive(boolean,boolean,boolean) to service_role;

create function public.jarvis_queue_proactive_reminders(p_now timestamptz default now()) returns integer
language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
  -- Cancel stale queue entries before they can be retried.
  update public.jarvis_reminders r set status='cancelled'
  where r.kind='proactive' and r.status='pending' and
    (r.proactive_expires_at<=p_now or (r.proactive_parent_id is not null and not exists
      (select 1 from public.jarvis_reminders p where p.id=r.proactive_parent_id and p.kind='reminder'
       and p.due_at=r.proactive_parent_due and p.status='pending')));
  if not public.jarvis_proactive_window(p_now) or not exists
    (select 1 from public.jarvis_proactive_settings where id=1 and enabled and reminder_alerts) or not exists
    (select 1 from public.jarvis_push_subscriptions) then return 0; end if;
  insert into public.jarvis_reminders(body,due_at,kind,proactive_key,proactive_expires_at,proactive_parent_id,proactive_parent_due)
    select left('Förvarning, sir. Kl. '||to_char(r.due_at at time zone 'Europe/Stockholm','HH24:MI')||': '||r.body,400),
    p_now,'proactive','reminder:'||r.id||':'||extract(epoch from r.due_at)::bigint,
    least(r.due_at,p_now+interval '8 minutes'),r.id,r.due_at
    from public.jarvis_reminders r
    where r.kind='reminder' and r.status='pending' and r.due_at>p_now+interval '25 minutes'
      and r.due_at<=p_now+interval '30 minutes' and r.created_at<=r.due_at-interval '45 minutes'
    on conflict(proactive_key) do nothing;
  get diagnostics n = row_count;
  return n;
end; $$;
revoke all on function public.jarvis_queue_proactive_reminders(timestamptz) from public,anon,authenticated;
grant execute on function public.jarvis_queue_proactive_reminders(timestamptz) to service_role;

create function public.jarvis_queue_proactive_weather(p_risk text,p_city text,p_body text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
  if p_risk not in ('ice','snow','wind') or not public.jarvis_proactive_window(now())
    or not exists(select 1 from public.jarvis_proactive_settings where id=1 and enabled and weather_alerts)
    or not exists(select 1 from public.jarvis_morning_settings where id=1 and city=p_city)
    or not exists(select 1 from public.jarvis_push_subscriptions) then return false; end if;
  insert into public.jarvis_reminders(body,due_at,kind,proactive_key,proactive_expires_at)
    values(left(p_body,400),now(),'proactive','weather:'||(now() at time zone 'Europe/Stockholm')::date||':'||p_risk,now()+interval '10 minutes')
    on conflict(proactive_key) do nothing;
  get diagnostics n = row_count;
  return n>0;
end; $$;
revoke all on function public.jarvis_queue_proactive_weather(text,text,text) from public,anon,authenticated;
grant execute on function public.jarvis_queue_proactive_weather(text,text,text) to service_role;

-- Preserve ordinary/morning delivery. Proactive entries must remain relevant and enabled at claim time.
create or replace function public.jarvis_claim_reminders() returns setof public.jarvis_reminders language sql security invoker set search_path='' as $$
  with due as (
    select r.id from public.jarvis_reminders r
    where r.due_at <= now() and (r.retry_after is null or r.retry_after <= now())
      and (r.status = 'pending' or (r.status = 'sending' and r.lease_until <= now())) and r.attempts<5
      and (r.kind<>'proactive' or (
        r.proactive_expires_at>now() and public.jarvis_proactive_window(now()) and
        exists(select 1 from public.jarvis_proactive_settings s where s.id=1 and s.enabled
          and case when r.proactive_parent_id is null then s.weather_alerts else s.reminder_alerts end)
        and (r.proactive_parent_id is null or exists(select 1 from public.jarvis_reminders p
          where p.id=r.proactive_parent_id and p.kind='reminder' and p.status='pending' and p.due_at=r.proactive_parent_due))
      ))
    order by r.due_at limit 5 for update of r skip locked
  )
  update public.jarvis_reminders r set status='sending', attempts=attempts+1,
    lease_until=now()+interval '4 minutes',lease_token=gen_random_uuid()
    from due where r.id=due.id returning r.*;
$$;
revoke all on function public.jarvis_claim_reminders() from public,anon,authenticated;
grant execute on function public.jarvis_claim_reminders() to service_role;

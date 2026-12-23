-- Private single-owner reminders. No client roles have direct access.
create table public.jarvis_push_config (
    id integer primary key check (id = 1),
    enrollment_hash text not null check (length(enrollment_hash) = 64),
    worker_secret text not null,
    vapid_public text,
    vapid_private text,
    check ((vapid_public is null) = (vapid_private is null))
);
create table public.jarvis_push_subscriptions (
    endpoint text primary key check (length(endpoint) between 10 and 2048),
    subscription jsonb not null,
    created_at timestamptz not null default now()
);
create table public.jarvis_reminders (
    id bigint generated always as identity primary key,
    body text not null check (length(body) between 1 and 400),
    due_at timestamptz not null,
    repeat_daily boolean not null default false,
    status text not null default 'pending' check (status in ('pending','sending','sent','failed','cancelled')),
    attempts integer not null default 0 check (attempts >= 0),
    retry_after timestamptz,
    lease_until timestamptz,
    lease_token uuid,
    last_error text,
    created_at timestamptz not null default now()
);
create index jarvis_reminders_due_idx on public.jarvis_reminders (due_at) where status in ('pending','sending');
alter table public.jarvis_push_config enable row level security;
alter table public.jarvis_push_subscriptions enable row level security;
alter table public.jarvis_reminders enable row level security;
revoke all on public.jarvis_push_config, public.jarvis_push_subscriptions, public.jarvis_reminders from public, anon, authenticated;
revoke all on sequence public.jarvis_reminders_id_seq from public, anon, authenticated;
grant select, insert, update, delete on public.jarvis_push_config, public.jarvis_push_subscriptions, public.jarvis_reminders to service_role;
grant usage, select on sequence public.jarvis_reminders_id_seq to service_role;

create function public.jarvis_claim_reminders()
returns setof public.jarvis_reminders
language sql security invoker set search_path = ''
as $$
  with due as (
    select id from public.jarvis_reminders
    where due_at <= now()
      and (retry_after is null or retry_after <= now())
      and (status = 'pending' or (status = 'sending' and lease_until <= now()))
      and attempts < 5
    order by due_at
    limit 5 for update skip locked
  )
  update public.jarvis_reminders r
    set status = 'sending', attempts = attempts + 1,
        lease_until = now() + interval '4 minutes', lease_token = gen_random_uuid()
    from due where r.id = due.id returning r.*;
$$;
revoke all on function public.jarvis_claim_reminders() from public, anon, authenticated;
grant execute on function public.jarvis_claim_reminders() to service_role;

create function public.jarvis_finish_reminder(p_id bigint, p_lease uuid, p_ok boolean, p_error text default null)
returns void language sql security invoker set search_path = '' as $$
  update public.jarvis_reminders r
    set status = case when p_ok and repeat_daily then 'pending' when p_ok then 'sent'
                      when attempts >= 5 then 'failed' else 'pending' end,
        due_at = case when p_ok and repeat_daily then
                    (((now() at time zone 'Europe/Stockholm')::date + 1)
                    + (due_at at time zone 'Europe/Stockholm')::time) at time zone 'Europe/Stockholm'
                  else due_at end,
        attempts = case when p_ok then 0 else attempts end,
        retry_after = case when p_ok or attempts >= 5 then null else now() + interval '2 minutes' end,
        lease_until = null, lease_token = null,
        last_error = case when p_ok then null else left(p_error, 200) end
    where id = p_id and lease_token = p_lease and status = 'sending';
$$;
revoke all on function public.jarvis_finish_reminder(bigint,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.jarvis_finish_reminder(bigint,uuid,boolean,text) to service_role;

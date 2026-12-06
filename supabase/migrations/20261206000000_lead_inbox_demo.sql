-- Apply ONLY to an isolated development project. Contains no live integrations or PII.
create table if not exists public.lead_inbox_demo_inquiries (
  visitor uuid not null,
  id uuid not null,
  template text not null check (template in ('booking','billing','support')),
  status text not null default 'pending' check (status in ('pending','synced')),
  attempts integer not null default 0 check (attempts >= 0),
  last_outcome text not null default 'queued' check (last_outcome in ('queued','delivered','offline','timeout-after-write')),
  created_at timestamptz not null default clock_timestamp(),
  primary key (visitor, id)
);

create table if not exists public.lead_inbox_demo_crm_receipts (
  visitor uuid not null,
  id uuid not null,
  received_at timestamptz not null default clock_timestamp(),
  primary key (visitor, id),
  foreign key (visitor,id) references public.lead_inbox_demo_inquiries(visitor,id) on delete cascade
);

create index if not exists lead_inbox_demo_pending on public.lead_inbox_demo_inquiries
  (created_at,visitor,id) where status = 'pending';

alter table public.lead_inbox_demo_inquiries enable row level security;
alter table public.lead_inbox_demo_crm_receipts enable row level security;
revoke all on public.lead_inbox_demo_inquiries, public.lead_inbox_demo_crm_receipts from public, anon, authenticated;
grant select,insert,update,delete on public.lead_inbox_demo_inquiries, public.lead_inbox_demo_crm_receipts to service_role;

-- Every caller must have taken the per-visitor advisory lock first. The "CRM" is a
-- separate receipt table. The timeout simulation deliberately keeps its write AND
-- records the lost acknowledgement; it does not raise an exception that rolls back both.
create or replace function public.lead_inbox_demo_attempt(p_visitor uuid, p_id uuid, p_mode text)
returns boolean
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
  if not exists (
    select 1 from public.lead_inbox_demo_inquiries i
    where i.visitor = p_visitor and i.id = p_id and i.status = 'pending'
  ) then
    return false;
  end if;
  if p_mode <> 'offline' then
    insert into public.lead_inbox_demo_crm_receipts(visitor,id)
      values (p_visitor,p_id) on conflict (visitor,id) do nothing;
  end if;
  update public.lead_inbox_demo_inquiries as i set
    attempts = i.attempts + 1,
    last_outcome = case when p_mode = 'normal' then 'delivered' else p_mode end,
    status = case when p_mode = 'normal' then 'synced' else 'pending' end
  where i.visitor = p_visitor and i.id = p_id;
  return true;
end;
$$;

create or replace function public.lead_inbox_demo_action(p_visitor uuid, p_action text, p_id uuid, p_template text, p_mode text)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
  if p_visitor is null or p_action is null or p_action not in ('list','submit','retry') or
     (p_action <> 'list' and (p_id is null or p_mode is null or p_mode not in ('normal','offline','timeout-after-write'))) or
     (p_action = 'submit' and (p_template is null or p_template not in ('booking','billing','support'))) then
    raise exception 'Invalid demo payload' using errcode='PT400';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('lead_inbox_demo/' || p_visitor::text, 0));
  if p_action = 'submit' and not exists (
    select 1 from public.lead_inbox_demo_inquiries i where i.visitor = p_visitor and i.id = p_id
  ) then
    if (select count(*) from public.lead_inbox_demo_inquiries i where i.visitor = p_visitor) >= 25 then
      raise exception 'Visitor limit reached' using errcode='PT429';
    end if;
    insert into public.lead_inbox_demo_inquiries(visitor,id,template) values (p_visitor,p_id,p_template);
    perform public.lead_inbox_demo_attempt(p_visitor,p_id,p_mode);
  elsif p_action = 'retry' then
    if not exists (select 1 from public.lead_inbox_demo_inquiries i where i.visitor = p_visitor and i.id = p_id) then
      raise exception 'Inquiry not found' using errcode='PT404';
    end if;
    perform public.lead_inbox_demo_attempt(p_visitor,p_id,p_mode);
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',i.id,'template',i.template,'status',i.status,'attempts',i.attempts,
      'crmWrites',case when r.id is null then 0 else 1 end,
      'lastOutcome',i.last_outcome,'createdAt',i.created_at
    ) order by i.created_at desc,i.id)
    from public.lead_inbox_demo_inquiries i
    left join public.lead_inbox_demo_crm_receipts r on (r.visitor,r.id)=(i.visitor,i.id)
    where i.visitor = p_visitor
  ),'[]'::jsonb);
end;
$$;

-- n8n calls this via the server's authenticated worker endpoint. This is a simulated
-- destination; no external webhook is run from the database and no secrets are in SQL.
create or replace function public.lead_inbox_demo_worker(p_limit integer)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare candidate record; attempted integer := 0;
begin
  if p_limit is null or p_limit not between 1 and 25 then
    raise exception 'Invalid demo batch size' using errcode='PT400';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('lead_inbox_demo/worker', 0));
  for candidate in
    select i.visitor,i.id
    from public.lead_inbox_demo_inquiries i
    where i.status = 'pending' and i.created_at >= now() - interval '1 day'
    order by i.created_at,i.visitor,i.id limit p_limit
  loop
    perform pg_advisory_xact_lock(hashtextextended('lead_inbox_demo/' || candidate.visitor::text, 0));
    if public.lead_inbox_demo_attempt(candidate.visitor,candidate.id,'normal') then
      attempted := attempted + 1;
    end if;
  end loop;
  return jsonb_build_object('processed',attempted,'synced',attempted);
end;
$$;

revoke all on function public.lead_inbox_demo_attempt(uuid,uuid,text),
  public.lead_inbox_demo_action(uuid,text,uuid,text,text),
  public.lead_inbox_demo_worker(integer) from public, anon, authenticated;
grant execute on function public.lead_inbox_demo_attempt(uuid,uuid,text),
  public.lead_inbox_demo_action(uuid,text,uuid,text,text),
  public.lead_inbox_demo_worker(integer) to service_role;

-- Optional operator maintenance in this isolated synthetic-data project:
-- delete from public.lead_inbox_demo_inquiries where created_at < now() - interval '7 days';

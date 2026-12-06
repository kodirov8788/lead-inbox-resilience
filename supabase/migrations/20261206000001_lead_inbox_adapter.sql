-- Optional narrow credential path for the isolated portfolio demo.
-- The publishable key is NOT an authorization secret. These two RPC wrappers
-- additionally require a high entropy, server-only token; anonymous clients
-- cannot read its SHA-256 hash or use the underlying service-only RPCs.
create schema if not exists lead_inbox_private;
revoke all on schema lead_inbox_private from public, anon, authenticated;

create table if not exists lead_inbox_private.adapter_secret (
  singleton boolean not null default true primary key check (singleton),
  token_hash bytea not null check (octet_length(token_hash) = 32)
);
alter table lead_inbox_private.adapter_secret enable row level security;
revoke all on lead_inbox_private.adapter_secret from public, anon, authenticated;

create or replace function lead_inbox_private.require_adapter_token(p_adapter_token text)
returns void
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
  if p_adapter_token is null or length(p_adapter_token) not between 32 and 256
     or not exists (
       select 1 from lead_inbox_private.adapter_secret
       where singleton and token_hash = sha256(convert_to(p_adapter_token, 'UTF8'))
     ) then
    raise exception 'Invalid demo adapter authorization' using errcode='PT401';
  end if;
end;
$$;
revoke all on function lead_inbox_private.require_adapter_token(text) from public, anon, authenticated;

-- These wrappers must be owned by the migration role (Supabase postgres).
-- Input is data, not dynamic SQL, and every non-built-in reference is qualified.
create or replace function public.lead_inbox_demo_action_adapter(
  p_visitor uuid, p_action text, p_id uuid, p_template text, p_mode text, p_adapter_token text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  perform lead_inbox_private.require_adapter_token(p_adapter_token);
  return public.lead_inbox_demo_action(p_visitor,p_action,p_id,p_template,p_mode);
end;
$$;

create or replace function public.lead_inbox_demo_worker_adapter(p_limit integer,p_adapter_token text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  perform lead_inbox_private.require_adapter_token(p_adapter_token);
  return public.lead_inbox_demo_worker(p_limit);
end;
$$;

revoke all on function public.lead_inbox_demo_action_adapter(uuid,text,uuid,text,text,text),
  public.lead_inbox_demo_worker_adapter(integer,text) from public, authenticated;
grant execute on function public.lead_inbox_demo_action_adapter(uuid,text,uuid,text,text,text),
  public.lead_inbox_demo_worker_adapter(integer,text) to anon;

notify pgrst, 'reload schema';

-- Provision only the hash in an isolated demo project. Generate the random token
-- outside SQL and install it as DEMO_DB_TOKEN in the server's environment.
-- insert into lead_inbox_private.adapter_secret(singleton,token_hash)
-- values (true, decode('<64 character SHA-256 hex digest>', 'hex'))
-- on conflict (singleton) do update set token_hash=excluded.token_hash;

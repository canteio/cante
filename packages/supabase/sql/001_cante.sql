-- Cante tables. Only the server (service_role) may touch them; browsers get nothing.
create table public.cante_accounts (
  id text primary key,
  created_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  owner_id text,
  claim_hash text unique,
  code_hash text,
  code_expires_at timestamptz,
  denied_at timestamptz
);
create index cante_accounts_owner on public.cante_accounts (owner_id);
create index cante_accounts_code on public.cante_accounts (code_hash);

create table public.cante_tokens (
  hash text primary key,
  account_id text not null references public.cante_accounts (id) on delete cascade,
  scopes text[] not null,
  audience text not null,
  expires_at timestamptz not null
);
create index cante_tokens_account on public.cante_tokens (account_id);

create table public.cante_counters (
  key text not null,
  window_start timestamptz not null,
  expires_at timestamptz not null,
  used integer not null,
  primary key (key, window_start)
);

alter table public.cante_accounts enable row level security;
alter table public.cante_tokens enable row level security;
alter table public.cante_counters enable row level security;
-- Spend one unit from every limit, or none. Row locks make this safe across instances.
create function public.cante_consume(limits jsonb, at_ms bigint)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  item record;
  size_s bigint;
  starts timestamptz;
begin
  -- Fixed lock order prevents deadlocks between concurrent callers.
  for item in
    select l ->> 'key' as key, (l ->> 'max')::int as max, (l ->> 'windowSeconds')::bigint as secs
    from jsonb_array_elements(limits) as l
    order by 1
  loop
    if item.max < 1 then
      raise exception using errcode = 'P0001';
    end if;
    size_s := item.secs;
    starts := to_timestamp((at_ms / 1000 / size_s) * size_s);
    insert into public.cante_counters as c (key, window_start, expires_at, used)
    values (item.key, starts, starts + make_interval(secs => size_s), 1)
    on conflict (key, window_start) do update set used = c.used + 1
      where c.used < item.max;
    if not found then
      raise exception using errcode = 'P0001';
    end if;
  end loop;
  return true;
exception
  when sqlstate 'P0001' then
    return false; -- leaving the block rolls back every increment above
end;
$$;

revoke all on function public.cante_consume(jsonb, bigint) from public;

-- Supabase has browser-facing roles; plain Postgres (Neon and others) does not.
do $$
declare
  role_name text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format(
        'revoke all on public.cante_accounts, public.cante_tokens, public.cante_counters from %I',
        role_name);
      execute format('revoke all on function public.cante_consume(jsonb, bigint) from %I', role_name);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete
      on public.cante_accounts, public.cante_tokens, public.cante_counters to service_role;
    grant execute on function public.cante_consume(jsonb, bigint) to service_role;
  end if;
end;
$$;

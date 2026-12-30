-- Accounts a person approved that the OAuth client hasn't picked up yet. They can't be used.
alter table public.cante_accounts add column pending_until timestamptz;
create index cante_accounts_client on public.cante_accounts (client_id);

-- OAuth clients blocked on this server, by the SHA-256 of their client_id.
create table public.cante_revoked_clients (
  client_hash text primary key,
  revoked_at timestamptz not null
);
alter table public.cante_revoked_clients enable row level security;

do $$
declare
  role_name text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all on public.cante_revoked_clients from %I', role_name);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, delete on public.cante_revoked_clients to service_role;
  end if;
end;
$$;

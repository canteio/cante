-- Demo app only. Use after the Cante store migration; the SDK does not require this table.
create table if not exists public.cante_demo_previews (
  id uuid primary key,
  account_id text not null references public.cante_accounts(id) on delete cascade,
  prompt text not null check (char_length(prompt) between 1 and 500),
  expires_at timestamptz not null
);
create index if not exists cante_demo_previews_account on public.cante_demo_previews(account_id);
create index if not exists cante_demo_previews_expiry on public.cante_demo_previews(expires_at);
alter table public.cante_demo_previews enable row level security;
revoke all on public.cante_demo_previews from public;
do $$
declare role_name text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all on public.cante_demo_previews from %I', role_name);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, delete on public.cante_demo_previews to service_role;
  end if;
end;
$$;

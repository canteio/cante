-- The OAuth client a person approved, for accounts made by the authorization code flow.
alter table public.cante_accounts add column client_id text;

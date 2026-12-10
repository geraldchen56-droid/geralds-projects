-- One-time tokens for the migrate-content edge function. No API role can read it;
-- only the service role (inside the edge function) bypasses RLS.
create table if not exists public.migration_tokens (
  token_sha256 text primary key check (token_sha256 ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null
);
alter table public.migration_tokens enable row level security;
revoke all on public.migration_tokens from anon, authenticated;
create extension if not exists pg_net with schema extensions;

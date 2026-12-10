-- Row Level Security, explicit grants, timestamps/version triggers and audit log.

-- Default: nobody but the owner touches anything.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;

do $$
declare t text;
  owner_tables text[] := array[
    'media_assets','site_settings','public_profile','owner_private','project_categories','projects',
    'project_links','project_gallery','project_tags','journals','research_papers','research_metrics',
    'research_links','research_manuscripts','research_submissions','submission_correspondence',
    'research_documents','reviewer_comments','research_tasks','research_experiments','research_datasets',
    'mathematical_areas','refutations','refutation_verifications','refutation_correspondence',
    'explainers','redirects'];
begin
  foreach t in array owner_tables loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy owner_all on public.%I for all to authenticated using ((select public.is_owner())) with check ((select public.is_owner()))', t);
  end loop;
  -- read-only owner tables (writes only through security-definer functions)
  foreach t in array array['published_content','content_revisions','audit_logs','publication_events','link_checks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy owner_read on public.%I for select to authenticated using ((select public.is_owner()))', t);
  end loop;
  foreach t in array array['backups','system_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert on public.%I to authenticated', t);
    execute format('create policy owner_read on public.%I for select to authenticated using ((select public.is_owner()))', t);
    execute format('create policy owner_insert on public.%I for insert to authenticated with check ((select public.is_owner()))', t);
  end loop;
end $$;
grant update (validated, notes) on public.backups to authenticated;
create policy owner_update on public.backups for update to authenticated using ((select public.is_owner())) with check ((select public.is_owner()));

-- Public (anon) reads: only curated, non-sensitive data.
grant select on public.published_content to anon, authenticated;
create policy public_read_published on public.published_content for select to anon, authenticated
  using (visibility = 'published');

grant select (id, slug, name, description, position, is_visible, archived_at) on public.project_categories to anon;
create policy public_read_categories on public.project_categories for select to anon
  using (is_visible and archived_at is null);

grant select (id, slug, name, description, position, is_visible, archived_at) on public.mathematical_areas to anon;
create policy public_read_areas on public.mathematical_areas for select to anon
  using (is_visible and archived_at is null);

grant select (old_path, destination_path, redirect_type, enabled) on public.redirects to anon;
create policy public_read_redirects on public.redirects for select to anon using (enabled);

-- ---------------------------------------------------------------- triggers
do $$
declare t text;
begin
  for t in select c.table_name from information_schema.columns c
           where c.table_schema = 'public' and c.column_name = 'version'
             and c.table_name not in ('published_content') loop
    execute format('create trigger touch before insert or update on public.%I for each row execute function private.touch()', t);
  end loop;
end $$;

-- Audit: who changed what, never values. Repeated updates to the same record
-- within 10 minutes (autosave) collapse into one entry.
create or replace function private.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare rid text; cols text[]; o jsonb; n jsonb;
begin
  if tg_op = 'DELETE' then rid := (to_jsonb(old)->>'id'); else rid := (to_jsonb(new)->>'id'); end if;
  if tg_op = 'UPDATE' then
    o := to_jsonb(old) - array['updated_at','version']; n := to_jsonb(new) - array['updated_at','version'];
    select array_agg(k order by k) into cols from jsonb_object_keys(n) k where o->k is distinct from n->k;
    if cols is null then return null; end if;
    if exists (select 1 from public.audit_logs a where a.content_type = tg_table_name and a.content_id = rid
               and a.action = 'update' and a.at > now() - interval '10 minutes') then
      update public.audit_logs a set changed_fields = (select array_agg(distinct x order by x) from unnest(coalesce(a.changed_fields,'{}') || cols) x), at = now()
       where a.id = (select max(b.id) from public.audit_logs b where b.content_type = tg_table_name and b.content_id = rid and b.action = 'update');
      return null;
    end if;
  end if;
  insert into public.audit_logs (actor, action, content_type, content_id, changed_fields)
  values (auth.uid(), lower(tg_op), tg_table_name, rid, cols);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['media_assets','site_settings','public_profile','owner_private','project_categories','projects',
    'project_links','project_gallery','journals','research_papers','research_metrics','research_links',
    'research_manuscripts','research_submissions','submission_correspondence','research_documents','reviewer_comments',
    'research_tasks','research_experiments','research_datasets','mathematical_areas','refutations',
    'refutation_verifications','refutation_correspondence','explainers','redirects'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function private.audit()', t);
  end loop;
end $$;

-- admin_users can never be changed by API roles (no grants); log changes anyway.
create trigger audit after insert or update or delete on public.admin_users for each row execute function private.audit();

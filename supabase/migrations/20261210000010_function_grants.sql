-- Grants on functions: owner-facing RPCs to authenticated (they check is_owner), public reads to anon.
revoke all on all functions in schema private from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['save_revision(text,uuid,text)','restore_revision(uuid)','publish(text,uuid,text,text)',
    'unpublish(text,uuid,text)','publish_site()','set_paper_pdf(uuid,uuid,boolean)','reorder(text,uuid[],uuid)',
    'duplicate_project(uuid)','media_usage(uuid)','storage_usage()','dashboard_stats()','admin_search(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function public.get_public_item(text,text) from public;
grant execute on function public.get_public_item(text,text) to anon, authenticated;
-- policies call private helpers through security-definer public functions only
grant usage on schema private to authenticated;
grant execute on function private.require_owner() to authenticated;
-- check constraints call these validators as the writing role
grant execute on function private.valid_url(text), private.valid_slug(text), private.reserved_slug(text) to authenticated, anon;
-- the service role (edge functions) writes redirects, whose trigger uses the validators
grant usage on schema private to service_role;
grant execute on function private.valid_url(text), private.valid_slug(text), private.reserved_slug(text) to service_role;
-- remove the probe used while testing migration approvals
drop function if exists private.probe_noop();

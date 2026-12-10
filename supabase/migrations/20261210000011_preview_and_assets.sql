-- Owner-only draft preview, safe asset replacement and owner-only link-check log.

-- Draft payload for the preview window: same builder as publishing, never stored.
-- Private assets are shown through short-lived signed URLs by the dashboard, so
-- here they are returned as null instead of raising.
create or replace function public.preview_payload(p_type text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_owner();
  begin
    return case p_type
      when 'project' then private.project_payload(p_id)
      when 'paper' then private.paper_payload(p_id)
      when 'refutation' then private.refutation_payload(p_id)
      when 'explainer' then private.explainer_payload(p_id)
      when 'site' then private.site_payload()
      else null end;
  exception when check_violation then
    return jsonb_build_object('_error', sqlerrm);
  end;
end $$;

-- Point every reference at a new asset (new immutable file); the old asset stays until unused.
create or replace function public.replace_asset(p_old uuid, p_new uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare n int := 0; c int; a_old public.media_assets; a_new public.media_assets; old_url text;
begin
  perform private.require_owner();
  select * into a_old from public.media_assets where id = p_old;
  select * into a_new from public.media_assets where id = p_new;
  if a_old.id is null or a_new.id is null then raise exception 'Asset not found'; end if;
  if a_old.visibility <> a_new.visibility then
    raise exception 'Replacement must have the same visibility (public/private) as the original' using errcode = '23514';
  end if;
  update public.projects set cover_video_asset_id = p_new where cover_video_asset_id = p_old; get diagnostics c = row_count; n := n + c;
  update public.projects set cover_poster_asset_id = p_new where cover_poster_asset_id = p_old; get diagnostics c = row_count; n := n + c;
  update public.projects set wide_screenshot_asset_id = p_new where wide_screenshot_asset_id = p_old; get diagnostics c = row_count; n := n + c;
  update public.projects set social_image_asset_id = p_new where social_image_asset_id = p_old; get diagnostics c = row_count; n := n + c;
  update public.project_gallery set asset_id = p_new where asset_id = p_old; get diagnostics c = row_count; n := n + c;
  update public.research_papers set public_pdf_asset_id = p_new where public_pdf_asset_id = p_old; get diagnostics c = row_count; n := n + c;
  update public.refutations set public_pdf_asset_id = p_new where public_pdf_asset_id = p_old; get diagnostics c = row_count; n := n + c;
  update public.refutations set working_pdf_asset_id = p_new where working_pdf_asset_id = p_old; get diagnostics c = row_count; n := n + c;
  update public.explainers set preview_asset_id = p_new where preview_asset_id = p_old; get diagnostics c = row_count; n := n + c;
  update public.site_settings set default_seo_image_asset_id = p_new where default_seo_image_asset_id = p_old; get diagnostics c = row_count; n := n + c;
  update public.public_profile set profile_image_asset_id = p_new where profile_image_asset_id = p_old; get diagnostics c = row_count; n := n + c;
  -- live snapshots that showed the old file now show the new one
  old_url := case when a_old.storage_bucket = 'static' then a_old.object_path else '/m/' || a_old.storage_bucket || '/' || a_old.object_path end;
  if a_old.visibility = 'public' then
  update public.published_content pc set payload = private.project_payload(pc.entity_id), updated_at = now()
   where pc.content_type = 'project' and pc.payload::text like '%' || old_url || '%';
  update public.published_content pc set payload = private.refutation_payload(pc.entity_id), updated_at = now()
   where pc.content_type = 'refutation' and pc.payload::text like '%' || old_url || '%';
  update public.published_content pc set payload = private.paper_payload(pc.entity_id), updated_at = now()
   where pc.content_type = 'paper' and pc.payload::text like '%' || old_url || '%';
  end if;
  insert into public.publication_events (actor, content_type, content_id, action, notes)
  values (auth.uid(), 'media', p_new, 'replace_pdf', 'Replaced asset ' || p_old || ' in ' || n || ' places');
  return n;
end $$;

revoke all on function public.preview_payload(text, uuid), public.replace_asset(uuid, uuid) from public, anon;
grant execute on function public.preview_payload(text, uuid), public.replace_asset(uuid, uuid) to authenticated;

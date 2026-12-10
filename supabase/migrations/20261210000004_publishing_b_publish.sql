-- --------------------------------------------------------------- publish / unpublish
create or replace function private.publish_internal(p_type text, p_id uuid, p_visibility text, p_override text, p_legacy boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare payload jsonb; v_slug text; v_pos int; v_feat boolean; v_group text; old_slug text; r public.refutations;
  checks text[] := array['source_recorded','statement_recorded','counterexample_recorded','scope_identified',
                         'verification_reviewed','author_contact_recorded','pdf_selected','description_reviewed'];
  missing text[];
begin
  if p_visibility not in ('published','unlisted') then raise exception 'Visibility must be published or unlisted'; end if;
  if p_type = 'project' then
    payload := private.project_payload(p_id);
    select slug, position, featured, (select c.slug from public.project_categories c where c.id = category_id)
      into v_slug, v_pos, v_feat, v_group from public.projects where id = p_id;
  elsif p_type = 'paper' then
    payload := private.paper_payload(p_id);
    select slug, position, featured, null into v_slug, v_pos, v_feat, v_group from public.research_papers where id = p_id;
    if coalesce(payload->>'abstract','') = '' then raise exception 'Add an abstract before publishing' using errcode = '23514'; end if;
  elsif p_type = 'refutation' then
    select * into r from public.refutations where id = p_id;
    if not p_legacy then
      select array_agg(k) into missing from unnest(checks) k where coalesce((r.publish_checklist->>k)::boolean, false) is not true;
      if missing is not null then raise exception 'Publication checklist incomplete: %', array_to_string(missing, ', ') using errcode = '23514'; end if;
      if coalesce(nullif(r.source_title,''), nullif(r.source_reference,'')) is null then raise exception 'Record the original source first' using errcode = '23514'; end if;
      if coalesce(nullif(r.witness,''), nullif(r.counterexample,'')) is null then raise exception 'Record the counterexample first' using errcode = '23514'; end if;
      if r.scope_of_refutation = 'unclassified' then raise exception 'Identify the mathematical scope of the refutation first' using errcode = '23514'; end if;
      if r.author_contact_status in ('not_recorded','not_contacted','contact_prepared') then
        if coalesce(trim(p_override), '') = '' then
          raise exception 'Author notification is not recorded as complete. Record the contact, or give a documented owner override.' using errcode = '23514';
        end if;
        update public.refutations set owner_override_note = p_override where id = p_id;
        insert into public.publication_events (actor, content_type, content_id, slug, action, notes)
        values (auth.uid(), 'refutation', p_id, r.slug, 'override', p_override);
      end if;
    end if;
    payload := private.refutation_payload(p_id);
    v_slug := r.slug; v_pos := r.position; v_feat := r.featured;
    v_group := (select a.slug from public.mathematical_areas a where a.id = r.area_id);
  elsif p_type = 'explainer' then
    payload := private.explainer_payload(p_id);
    select slug, position, false, null into v_slug, v_pos, v_feat, v_group from public.explainers where id = p_id;
  else
    raise exception 'Unknown content type %', p_type;
  end if;
  if payload is null then raise exception 'Record not found'; end if;

  select slug into old_slug from public.published_content where content_type = p_type and entity_id = p_id;
  insert into public.published_content (content_type, entity_id, slug, visibility, position, featured, group_key, payload, published_at, updated_at)
  values (p_type, p_id, v_slug, p_visibility, v_pos, v_feat, v_group, payload, now(), now())
  on conflict (content_type, entity_id) do update set slug = excluded.slug, visibility = excluded.visibility,
    position = excluded.position, featured = excluded.featured, group_key = excluded.group_key,
    payload = excluded.payload, updated_at = now();

  -- a published project that changes slug keeps its old URL working
  if p_type = 'project' and old_slug is not null and old_slug <> v_slug then
    delete from public.redirects where old_path = '/' || v_slug;
    insert into public.redirects (old_path, destination_path, redirect_type, note)
    values ('/' || old_slug, '/' || v_slug, 308, 'Automatic: slug renamed')
    on conflict (old_path) do update set destination_path = excluded.destination_path, enabled = true;
    update public.redirects set destination_path = '/' || v_slug where destination_path = '/' || old_slug;
  end if;

  execute format('update public.%I set publication_state = $1::public.pub_state, published_at = coalesce(published_at, now()), archived_at = null where id = $2',
                 private.table_for(p_type)) using p_visibility, p_id;
  perform private.save_revision(p_type, p_id, 'publish', 'Published as ' || p_visibility);
  insert into public.publication_events (actor, content_type, content_id, slug, action, notes)
  values (auth.uid(), p_type, p_id, v_slug, 'publish', case when p_legacy then 'Imported from repository' else p_visibility end);
  return payload;
end $$;

create or replace function public.publish(p_type text, p_id uuid, p_visibility text default 'published', p_override_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner();
  return private.publish_internal(p_type, p_id, p_visibility, p_override_note, false);
end $$;

create or replace function public.unpublish(p_type text, p_id uuid, p_state text default 'draft')
returns void language plpgsql security definer set search_path = '' as $$
declare t text := private.table_for(p_type); s text;
begin
  perform private.require_owner();
  if p_type not in ('project','paper','refutation','explainer') then raise exception 'Unknown content type'; end if;
  if p_state not in ('draft','private','archived') then raise exception 'Invalid state'; end if;
  delete from public.published_content where content_type = p_type and entity_id = p_id returning slug into s;
  execute format('update public.%I set publication_state = $1::public.pub_state, archived_at = case when $1 = ''archived'' then now() else null end where id = $2', t)
    using p_state, p_id;
  insert into public.publication_events (actor, content_type, content_id, slug, action, notes)
  values (auth.uid(), p_type, p_id, s, case when p_state = 'archived' then 'archive' else 'unpublish' end, p_state);
end $$;

create or replace function public.publish_site() returns jsonb language plpgsql security definer set search_path = '' as $$
declare payload jsonb;
begin
  perform private.require_owner();
  payload := private.site_payload();
  insert into public.published_content (content_type, entity_id, slug, visibility, payload)
  values ('site', '00000000-0000-0000-0000-000000000000', 'site', 'published', payload)
  on conflict (content_type, entity_id) do update set payload = excluded.payload, updated_at = now();
  perform private.save_revision('settings', null, 'publish', 'Published site settings');
  perform private.save_revision('profile', null, 'publish', 'Published profile');
  insert into public.publication_events (actor, content_type, action) values (auth.uid(), 'site', 'publish');
  return payload;
end $$;

-- Explicit, separate action to make a manuscript PDF public (or take it down).
create or replace function public.set_paper_pdf(p_paper uuid, p_asset uuid, p_confirm boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.media_assets; p public.research_papers; act text;
begin
  perform private.require_owner();
  select * into p from public.research_papers where id = p_paper;
  if not found then raise exception 'Paper not found'; end if;
  if p_asset is not null then
    if not coalesce(p_confirm, false) then
      raise exception 'Confirm that making the manuscript public will not breach a journal''s prior-dissemination policy' using errcode = '23514';
    end if;
    select * into a from public.media_assets where id = p_asset;
    if not found or a.storage_bucket <> 'public-documents' or a.asset_type <> 'pdf' then
      raise exception 'Choose a PDF stored in the public-documents bucket' using errcode = '23514';
    end if;
    act := case when p.pdf_published_at is null then 'publish_pdf' else 'replace_pdf' end;
    update public.research_papers set public_pdf_asset_id = p_asset, pdf_published_at = now() where id = p_paper;
  else
    act := 'unpublish_pdf';
    update public.research_papers set pdf_published_at = null where id = p_paper;
  end if;
  insert into public.publication_events (actor, content_type, content_id, slug, action) values (auth.uid(), 'paper', p_paper, p.slug, act);
  -- keep the live snapshot in step (removing the link immediately when unpublishing)
  if exists (select 1 from public.published_content where content_type = 'paper' and entity_id = p_paper) then
    update public.published_content set payload = private.paper_payload(p_paper), updated_at = now()
     where content_type = 'paper' and entity_id = p_paper;
  end if;
end $$;


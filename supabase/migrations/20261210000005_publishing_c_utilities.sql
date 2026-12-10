-- Atomic reordering. Optionally moves projects into a category.
create or replace function public.reorder(p_type text, p_ids uuid[], p_group uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t text; ctype text;
begin
  perform private.require_owner();
  t := case p_type when 'project' then 'projects' when 'category' then 'project_categories' when 'paper' then 'research_papers'
    when 'refutation' then 'refutations' when 'area' then 'mathematical_areas' when 'metric' then 'research_metrics'
    when 'paper_link' then 'research_links' when 'project_link' then 'project_links' when 'gallery' then 'project_gallery'
    when 'explainer' then 'explainers' when 'comment' then 'reviewer_comments' when 'task' then 'research_tasks' else null end;
  if t is null then raise exception 'Unknown type %', p_type; end if;
  execute format('update public.%I x set position = o.ord::int - 1 from unnest($1) with ordinality as o(id, ord) where x.id = o.id', t) using p_ids;
  if p_type = 'project' and p_group is not null then
    update public.projects set category_id = p_group where id = any (p_ids);
  end if;
  ctype := case p_type when 'project' then 'project' when 'paper' then 'paper' when 'refutation' then 'refutation' when 'explainer' then 'explainer' else null end;
  if ctype is not null then
    update public.published_content pc set position = o.ord::int - 1 from unnest(p_ids) with ordinality as o(id, ord)
     where pc.content_type = ctype and pc.entity_id = o.id;
    if ctype = 'project' then
      update public.published_content pc set group_key = c.slug,
             payload = jsonb_set(pc.payload, '{category}', coalesce(to_jsonb(c.slug), 'null'))
        from public.projects p left join public.project_categories c on c.id = p.category_id
       where pc.content_type = 'project' and pc.entity_id = p.id and p.id = any (p_ids);
    end if;
  end if;
  -- metric/link order is part of the paper/project snapshot: refresh it
  if p_type in ('metric','paper_link') then
    update public.published_content pc set payload = private.paper_payload(pc.entity_id), updated_at = now()
     where pc.content_type = 'paper' and pc.entity_id in (
       select paper_id from public.research_metrics where id = any (p_ids)
       union select paper_id from public.research_links where id = any (p_ids));
  elsif p_type in ('project_link','gallery') then
    update public.published_content pc set payload = private.project_payload(pc.entity_id), updated_at = now()
     where pc.content_type = 'project' and pc.entity_id in (
       select project_id from public.project_links where id = any (p_ids)
       union select project_id from public.project_gallery where id = any (p_ids));
  end if;
  insert into public.publication_events (actor, content_type, action, notes)
  values (auth.uid(), p_type, 'reorder', cardinality(p_ids) || ' items');
end $$;

create or replace function public.duplicate_project(p_id uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare nid uuid; base text; s text; i int := 1;
begin
  perform private.require_owner();
  select slug into base from public.projects where id = p_id;
  if base is null then raise exception 'Project not found'; end if;
  s := base || '-copy';
  while exists (select 1 from public.projects where slug = s) loop i := i + 1; s := base || '-copy-' || i; end loop;
  insert into public.projects (slug, name, display_title, short_description, project_kind, year, why_i_built_it, what_it_does,
    long_description, live_url, github_url, development_status, status_label, featured, homepage_eligible, position, category_id,
    cover_video_asset_id, cover_poster_asset_id, wide_screenshot_asset_id, video_credit, seo_title, seo_description, social_image_asset_id, metadata)
  select s, name || ' (copy)', display_title, short_description, project_kind, year, why_i_built_it, what_it_does,
    long_description, live_url, github_url, development_status, status_label, false, homepage_eligible, position + 1, category_id,
    cover_video_asset_id, cover_poster_asset_id, wide_screenshot_asset_id, video_credit, seo_title, seo_description, social_image_asset_id, metadata
  from public.projects where id = p_id returning id into nid;
  insert into public.project_links (project_id, link_type, label, url, position, is_visible)
    select nid, link_type, label, url, position, is_visible from public.project_links where project_id = p_id;
  insert into public.project_tags (project_id, tag) select nid, tag from public.project_tags where project_id = p_id;
  return nid;
end $$;

-- Public read of a single item, including unlisted ones (by exact slug only, never listed).
create or replace function public.get_public_item(p_type text, p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('visibility', visibility, 'payload', payload, 'updated_at', updated_at)
  from public.published_content where content_type = p_type and slug = p_slug and visibility in ('published','unlisted');
$$;

-- --------------------------------------------------------------- owner utilities
create or replace function public.media_usage(p_asset uuid) returns table (content_type text, content_id uuid, label text, field text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_owner();
  return query
    select 'project', p.id, p.name, f.field from public.projects p
      cross join lateral (values ('cover video', p.cover_video_asset_id), ('poster', p.cover_poster_asset_id),
                                 ('wide screenshot', p.wide_screenshot_asset_id), ('social image', p.social_image_asset_id)) f(field, aid)
     where f.aid = p_asset
    union all select 'project', g.project_id, p.name, 'gallery' from public.project_gallery g join public.projects p on p.id = g.project_id where g.asset_id = p_asset
    union all select 'paper', p.id, p.title, 'public PDF' from public.research_papers p where p.public_pdf_asset_id = p_asset
    union all select 'paper', m.paper_id, m.version_label, 'manuscript' from public.research_manuscripts m where p_asset in (m.pdf_asset_id, m.source_asset_id)
    union all select 'paper', d.paper_id, d.title, 'document' from public.research_documents d where d.asset_id = p_asset
    union all select 'paper', s.paper_id, s.journal_name, 'certificate' from public.research_submissions s where s.certificate_asset_id = p_asset
    union all select 'paper', e.paper_id, e.name, 'experiment output' from public.research_experiments e where p_asset = any (e.output_asset_ids)
    union all select 'paper', d.paper_id, d.name, 'dataset' from public.research_datasets d where d.asset_id = p_asset
    union all select 'refutation', r.id, r.title, f.field from public.refutations r
      cross join lateral (values ('public PDF', r.public_pdf_asset_id), ('working PDF', r.working_pdf_asset_id)) f(field, aid) where f.aid = p_asset
    union all select 'refutation', v.refutation_id, v.verification_method, 'verification file' from public.refutation_verifications v
      where p_asset in (v.verification_code_asset_id, v.verification_output_asset_id)
    union all select 'refutation', c.refutation_id, c.author_name, 'correspondence' from public.refutation_correspondence c where p_asset = any (c.attachment_asset_ids)
    union all select 'explainer', e.id, e.title, 'preview' from public.explainers e where e.preview_asset_id = p_asset
    union all select 'site', null, 'Site settings', 'SEO image' from public.site_settings s where s.default_seo_image_asset_id = p_asset
    union all select 'site', null, 'Profile', 'profile image' from public.public_profile pr where pr.profile_image_asset_id = p_asset
    union all select 'published', pc.entity_id, pc.slug, 'live page' from public.published_content pc
      join public.media_assets a on a.id = p_asset
     where pc.payload::text like '%' || (case when a.storage_bucket = 'static' then a.object_path else a.storage_bucket || '/' || a.object_path end) || '%';
end $$;

create or replace function public.storage_usage() returns table (bucket text, objects bigint, bytes bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_owner();
  return query select o.bucket_id::text, count(*), coalesce(sum((o.metadata->>'size')::bigint), 0)::bigint
    from storage.objects o group by o.bucket_id order by 1;
end $$;

create or replace function public.dashboard_stats() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare j jsonb;
begin
  perform private.require_owner();
  select jsonb_build_object(
    'papers_public', (select count(*) from public.published_content where content_type = 'paper' and visibility = 'published'),
    'papers_draft', (select count(*) from public.research_papers where publication_state in ('draft','private')),
    'papers_under_review', (select count(*) from public.research_papers where academic_status in ('submitted','under_review')),
    'papers_revisions', (select count(*) from public.research_papers where academic_status = 'revisions_requested'),
    'papers_accepted', (select count(*) from public.research_papers where academic_status in ('accepted','conditionally_accepted')),
    'papers_published', (select count(*) from public.research_papers where academic_status = 'published'),
    'refutations_public', (select count(*) from public.published_content where content_type = 'refutation' and visibility = 'published'),
    'refutations_total', (select count(*) from public.refutations),
    'verifications_pending', (select count(*) from public.refutations where verification_status in ('not_recorded','unverified','in_progress')),
    'authors_awaiting', (select count(*) from public.refutations where author_contact_status in ('contacted','awaiting_response')),
    'projects_public', (select count(*) from public.published_content where content_type = 'project' and visibility = 'published'),
    'projects_in_progress', (select count(*) from public.projects where development_status = 'in_progress'),
    'unclassified_refutations', (select count(*) from public.refutations where scope_of_refutation = 'unclassified'),
    'broken_links', (select count(*) from (select distinct on (url) ok from public.link_checks order by url, checked_at desc) x where not x.ok),
    'last_link_check', (select max(checked_at) from public.link_checks),
    'unresolved_comments', (select count(*) from public.reviewer_comments where status in ('unresolved','in_progress')),
    'deadlines', coalesce((select jsonb_agg(jsonb_build_object('paper', p.title, 'journal', s.journal_name, 'due', s.revision_deadline) order by s.revision_deadline)
        from public.research_submissions s join public.research_papers p on p.id = s.paper_id
        where s.revision_deadline >= current_date - 7), '[]'),
    'recent_edits', coalesce((select jsonb_agg(x) from (select content_type, content_id, action, at, changed_fields from public.audit_logs order by at desc limit 12) x), '[]'),
    'recent_publications', coalesce((select jsonb_agg(x) from (select content_type, slug, action, at, notes from public.publication_events order by at desc limit 10) x), '[]'),
    'recent_errors', coalesce((select jsonb_agg(x) from (select level, source, message, at from public.system_events where at > now() - interval '14 days' order by at desc limit 10) x), '[]'),
    'storage', coalesce((select jsonb_agg(jsonb_build_object('bucket', o.bucket_id, 'objects', o.n, 'bytes', o.b)) from
        (select bucket_id, count(*) n, coalesce(sum((metadata->>'size')::bigint),0) b from storage.objects group by bucket_id) o), '[]'),
    'warnings', (select coalesce(jsonb_agg(w), '[]') from (
        select 'Project "' || p.name || '" is published but its media is missing' w from public.projects p
         where p.publication_state = 'published' and (p.cover_poster_asset_id is null or p.wide_screenshot_asset_id is null)
        union all select 'Refutation "' || r.title || '" is public but its scope is unclassified' from public.refutations r
         where r.publication_state = 'published' and r.scope_of_refutation = 'unclassified'
        union all select 'Site settings snapshot has never been published' where not exists (select 1 from public.published_content where content_type = 'site')
      ) ws)
  ) into j;
  return j;
end $$;

-- Private full-text search across working records.
create or replace function public.admin_search(q text) returns table (kind text, id uuid, title text, detail text, rank real)
language plpgsql stable security definer set search_path = '' as $$
declare tsq tsquery; like_q text;
begin
  perform private.require_owner();
  if coalesce(trim(q), '') = '' then return; end if;
  tsq := websearch_to_tsquery('simple', q);
  like_q := '%' || replace(replace(q, '%', ''), '_', '') || '%';
  return query select * from (
    select 'project'::text, p.id, p.name, p.slug, ts_rank(to_tsvector('simple', concat_ws(' ', p.name, p.slug, p.project_kind, p.short_description, p.what_it_does, p.why_i_built_it, p.long_description)), tsq)
      from public.projects p where to_tsvector('simple', concat_ws(' ', p.name, p.slug, p.project_kind, p.short_description, p.what_it_does, p.why_i_built_it, p.long_description)) @@ tsq
        or p.slug ilike like_q or p.name ilike like_q or exists (select 1 from public.project_tags t where t.project_id = p.id and t.tag ilike like_q)
    union all select 'paper', p.id, p.title, p.research_field, ts_rank(to_tsvector('simple', concat_ws(' ', p.title, p.slug, p.abstract, p.research_field, p.target_venue, p.doi)), tsq)
      from public.research_papers p where to_tsvector('simple', concat_ws(' ', p.title, p.slug, p.abstract, p.research_field, p.target_venue, p.doi)) @@ tsq
        or p.slug ilike like_q or p.doi ilike like_q or p.title ilike like_q
    union all select 'refutation', r.id, r.title, r.source_reference, ts_rank(to_tsvector('simple', concat_ws(' ', r.title, r.slug, r.conjecture_name, r.source_title, r.source_reference, r.summary, r.witness, r.arxiv_id, r.doi)), tsq)
      from public.refutations r where to_tsvector('simple', concat_ws(' ', r.title, r.slug, r.conjecture_name, r.source_title, r.source_reference, r.summary, r.witness, r.arxiv_id, r.doi)) @@ tsq
        or r.slug ilike like_q or r.source_reference ilike like_q or r.arxiv_id ilike like_q or r.doi ilike like_q or r.title ilike like_q
    union all select 'submission', s.id, s.journal_name, s.submission_identifier, 0.5::real
      from public.research_submissions s where s.journal_name ilike like_q or s.submission_identifier ilike like_q or s.doi ilike like_q
    union all select 'journal', j.id, j.name, j.url, 0.5::real from public.journals j where j.name ilike like_q
    union all select 'area', a.id, a.name, a.slug, 0.5::real from public.mathematical_areas a where a.name ilike like_q
    union all select 'media', m.id, coalesce(nullif(m.display_name,''), m.original_filename, m.object_path), m.storage_bucket, 0.4::real
      from public.media_assets m where m.display_name ilike like_q or m.original_filename ilike like_q or m.object_path ilike like_q or m.caption ilike like_q
    union all select 'document', d.id, d.title, d.doc_type, 0.4::real from public.research_documents d where d.title ilike like_q
  ) s(kind, id, title, detail, rank) order by rank desc, title limit 50;
end $$;


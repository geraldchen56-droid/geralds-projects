-- Publishing, revisions, reordering and owner utilities.
-- Every public function checks public.is_owner() itself; private.* does the work.

create or replace function private.require_owner() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
end $$;

-- URL that the public site can load for an asset; refuses private assets.
create or replace function private.asset_url(p_id uuid) returns text language plpgsql stable security definer set search_path = '' as $$
declare a public.media_assets;
begin
  if p_id is null then return null; end if;
  select * into a from public.media_assets where id = p_id;
  if not found then return null; end if;
  if a.visibility <> 'public' or a.archived_at is not null then
    raise exception 'Asset % is private or archived and cannot be published', coalesce(nullif(a.display_name,''), a.original_filename, a.id::text) using errcode = '23514';
  end if;
  if a.storage_bucket = 'static' then return a.object_path; end if;
  return '/m/' || a.storage_bucket || '/' || a.object_path;
end $$;

create or replace function private.table_for(p_type text) returns text language sql immutable set search_path = '' as $$
  select case p_type
    when 'project' then 'projects' when 'paper' then 'research_papers' when 'refutation' then 'refutations'
    when 'explainer' then 'explainers' when 'category' then 'project_categories' when 'area' then 'mathematical_areas'
    when 'settings' then 'site_settings' when 'profile' then 'public_profile' when 'submission' then 'research_submissions'
    else null end;
$$;

-- --------------------------------------------------------------- payloads (public fields only)
create or replace function private.project_payload(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', p.slug, 'name', p.name,
    'title', coalesce(nullif(p.display_title,''), lower(p.name)),
    'kind', p.project_kind, 'year', p.year, 'url', p.live_url, 'code', p.github_url,
    'why', p.why_i_built_it, 'what', p.what_it_does, 'long', p.long_description,
    'status', case when p.status_label <> '' then p.status_label
                   when p.development_status = 'in_progress' then 'In progress'
                   when p.development_status = 'discontinued' then 'Discontinued'
                   when p.development_status = 'planned' then 'Planned' else '' end,
    'featured', p.featured, 'home', p.homepage_eligible,
    'category', c.slug,
    'poster', private.asset_url(p.cover_poster_asset_id),
    'video', private.asset_url(p.cover_video_asset_id),
    'wide', private.asset_url(p.wide_screenshot_asset_id),
    'videoCredit', p.video_credit,
    'seoTitle', p.seo_title, 'seoDescription', p.seo_description,
    'socialImage', private.asset_url(p.social_image_asset_id),
    'links', coalesce((select jsonb_agg(jsonb_build_object('type', l.link_type, 'label', l.label, 'url', l.url) order by l.position, l.created_at)
                       from public.project_links l where l.project_id = p.id and l.is_visible), '[]'),
    'gallery', coalesce((select jsonb_agg(jsonb_build_object('src', private.asset_url(g.asset_id), 'caption', g.caption,
                          'alt', coalesce(nullif(g.alt_text,''), a.alt_text, '')) order by g.position, g.created_at)
                       from public.project_gallery g join public.media_assets a on a.id = g.asset_id
                       where g.project_id = p.id and g.is_visible), '[]'),
    'tags', coalesce((select jsonb_agg(t.tag order by t.tag) from public.project_tags t where t.project_id = p.id), '[]'))
  from public.projects p left join public.project_categories c on c.id = p.category_id
  where p.id = p_id;
$$;

create or replace function private.paper_payload(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', p.slug, 'title', p.title, 'short', p.short_title,
    'field', p.research_field, 'subfield', p.research_subfield, 'year', p.year,
    'status', coalesce(nullif(p.status_display,''), initcap(replace(p.academic_status::text, '_', ' '))),
    'venue', coalesce(nullif(p.published_venue,''), p.target_venue),
    'featured', p.featured, 'abstract', p.abstract,
    'authors', p.author_display_text, 'doi', p.doi, 'citation', p.citation,
    'publicationDate', p.publication_date,
    'numbers', coalesce((select jsonb_agg(jsonb_build_array(m.display_value, m.label) order by m.position, m.created_at)
                         from public.research_metrics m where m.paper_id = p.id and m.is_visible), '[]'),
    'links', coalesce((select jsonb_agg(jsonb_build_array(l.label, l.url) order by l.position, l.created_at)
                       from public.research_links l where l.paper_id = p.id and l.is_visible), '[]'),
    'pdf', case when p.pdf_published_at is not null then coalesce(private.asset_url(p.public_pdf_asset_id), '') else '' end,
    'explainer', p.public_explainer_url,
    'seoTitle', p.seo_title, 'seoDescription', p.seo_description)
  from public.research_papers p where p.id = p_id;
$$;

create or replace function private.refutation_payload(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', r.slug, 'title', r.title, 'conjecture', r.conjecture_name,
    'source', r.source_title, 'ref', r.source_reference, 'url', r.source_url,
    'arxiv', r.arxiv_id, 'doi', r.doi,
    'area', coalesce(a.name, ''), 'areaSlug', a.slug, 'subfield', r.subfield,
    'witness', r.witness, 'date', coalesce(r.written_on::text, ''), 'displayDate', r.display_date,
    'summary', r.summary, 'scope', r.scope_of_refutation,
    'pdf', coalesce(private.asset_url(r.public_pdf_asset_id), ''),
    'featured', r.featured, 'correction', r.correction_notice)
  from public.refutations r left join public.mathematical_areas a on a.id = r.area_id
  where r.id = p_id;
$$;

create or replace function private.explainer_payload(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('slug', e.slug, 'title', e.title, 'description', e.description, 'url', e.url,
    'external', e.is_external, 'paper', p.slug, 'project', pr.slug, 'preview', private.asset_url(e.preview_asset_id))
  from public.explainers e left join public.research_papers p on p.id = e.paper_id left join public.projects pr on pr.id = e.project_id
  where e.id = p_id;
$$;

create or replace function private.site_payload() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'settings', jsonb_build_object(
      'siteTitle', s.site_title, 'metaDescription', s.meta_description, 'homeHeadline', s.home_headline,
      'homeIntroLabel', s.home_intro_label, 'homeSections', s.home_sections,
      'homeLayout', s.home_layout, 'cardsPerRow', s.cards_per_row, 'showKind', s.show_kind,
      'showCategories', s.show_categories, 'outline', s.outline,
      'featuredPapers', s.featured_papers_count, 'featuredRefutations', s.featured_refutations_count,
      'featuredProjects', s.featured_projects_count,
      'clockVisible', s.clock_visible, 'clockTimezone', s.clock_timezone, 'clockLabel', s.clock_label,
      'contactVisible', s.contact_visible, 'footerVisible', s.footer_visible, 'nav', s.nav_links,
      'themeDefault', s.theme_default, 'seoImage', private.asset_url(s.default_seo_image_asset_id),
      'socialDescription', s.social_description,
      'announcement', s.announcement_text, 'announcementUrl', s.announcement_url,
      'maintenance', s.maintenance_mode),
    'profile', jsonb_build_object(
      'name', pr.display_name, 'subtitle', pr.subtitle, 'intro', pr.short_intro, 'bio', pr.biography,
      'education', pr.education, 'location', pr.location_label, 'timezone', pr.timezone,
      'image', private.asset_url(pr.profile_image_asset_id), 'email', pr.contact_email, 'github', pr.github_url,
      'social', pr.social_links, 'statements', pr.statements, 'aiDisclosure', pr.ai_disclosure,
      'privacyNote', pr.privacy_note, 'footer', pr.footer_text, 'copyright', pr.copyright_text))
  from public.site_settings s cross join public.public_profile pr;
$$;

-- --------------------------------------------------------------- revisions
create or replace function private.record_snapshot(p_type text, p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t text := private.table_for(p_type); j jsonb;
begin
  if t is null then raise exception 'Unknown content type %', p_type; end if;
  if p_type in ('settings','profile') then
    execute format('select to_jsonb(x) from public.%I x', t) into j;
  else
    execute format('select to_jsonb(x) from public.%I x where x.id = $1', t) into j using p_id;
  end if;
  if j is null then return null; end if;
  if p_type = 'project' then
    j := j || jsonb_build_object(
      '_links', coalesce((select jsonb_agg(to_jsonb(l) order by l.position) from public.project_links l where l.project_id = p_id), '[]'),
      '_gallery', coalesce((select jsonb_agg(to_jsonb(g) order by g.position) from public.project_gallery g where g.project_id = p_id), '[]'),
      '_tags', coalesce((select jsonb_agg(t2.tag) from public.project_tags t2 where t2.project_id = p_id), '[]'));
  elsif p_type = 'paper' then
    j := j || jsonb_build_object(
      '_metrics', coalesce((select jsonb_agg(to_jsonb(m) order by m.position) from public.research_metrics m where m.paper_id = p_id), '[]'),
      '_links', coalesce((select jsonb_agg(to_jsonb(l) order by l.position) from public.research_links l where l.paper_id = p_id), '[]'));
  end if;
  return j;
end $$;

create or replace function private.save_revision(p_type text, p_id uuid, p_action text, p_summary text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare j jsonb; prev jsonb; n int; rid uuid; cid uuid := coalesce(p_id, '00000000-0000-0000-0000-000000000000');
begin
  j := private.record_snapshot(p_type, p_id);
  if j is null then raise exception 'Record not found'; end if;
  select r.new_state, r.revision_number into prev, n from public.content_revisions r
   where r.content_type = p_type and r.content_id = cid order by r.revision_number desc limit 1;
  if prev is not null and (prev - array['updated_at','version','publication_state','published_at']) = (j - array['updated_at','version','publication_state','published_at'])
     and p_action = 'save' then
    return null; -- nothing changed since the last snapshot
  end if;
  insert into public.content_revisions (content_type, content_id, revision_number, action, summary, previous_state, new_state, actor)
  values (p_type, cid, coalesce(n, 0) + 1, p_action, coalesce(p_summary, ''), prev, j, auth.uid())
  returning id into rid;
  return rid;
end $$;

create or replace function public.save_revision(p_type text, p_id uuid, p_summary text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner();
  return private.save_revision(p_type, p_id, 'save', p_summary);
end $$;


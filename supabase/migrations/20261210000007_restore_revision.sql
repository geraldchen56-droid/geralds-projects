
-- Restore content fields (not publication state) from a revision, children included.
create or replace function public.restore_revision(p_revision uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.content_revisions; t text; cols text; keep text[] := array['id','created_at','updated_at','version','publication_state','published_at','archived_at'];
begin
  perform private.require_owner();
  select * into r from public.content_revisions where id = p_revision;
  if not found then raise exception 'Revision not found'; end if;
  t := private.table_for(r.content_type);
  perform private.save_revision(r.content_type, nullif(r.content_id, '00000000-0000-0000-0000-000000000000'), 'before_restore', 'Automatic snapshot before restore');
  select string_agg(format('%I', c.column_name), ', ' order by c.ordinal_position) into cols
    from information_schema.columns c
   where c.table_schema = 'public' and c.table_name = t and c.column_name <> all (keep);
  if r.content_type in ('settings','profile') then
    execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1))', t, cols, cols, t) using r.new_state;
  else
    execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where id = $2', t, cols, cols, t)
      using r.new_state, r.content_id;
  end if;
  if r.content_type = 'project' then
    delete from public.project_links where project_id = r.content_id;
    insert into public.project_links select * from jsonb_populate_recordset(null::public.project_links, r.new_state->'_links');
    delete from public.project_gallery where project_id = r.content_id;
    insert into public.project_gallery select * from jsonb_populate_recordset(null::public.project_gallery, r.new_state->'_gallery');
    delete from public.project_tags where project_id = r.content_id;
    insert into public.project_tags (project_id, tag) select r.content_id, x from jsonb_array_elements_text(r.new_state->'_tags') x;
  elsif r.content_type = 'paper' then
    delete from public.research_metrics where paper_id = r.content_id;
    insert into public.research_metrics select * from jsonb_populate_recordset(null::public.research_metrics, r.new_state->'_metrics');
    delete from public.research_links where paper_id = r.content_id;
    insert into public.research_links select * from jsonb_populate_recordset(null::public.research_links, r.new_state->'_links');
  end if;
  perform private.save_revision(r.content_type, nullif(r.content_id, '00000000-0000-0000-0000-000000000000'), 'restore',
    'Restored revision ' || r.revision_number);
end $$;


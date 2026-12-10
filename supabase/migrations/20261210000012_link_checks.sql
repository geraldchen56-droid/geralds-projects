-- Link check support: the owner's browser asks the site server (Vercel Function) to
-- check links; the server acts with the owner's own session (no secret key).

create or replace function public.link_targets() returns table (content_type text, content_id uuid, url text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_owner();
  return query select distinct * from (
    select 'project'::text, p.id, p.live_url from public.projects p where p.live_url <> '' and p.publication_state in ('published','unlisted')
    union all select 'project', p.id, p.github_url from public.projects p where p.github_url <> '' and p.publication_state in ('published','unlisted')
    union all select 'project', l.project_id, l.url from public.project_links l join public.projects p on p.id = l.project_id
      where l.is_visible and p.publication_state in ('published','unlisted')
    union all select 'paper', r.id, r.public_explainer_url from public.research_papers r where r.public_explainer_url <> '' and r.publication_state in ('published','unlisted')
    union all select 'paper', r.id, r.repository_url from public.research_papers r where r.repository_url <> '' and r.publication_state in ('published','unlisted')
    union all select 'paper', l.paper_id, l.url from public.research_links l join public.research_papers r on r.id = l.paper_id
      where l.is_visible and r.publication_state in ('published','unlisted')
    union all select 'refutation', f.id, f.source_url from public.refutations f where f.source_url <> '' and f.publication_state in ('published','unlisted')
    union all select 'explainer', e.id, e.url from public.explainers e where e.url <> '' and e.publication_state in ('published','unlisted')
  ) x(content_type, content_id, url) where x.url is not null;
end $$;

create or replace function public.record_link_checks(p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform private.require_owner();
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'Bad input'; end if;
  insert into public.link_checks (content_type, content_id, url, status, ok, error)
  select left(x->>'content_type', 40), (x->>'content_id')::uuid, left(x->>'url', 2000), nullif(x->>'status','')::int,
         coalesce((x->>'ok')::boolean, false), left(x->>'error', 300)
    from jsonb_array_elements(p_rows) x;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.link_targets() from public, anon;
revoke all on function public.record_link_checks(jsonb) from public, anon;
grant execute on function public.link_targets() to authenticated;
grant execute on function public.record_link_checks(jsonb) to authenticated;

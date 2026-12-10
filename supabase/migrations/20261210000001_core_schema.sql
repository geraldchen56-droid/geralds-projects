-- Gerald Chen portfolio: core schema.
-- Single owner. Working records are owner-only (RLS). The public site reads
-- only curated snapshots in published_content plus a few non-sensitive
-- structural tables (categories, areas, redirects).

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- enums
create type public.pub_state as enum ('draft','private','unlisted','published','archived');
create type public.dev_status as enum ('unspecified','planned','in_progress','completed','maintained','discontinued');
create type public.academic_status as enum (
  'idea','researching','working_paper','draft_complete','ready_to_submit','submitted',
  'under_review','revisions_requested','revised_resubmitted','conditionally_accepted',
  'accepted','published','rejected','withdrawn','archived');
create type public.refutation_scope as enum (
  'unclassified','full_conjecture_false','special_case_false','printed_threshold_incorrect',
  'numerical_table_error','missing_hypothesis','typographical','unresolved_suspected');
create type public.verification_state as enum (
  'not_recorded','unverified','in_progress','computationally_verified',
  'mathematically_verified','independently_verified','disputed');
create type public.author_contact_status as enum (
  'not_recorded','not_contacted','contact_prepared','contacted','awaiting_response',
  'response_received','correction_acknowledged','disagreement','further_investigation');
create type public.comment_status as enum ('unresolved','in_progress','addressed','verified');

-- ---------------------------------------------------------------- helpers
create table public.admin_users (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Gerald Chen',
  created_at   timestamptz not null default now(),
  enabled      boolean not null default true,
  last_login_at timestamptz
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from anon, authenticated;
grant select on public.admin_users to authenticated;
create policy admin_users_self_read on public.admin_users for select to authenticated
  using (user_id = (select auth.uid()));

-- Owner check. Bound to the auth user UUID, never to e-mail or metadata.
-- If the owner has a verified MFA factor, the session must be aal2.
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.enabled)
     and ( coalesce(auth.jwt()->>'aal','aal1') = 'aal2'
           or not exists (select 1 from auth.mfa_factors f
                          where f.user_id = auth.uid() and f.status = 'verified') );
$$;
revoke all on function public.is_owner() from public;
grant execute on function public.is_owner() to anon, authenticated;

create or replace function public.record_login() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.admin_users set last_login_at = now() where user_id = auth.uid() and enabled;
  return found;
end $$;
revoke all on function public.record_login() from public, anon;
grant execute on function public.record_login() to authenticated;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then new.version := coalesce(old.version, 0) + 1; end if;
  return new;
end $$;

create or replace function private.valid_url(u text) returns boolean language sql immutable set search_path = '' as $$
  select u is null or u = '' or (u ~ '^https://[^\s<>"''`]+$' and length(u) <= 2048)
      or (u ~ '^/[A-Za-z0-9._~!$&()*+,;=:@%/#?-]*$' and u !~ '^//' and length(u) <= 1024);
$$;

-- slugs: lowercase words joined by single hyphens
create or replace function private.valid_slug(s text) returns boolean language sql immutable set search_path = '' as $$
  select s ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(s) between 1 and 80;
$$;

-- routes a project slug must never take over
create or replace function private.reserved_slug(s text) returns boolean language sql immutable set search_path = '' as $$
  select s = any (array['admin','api','assets','media','papers','explainers','auth','covers','m',
    'research','refutations','projects','project','index','404','sitemap','robots','favicon',
    '_vercel','static','public','login','logout','preview','supabase','storage','well-known']);
$$;

-- ---------------------------------------------------------------- media
create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  storage_bucket text not null,          -- 'static' = served from the repo by Vercel
  object_path text not null,
  original_filename text,
  display_name text not null default '',
  asset_type text not null check (asset_type in ('image','video','pdf','document','data','code','other')),
  mime_type text,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  width int, height int, duration_seconds numeric,
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  alt_text text, caption text, credit text, source_url text, license text,
  visibility text not null default 'private' check (visibility in ('public','private')),
  status text not null default 'ready' check (status in ('staged','ready','failed')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1,
  unique (storage_bucket, object_path),
  check (private.valid_url(source_url)),
  check ((storage_bucket in ('static','public-media','public-documents')) = (visibility = 'public'))
);

-- ---------------------------------------------------------------- site
create table public.site_settings (
  id boolean primary key default true check (id),
  site_title text not null,
  meta_description text not null default '',
  home_headline text not null default '',
  home_intro_label text not null default '',
  home_sections jsonb not null default '[{"id":"research","visible":true},{"id":"refutations","visible":true},{"id":"projects","visible":true},{"id":"about","visible":true}]',
  home_layout text not null default 'sections' check (home_layout in ('sections','strip')),
  cards_per_row int not null default 4 check (cards_per_row between 2 and 4),
  show_kind boolean not null default true,
  show_categories boolean not null default true,
  outline boolean not null default true,
  featured_papers_count int not null default 3 check (featured_papers_count between 0 and 20),
  featured_refutations_count int not null default 5 check (featured_refutations_count between 0 and 30),
  featured_projects_count int not null default 0 check (featured_projects_count between 0 and 50),
  clock_visible boolean not null default true,
  clock_timezone text not null default 'Asia/Shanghai',
  clock_label text not null default 'Shanghai',
  contact_visible boolean not null default true,
  footer_visible boolean not null default true,
  nav_links jsonb not null default '[]',
  theme_default text not null default 'dark' check (theme_default in ('dark','light')),
  default_seo_image_asset_id uuid references public.media_assets(id) on delete restrict,
  social_description text not null default '',
  announcement_text text not null default '' check (length(announcement_text) <= 280),
  announcement_url text not null default '' check (private.valid_url(announcement_url)),
  maintenance_mode boolean not null default false,
  updated_at timestamptz not null default now(),
  version int not null default 1,
  check (jsonb_typeof(home_sections) = 'array' and jsonb_typeof(nav_links) = 'array')
);

create table public.public_profile (
  id boolean primary key default true check (id),
  display_name text not null,
  subtitle text not null default '',
  short_intro text not null default '',
  biography text not null default '',
  education text not null default '',
  location_label text not null default '',
  timezone text not null default 'Asia/Shanghai',
  profile_image_asset_id uuid references public.media_assets(id) on delete restrict,
  contact_email text not null default '',
  github_url text not null default '' check (private.valid_url(github_url)),
  social_links jsonb not null default '[]' check (jsonb_typeof(social_links) = 'array'),
  statements jsonb not null default '[]' check (jsonb_typeof(statements) = 'array'),
  ai_disclosure text not null default '',
  privacy_note text not null default '',
  footer_text text not null default '',
  copyright_text text not null default '',
  updated_at timestamptz not null default now(),
  version int not null default 1
);

-- private owner details: never published
create table public.owner_private (
  id boolean primary key default true check (id),
  private_email text, phone text, notes text,
  updated_at timestamptz not null default now(),
  version int not null default 1
);

-- ---------------------------------------------------------------- projects
create table public.project_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (private.valid_slug(slug)),
  name text not null check (length(name) between 1 and 120),
  description text not null default '',
  position int not null default 0,
  is_visible boolean not null default true,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (private.valid_slug(slug) and not private.reserved_slug(slug)),
  name text not null check (length(name) between 1 and 160),
  display_title text not null default '',
  short_description text not null default '',
  project_kind text not null default '',
  year text not null default '' check (year = '' or year ~ '^[0-9]{4}(–[0-9]{4})?$'),
  why_i_built_it text not null default '',
  what_it_does text not null default '',
  long_description text not null default '',
  live_url text not null default '' check (private.valid_url(live_url)),
  github_url text not null default '' check (private.valid_url(github_url)),
  development_status public.dev_status not null default 'unspecified',
  status_label text not null default '' check (length(status_label) <= 40),
  publication_state public.pub_state not null default 'draft',
  featured boolean not null default false,
  homepage_eligible boolean not null default true,
  position int not null default 0,
  category_id uuid references public.project_categories(id) on delete set null,
  cover_video_asset_id uuid references public.media_assets(id) on delete restrict,
  cover_poster_asset_id uuid references public.media_assets(id) on delete restrict,
  wide_screenshot_asset_id uuid references public.media_assets(id) on delete restrict,
  video_credit text not null default '',
  seo_title text not null default '',
  seo_description text not null default '',
  social_image_asset_id uuid references public.media_assets(id) on delete restrict,
  metadata jsonb not null default '{}' check (jsonb_typeof(metadata) = 'object'),
  private_notes text not null default '',
  analytics_url text not null default '' check (private.valid_url(analytics_url)),
  last_link_check_at timestamptz,
  last_link_status int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  archived_at timestamptz,
  version int not null default 1
);
create index on public.projects (category_id, position);

create table public.project_links (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  link_type text not null default 'custom' check (link_type in ('live','github','docs','video','paper','explainer','custom')),
  label text not null check (length(label) between 1 and 120),
  url text not null check (url <> '' and private.valid_url(url)),
  position int not null default 0,
  is_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);
create index on public.project_links (project_id, position);

create table public.project_gallery (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  asset_id uuid not null references public.media_assets(id) on delete restrict,
  caption text not null default '',
  alt_text text not null default '',
  position int not null default 0,
  is_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);
create index on public.project_gallery (project_id, position);
create index on public.project_gallery (asset_id);

create table public.project_tags (
  project_id uuid not null references public.projects(id) on delete cascade,
  tag text not null check (length(tag) between 1 and 40),
  primary key (project_id, tag)
);

-- ---------------------------------------------------------------- research
create table public.journals (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  url text not null default '' check (private.valid_url(url)),
  submission_portal text not null default '' check (private.valid_url(submission_portal)),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);

create table public.research_papers (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (private.valid_slug(slug)),
  title text not null check (length(title) between 1 and 400),
  short_title text not null default '',
  abstract text not null default '',
  research_field text not null default '',
  research_subfield text not null default '',
  year text not null default '',
  authors jsonb not null default '["Gerald Chen"]' check (jsonb_typeof(authors) = 'array'),
  author_display_text text not null default 'Gerald Chen',
  academic_status public.academic_status not null default 'idea',
  status_display text not null default '' check (length(status_display) <= 60),
  publication_state public.pub_state not null default 'draft',
  target_venue text not null default '',
  published_venue text not null default '',
  doi text not null default '' check (doi = '' or doi ~ '^10\.[0-9]{4,9}/\S+$'),
  citation text not null default '',
  publication_date date,
  featured boolean not null default false,
  position int not null default 0,
  public_pdf_asset_id uuid references public.media_assets(id) on delete restrict,
  pdf_published_at timestamptz,
  public_explainer_url text not null default '' check (private.valid_url(public_explainer_url)),
  repository_url text not null default '' check (private.valid_url(repository_url)),
  seo_title text not null default '',
  seo_description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  archived_at timestamptz,
  version int not null default 1
);

create table public.research_metrics (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.research_papers(id) on delete cascade,
  display_value text not null check (length(display_value) between 1 and 120),
  label text not null default '',
  description text not null default '',
  unit text not null default '',
  position int not null default 0,
  is_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);
create index on public.research_metrics (paper_id, position);

create table public.research_links (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.research_papers(id) on delete cascade,
  link_type text not null default 'custom' check (link_type in ('explainer','code','reproducibility','article','doi','arxiv','journal','supplementary','dataset','presentation','custom')),
  label text not null check (length(label) between 1 and 120),
  url text not null check (url <> '' and private.valid_url(url)),
  position int not null default 0,
  is_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);
create index on public.research_links (paper_id, position);

-- private research workspace (never in public snapshots)
create table public.research_manuscripts (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.research_papers(id) on delete cascade,
  version_label text not null,
  uploaded_at timestamptz not null default now(),
  pdf_asset_id uuid references public.media_assets(id) on delete restrict,
  source_asset_id uuid references public.media_assets(id) on delete restrict,
  word_count int check (word_count is null or word_count >= 0),
  page_count int check (page_count is null or page_count >= 0),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  change_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);
create index on public.research_manuscripts (paper_id);

create table public.research_submissions (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.research_papers(id) on delete cascade,
  journal_id uuid references public.journals(id) on delete set null,
  journal_name text not null default '',
  journal_url text not null default '' check (private.valid_url(journal_url)),
  submission_portal text not null default '' check (private.valid_url(submission_portal)),
  submission_identifier text not null default '',
  submission_type text not null default '',
  fee_amount numeric(10,2), fee_currency text not null default '' check (fee_currency = '' or fee_currency ~ '^[A-Z]{3}$'),
  submitted_on date,
  processing_estimate text not null default '',
  review_status public.academic_status not null default 'ready_to_submit',
  revision_deadline date,
  decision_date date, acceptance_date date, publication_date date,
  published_url text not null default '' check (private.valid_url(published_url)),
  doi text not null default '',
  certificate_asset_id uuid references public.media_assets(id) on delete restrict,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);
create index on public.research_submissions (paper_id);
create index on public.research_submissions (revision_deadline);

create table public.submission_correspondence (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.research_submissions(id) on delete cascade,
  occurred_on date not null default current_date,
  direction text not null default 'outgoing' check (direction in ('incoming','outgoing')),
  subject text not null default '',
  summary text not null default '',
  attachment_asset_id uuid references public.media_assets(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);

create table public.research_documents (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.research_papers(id) on delete cascade,
  submission_id uuid references public.research_submissions(id) on delete set null,
  doc_type text not null default 'other' check (doc_type in ('acceptance','certificate','correspondence','reproducibility','supplementary','response_to_reviewers','other')),
  title text not null,
  asset_id uuid references public.media_assets(id) on delete restrict,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);

create table public.reviewer_comments (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.research_papers(id) on delete cascade,
  submission_id uuid references public.research_submissions(id) on delete set null,
  reviewer_label text not null default 'Reviewer 1',
  comment text not null,
  response text not null default '',
  status public.comment_status not null default 'unresolved',
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);

create table public.research_tasks (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid references public.research_papers(id) on delete cascade,
  title text not null,
  due_on date,
  done boolean not null default false,
  notes text not null default '',
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);

create table public.research_experiments (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.research_papers(id) on delete cascade,
  name text not null,
  git_commit_sha text not null default '' check (git_commit_sha = '' or git_commit_sha ~ '^[0-9a-f]{7,40}$'),
  dataset_version text not null default '',
  dataset_checksum text not null default '',
  random_seed text not null default '',
  parameters jsonb not null default '{}',
  command text not null default '',
  output_asset_ids uuid[] not null default '{}',
  executed_at timestamptz,
  reproduction_notes text not null default '',
  verification_status text not null default 'unverified' check (verification_status in ('unverified','reproduced','failed','partial')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);

create table public.research_datasets (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid references public.research_papers(id) on delete cascade,
  name text not null,
  dataset_version text not null default '',
  checksum text not null default '',
  source_url text not null default '' check (private.valid_url(source_url)),
  asset_id uuid references public.media_assets(id) on delete restrict,
  license text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);

-- ---------------------------------------------------------------- refutations
create table public.mathematical_areas (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (private.valid_slug(slug)),
  name text not null unique,
  description text not null default '',
  position int not null default 0,
  is_visible boolean not null default true,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);

create table public.refutations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (private.valid_slug(slug) or slug ~ '^[a-z0-9]+([-_][a-z0-9]+)*$'),
  title text not null,
  conjecture_name text not null default '',
  conjecture_number text not null default '',
  conjecture_statement text not null default '',
  source_title text not null default '',
  source_authors text not null default '',
  source_reference text not null default '',
  source_url text not null default '' check (private.valid_url(source_url)),
  arxiv_id text not null default '',
  doi text not null default '',
  area_id uuid references public.mathematical_areas(id) on delete set null,
  subfield text not null default '',
  counterexample text not null default '',
  witness text not null default '',
  summary text not null default '',
  proof text not null default '',
  scope_of_refutation public.refutation_scope not null default 'unclassified',
  date_discovered date,
  written_on date,
  display_date text not null default '',
  verification_status public.verification_state not null default 'not_recorded',
  author_contact_status public.author_contact_status not null default 'not_recorded',
  publication_state public.pub_state not null default 'draft',
  featured boolean not null default false,
  position int not null default 0,
  public_pdf_asset_id uuid references public.media_assets(id) on delete restrict,
  working_pdf_asset_id uuid references public.media_assets(id) on delete restrict,
  correction_notice text not null default '',
  publish_checklist jsonb not null default '{}' check (jsonb_typeof(publish_checklist) = 'object'),
  owner_override_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  archived_at timestamptz,
  version int not null default 1
);
create index on public.refutations (area_id);
create index on public.refutations (position);

create table public.refutation_verifications (
  id uuid primary key default gen_random_uuid(),
  refutation_id uuid not null references public.refutations(id) on delete cascade,
  verification_method text not null check (verification_method in ('mathematical','computational','manual','independent')),
  exact_arithmetic_used boolean not null default false,
  verification_code_asset_id uuid references public.media_assets(id) on delete restrict,
  verification_output_asset_id uuid references public.media_assets(id) on delete restrict,
  repository_url text not null default '' check (private.valid_url(repository_url)),
  git_commit_sha text not null default '' check (git_commit_sha = '' or git_commit_sha ~ '^[0-9a-f]{7,40}$'),
  reproduction_command text not null default '',
  exact_values text not null default '',
  independent_check boolean not null default false,
  verified_at timestamptz,
  verification_notes text not null default '',
  verified_by text not null default '',
  status text not null default 'pending' check (status in ('pending','passed','failed','inconclusive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);

create table public.refutation_correspondence (
  id uuid primary key default gen_random_uuid(),
  refutation_id uuid not null references public.refutations(id) on delete cascade,
  author_name text not null default '',
  author_email text not null default '',
  contacted_on date,
  method text not null default 'email',
  subject text not null default '',
  notes text not null default '',
  reply_on date,
  reply_summary text not null default '',
  status public.author_contact_status not null default 'not_contacted',
  attachment_asset_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);

-- ---------------------------------------------------------------- explainers
create table public.explainers (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (private.valid_slug(slug)),
  title text not null,
  description text not null default '',
  paper_id uuid references public.research_papers(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  url text not null check (url <> '' and private.valid_url(url)),
  is_external boolean not null default false,
  static_directory text not null default '',
  publication_state public.pub_state not null default 'draft',
  position int not null default 0,
  preview_asset_id uuid references public.media_assets(id) on delete restrict,
  version_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  archived_at timestamptz,
  version int not null default 1
);

-- ---------------------------------------------------------------- redirects
create table public.redirects (
  id uuid primary key default gen_random_uuid(),
  old_path text not null unique check (old_path ~ '^/[a-z0-9][a-z0-9/_-]*$' and old_path !~ '//'),
  destination_path text not null check (private.valid_url(destination_path) and destination_path <> ''),
  redirect_type int not null default 308 check (redirect_type in (301,302,307,308)),
  enabled boolean not null default true,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1,
  check (old_path <> destination_path)
);

create or replace function private.check_redirect() returns trigger language plpgsql set search_path = '' as $$
declare cur text := new.destination_path; hops int := 0; first_seg text;
begin
  first_seg := split_part(substr(new.old_path, 2), '/', 1);
  if private.reserved_slug(first_seg) then
    raise exception 'Redirect source % collides with a reserved route', new.old_path using errcode = '23514';
  end if;
  -- follow internal chain; reject loops
  while cur like '/%' and hops < 20 loop
    if cur = new.old_path then
      raise exception 'Redirect loop through %', new.old_path using errcode = '23514';
    end if;
    select r.destination_path into cur from public.redirects r
      where r.old_path = cur and r.enabled and r.id <> new.id;
    exit when not found;
    hops := hops + 1;
  end loop;
  if hops >= 20 then raise exception 'Redirect chain too long' using errcode = '23514'; end if;
  return new;
end $$;
create trigger redirects_check before insert or update on public.redirects
  for each row execute function private.check_redirect();

-- ---------------------------------------------------------------- publishing
create table public.published_content (
  id uuid primary key default gen_random_uuid(),
  content_type text not null check (content_type in ('project','paper','refutation','explainer','site')),
  entity_id uuid not null,
  slug text not null,
  visibility text not null check (visibility in ('published','unlisted')),
  position int not null default 0,
  featured boolean not null default false,
  group_key text,
  payload jsonb not null,
  published_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (content_type, entity_id),
  unique (content_type, slug)
);
create index on public.published_content (content_type, visibility, position);

create table public.content_revisions (
  id uuid primary key default gen_random_uuid(),
  content_type text not null,
  content_id uuid not null,
  revision_number int not null,
  action text not null,
  summary text not null default '',
  previous_state jsonb,
  new_state jsonb not null,
  actor uuid,
  created_at timestamptz not null default now(),
  unique (content_type, content_id, revision_number)
);
create index on public.content_revisions (content_type, content_id, created_at desc);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  content_type text not null,
  content_id text,
  summary text not null default '',
  changed_fields text[]
);
create index on public.audit_logs (at desc);
create index on public.audit_logs (content_type, content_id, at desc);

create table public.publication_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  content_type text not null,
  content_id uuid,
  slug text,
  action text not null check (action in ('publish','unpublish','archive','restore','publish_pdf','unpublish_pdf','replace_pdf','correction','override','reorder')),
  notes text not null default ''
);
create index on public.publication_events (at desc);

create table public.backups (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('content_export','full_export','restore_test')),
  record_counts jsonb not null default '{}',
  sha256 text,
  size_bytes bigint,
  storage_path text,
  validated boolean not null default false,
  notes text not null default ''
);

create table public.link_checks (
  id bigint generated always as identity primary key,
  checked_at timestamptz not null default now(),
  content_type text not null,
  content_id uuid,
  url text not null,
  status int,
  ok boolean not null,
  error text
);
create index on public.link_checks (checked_at desc);

create table public.system_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  level text not null default 'error' check (level in ('info','warning','error')),
  source text not null,
  message text not null check (length(message) <= 2000)
);
create index on public.system_events (at desc);

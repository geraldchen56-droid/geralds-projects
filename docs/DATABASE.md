# Database

Supabase project `geralds-portfolio` (ref `fnwkudyzpdxzmvodprtx`). Migrations are in `supabase/migrations/`
(applied in name order; `…0010_function_grants.sql` was renamed from `…0006`, its content was applied once).

## Tables

| Area | Tables |
|---|---|
| Owner | `admin_users` (user_id = auth UUID; the only source of admin rights), `owner_private` |
| Site | `site_settings` (single row), `public_profile` (single row), `redirects` |
| Projects | `project_categories`, `projects`, `project_links`, `project_gallery`, `project_tags` |
| Research (public parts) | `research_papers`, `research_metrics`, `research_links`, `explainers` |
| Research (private workspace) | `research_manuscripts`, `research_submissions`, `submission_correspondence`, `journals`, `research_documents`, `reviewer_comments`, `research_tasks`, `research_experiments`, `research_datasets` |
| Refutations | `mathematical_areas`, `refutations`, `refutation_verifications`, `refutation_correspondence` |
| Media | `media_assets` (bucket + path, sha256, size, dimensions, visibility, status staged/ready/failed, archived_at) |
| Publishing | `published_content` (public snapshots), `content_revisions`, `publication_events` |
| Logs | `audit_logs` (changed field names only, never values; autosaves merged per 10 min), `system_events`, `link_checks`, `backups` |
| Internal | `migration_tokens` (RLS on, no policy = no client access) |

Every editable table has `version` (bumped by trigger `private.touch`) and `updated_at`.

## States

- `pub_state`: draft, private, unlisted, published, archived (website visibility).
- `academic_status`: idea … published, rejected, withdrawn, archived (private research status, separate from visibility).
- `refutation_scope`, `verification_state`, `author_contact_status`: start as `unclassified` / `not_recorded`;
  nothing was invented during migration.

## Functions (all `security definer`, `search_path = ''`, owner check inside)

| Function | Purpose |
|---|---|
| `is_owner()` | true only if `auth.uid()` is an enabled row in `admin_users` **and** (session is aal2 or the user has no verified MFA factor) |
| `record_login()` | stamps `admin_users.last_login_at` |
| `publish(type, id, visibility, override)`, `unpublish(type, id, state)`, `publish_site()` | publishing |
| `set_paper_pdf(paper, asset, confirm)` | separate, explicit action to make a manuscript PDF public; needs `confirm = true` and a `public-documents` PDF |
| `save_revision`, `restore_revision` | version history |
| `preview_payload(type, id)` | draft payload for the owner's preview |
| `reorder(type, ids, group)` | atomic ordering, also moves projects between categories |
| `duplicate_project`, `replace_asset`, `media_usage`, `storage_usage`, `dashboard_stats`, `admin_search` | workspace utilities |
| `link_targets`, `record_link_checks` | owner link check |
| `get_public_item(type, slug)` | public: one published **or unlisted** snapshot by exact slug |

## Grants

- `anon`: `select` on `published_content` (RLS: published only), selected columns of `project_categories`,
  `mathematical_areas`, `redirects`; execute on `is_owner`, `get_public_item`. Nothing else.
- `authenticated`: table privileges exist, but every policy is `(select public.is_owner())`. A signed-in
  stranger sees zero rows and cannot write (see TEST_REPORT).
- Snapshots, revisions, audit and event tables are read-only for clients; only the functions write them.

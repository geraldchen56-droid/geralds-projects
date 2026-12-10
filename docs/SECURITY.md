# Security

## Who can do what

| Actor | Can |
|---|---|
| Visitor (anon) | Read published snapshots, visible categories/areas, enabled redirects, public storage files by URL. |
| Signed-in non-owner | Same as visitor. Every owner policy returns zero rows; every owner function raises `Not authorised`. The workspace signs them out at once. |
| Owner | Everything, through RLS policies and owner-checked functions. |

## Authentication

- Owner = auth user `20f8f746-a66a-48c8-9a74-8fa45ab9cb2e` in `admin_users`. Rights are bound to this **UUID**,
  never to an email address or to `user_metadata`/`app_metadata` (which users can edit or which other tools set).
  Tested: a JWT with `user_metadata.role = admin` and `app_metadata.role = admin` gets nothing.
- The first account to sign in is **not** made admin. The owner row was inserted once by the migration function.
- No public sign-up path in the app: the email link uses `shouldCreateUser: false`, and the sign-in form gives the same
  message for every address (no account discovery).
- Google sign-in: button present; works after the Google provider is configured in Supabase (manual step).
  A Google account that is not the owner is refused and signed out.
- Optional TOTP MFA (Settings → Security). When a verified factor exists, `is_owner()` is false until the session is
  `aal2`, so a stolen email link alone is not enough. Tested with a simulated factor (aal1 → false, aal2 → true).
- No passwords are stored or set by this project. "Sign out everywhere" revokes all refresh tokens.

## Keys

- Browser and Vercel use only the **publishable** key `sb_publishable_…`, which is designed to be public.
- No service-role or secret key is stored in the repository, in Vercel, or in browser code.
  The one-time migration ran inside Supabase (Edge Function `migrate-content`) with a single-use token whose
  SHA-256 hash was stored in `migration_tokens`; the token has expired.
- `.env.example` contains placeholders only.

## Database

- RLS is on for every table. Default privileges for new tables/functions are revoked from `anon` and `authenticated`.
- All `security definer` functions use `set search_path = ''` and check `is_owner()` first.
- Validation triggers (slugs, https URLs, DOI/sha256 formats) run in the database, not only in the browser.
- Audit log stores changed **field names**, not values, so private text does not leak into logs.

## Storage

- Public buckets (`public-media`, `public-documents`) hold only files deliberately made public. Files cannot be listed by
  visitors (no anon policy on `storage.objects`); they are fetched by exact URL.
- Private buckets serve only short-lived signed URLs (2–10 minutes) to the owner.
- Upload rules: MIME allow-list per bucket, size limits (25–50 MB), SVG/HTML/JS refused (bucket MIME list, storage policy
  regex, and client check), path must begin with a random UUID folder, SHA-256 de-duplication.
- `/m/*` responses carry `Content-Security-Policy: default-src 'none'; sandbox`.
- A private file becomes public only through an explicit "Make public copy" action; the private original stays private.

## Web

- `/admin`: strict CSP (`script-src 'self'`, no inline scripts; Supabase host only for connect/img/media),
  `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `no-store`, `noindex`. All DOM is built with `textContent`
  (no `innerHTML` with user data). KaTeX runs with `trust: false`.
- Site-wide: HSTS, nosniff, Referrer-Policy, Permissions-Policy, `X-Frame-Options: SAMEORIGIN`.
- `robots.txt` disallows `/admin` and `/api/`.
- Link check runs on the server with the owner's token, only for URLs already in published content,
  https only, private/loopback/link-local addresses refused, 7 s timeout, 200 URLs max.

## Publishing safeguards

- Hidden refutations stay drafts; publishing one needs the 8-item checklist, a recorded source and counterexample,
  a scope other than "unclassified", and either recorded author contact or a written override (stored and logged).
- Making a manuscript PDF public is a separate action that requires typing `PUBLISH PDF` and a server-side `confirm = true`.
- The workspace never sends email or contacts anyone.

## Known exposures and limits

1. **Hidden refutation PDFs were public before this work.** The 17 hidden notes were served at
   `/papers/notes/*.pdf` on the live site and are in the **public** GitHub repository history. They were removed from
   the deployed folder (verified 404 on the preview), but copies remain in Git history and may be in caches or archives.
   Removing them from history needs a force-push rewrite of a public repository; that was not done without your approval.
2. Supabase advisor warnings `security_definer_function_executable` are expected: each listed function checks
   `is_owner()` itself (tested). `is_owner` and `get_public_item` are intentionally callable by visitors.
3. `migration_tokens` has RLS on and no policy on purpose (no client access).
4. "Leaked password protection" advisor: not relevant, no passwords are used; can be turned on anyway.
5. Free-plan limits: no point-in-time recovery, no automatic downloadable backups (see BACKUP_AND_RESTORE).
6. Until the Supabase Auth **Site URL / Redirect URLs** are set, the email sign-in link may point to the wrong address
   (manual step in DEPLOYMENT).

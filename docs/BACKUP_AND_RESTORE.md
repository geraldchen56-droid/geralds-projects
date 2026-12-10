# Backup and restore

## What the Free plan gives (and does not)

- Supabase Free: **no** downloadable daily backups and **no** point-in-time recovery. (Pro, $25/month, adds daily
  backups kept 7 days. Not purchased.)
- Vercel keeps every deployment; code rollback is instant (DEPLOYMENT.md).
- Git keeps the code, migrations, the seed bundle and the original JSON (`supabase/seed/legacy/`).

## Backups you make

Workspace → **Backups → Export backup now**:
1. Reads every content table (including private research records and revision history).
2. Computes a SHA-256 over the tables, checks counts, downloads `backup-YYYY-MM-DD-HH-MM-SS.json` to your computer.
3. Uploads the same file to the private `backups` bucket, downloads it again, compares checksums, and records the result
   in the `backups` table ("verified").

Do this after every important change and at least monthly. Keep the downloaded file somewhere outside Supabase
(for example your own drive).

**Not inside the JSON**: the storage files themselves (videos, PDFs). Their rows (path, size, SHA-256) are included.
Repository media is in Git. For files uploaded to Supabase, also keep your own originals, or download them from the
Media page.

## Check a backup

Backups → **Check a backup file**: verifies format, checksum and counts in the browser. Nothing is changed.
Each check is logged as `restore_test`.

## Restore

| Situation | How |
|---|---|
| One record edited badly | Open it → **History** → Restore → Publish. |
| Records deleted by mistake | Backups → **Restore missing records** → choose a backup. Adds back rows whose IDs are missing, parents first; never overwrites; content comes back as **draft**. |
| Whole database lost | 1. Create a new Supabase project (Free). 2. Apply `supabase/migrations/*` in order. 3. Create the owner user (sign in once by email link after enabling sign-ups temporarily), then insert its UUID into `admin_users` in the SQL editor. 4. Sign in to the workspace and use **Restore missing records** with the latest backup. 5. Re-upload Supabase-stored media from your originals. 6. Update `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` in Vercel and redeploy. 7. Publish the content. |
| Last resort | Redeploy branch `backup/pre-supabase-original`: the original static site with no database. |

## Tested

- Revision save → edit → restore returned the exact previous value (rolled back afterwards; see TEST_REPORT).
- Backup export, checksum verification and "restore missing records" ran in the browser test against a mocked API
  (UI path); a live export needs your sign-in and is the first thing to do after you sign in.

# Deployment

## Environments

| Item | Value |
|---|---|
| Vercel project | `geralds-projects` (team `geralds-projects-37cbf5b9`), Git-connected, Hobby plan |
| Production | https://geralds-projects.vercel.app (branch `main`) |
| Previews | every pushed branch; protected by Vercel Authentication |
| Supabase | `geralds-portfolio`, ref `fnwkudyzpdxzmvodprtx`, region ap-southeast-1, Free plan |

## Environment variables (Vercel: production, preview, development)

| Name | Value | Secret? |
|---|---|---|
| `SUPABASE_URL` | `https://fnwkudyzpdxzmvodprtx.supabase.co` | no |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` | no (public by design) |
| `SITE_URL` | `https://geralds-projects.vercel.app` | no |
| `CRON_SECRET` | optional | yes, if set |

There is no Supabase secret/service-role key anywhere. Do not add one.

## Deploy

1. Database changes: add a file to `supabase/migrations/` and apply it (Supabase dashboard SQL editor, CLI
   `supabase db push`, or the MCP `apply_migration`). Apply before deploying code that needs it.
2. Code: push to a branch → check the preview → merge to `main` → Vercel deploys production.
3. Content: no deploy needed; publish in `/admin`.

## Manual Supabase Auth settings (once)

Supabase dashboard → Authentication → URL Configuration:
- **Site URL**: `https://geralds-projects.vercel.app`
- **Redirect URLs**: `https://geralds-projects.vercel.app/admin`, `https://geralds-projects.vercel.app/admin/**`
  (optional for previews: `https://*-geralds-projects-37cbf5b9.vercel.app/admin/**`)

Authentication → Sign In / Providers:
- Turn **off** "Allow new users to sign up" (the owner account already exists).
- Google (optional): create an OAuth client in Google Cloud (free), add the Supabase callback URL shown on that page,
  paste client ID/secret in Supabase.

## Rollback

| Problem | Action |
|---|---|
| Bad code deploy | Vercel → Deployments → previous production → "Instant Rollback". The pre-migration production deployment is `dpl_683wjmgQLAm4Cab9nA6QJE6aZPFQ`. |
| Return to the original static site entirely | Redeploy branch `backup/pre-supabase-original` (commit `edb91de`), or revert the merge on `main`. The old site needs no database. Note: this also brings back the 17 hidden PDFs under `/papers/notes/`. |
| Bad content | Workspace → record → History → Restore, then Publish. Or Unpublish. |
| Database damage | See BACKUP_AND_RESTORE.md. |

## Keep-alive

Vercel Cron calls `/api/site?r=cron` daily at 03:17 UTC (11:17 Shanghai). It reads the site snapshot so the Free
Supabase project is never idle for 7 days. Hobby allows daily crons; this uses one.

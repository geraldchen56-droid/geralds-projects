# geralds-projects

Gerald Chen's portfolio: research papers, refutation notes and projects.
Live at https://geralds-projects.vercel.app. Private workspace at https://geralds-projects.vercel.app/admin.

The public pages look and read exactly as before. The content now comes from a
Supabase database, and Gerald edits it in the private workspace instead of in JSON files.

## How it fits together

- **Public pages** (`index.html`, `research.html`, `refutations.html`, `projects.html`, `project.html`, `404.html`)
  are static files. `assets/site.js` draws the lists from `/api/public/*`.
- **`api/site.ts`** (one Vercel Function) reads *published snapshots* from Supabase with the public
  (publishable) key and returns them in the same JSON shape the old `projects.json` / `research.json` had.
  It also renders each project page's SEO tags (`/<slug>`), the sitemap, redirects, the daily keep-awake job
  and the owner-only link check.
- **`admin/`** is the private workspace (plain JavaScript, no build step). Only Gerald's account
  (bound by user ID in `admin_users`) can read or change anything.
- **`supabase/`** holds the database migrations, the one-time content-migration function and the seed bundle.
- `media/`, `covers/`, `explainers/` and `papers/notes/` are still served from this repository.
  New uploads go to Supabase Storage.

## Editing content

Use the workspace (`/admin`). Edits are saved as drafts; the public site changes only when you press **Publish**.
See [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md).

`projects.json` and `research.json` were moved to `supabase/seed/legacy/` as a record of the migration.
They are no longer read by the site.

## Documentation

| File | What it covers |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, data flow, publishing model |
| [docs/DATABASE.md](docs/DATABASE.md) | Tables, states, functions |
| [docs/SECURITY.md](docs/SECURITY.md) | Auth, RLS, storage, threats and limits |
| [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md) | How to use the workspace (simple English) |
| [docs/MIGRATION_REPORT.md](docs/MIGRATION_REPORT.md) | What was moved, exact counts, open issues |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Environment variables, deploy and rollback |
| [docs/BACKUP_AND_RESTORE.md](docs/BACKUP_AND_RESTORE.md) | Backups on the free plan, restore steps |
| [docs/TEST_REPORT.md](docs/TEST_REPORT.md) | What was tested and the results |

## Local development

No build step. Any static server works for the pages; the API needs `vercel dev` with the variables
from `.env.example`. Never put a Supabase secret or service-role key in this repository or in Vercel:
the site does not use one.

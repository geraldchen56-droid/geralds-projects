# Architecture

```
Browser (public)                     Browser (owner, /admin)
   │  static HTML/CSS/JS                 │  admin SPA (vanilla ES modules, vendored supabase-js 2.120.0, KaTeX 0.16.47)
   │  fetch /api/public/*                │  supabase-js with publishable key + owner session (PKCE)
   ▼                                     ▼
Vercel (Hobby)                        Supabase (Free, ap-southeast-1, ref fnwkudyzpdxzmvodprtx)
 ├─ static files from Git              ├─ Postgres + RLS (owner-only tables)
 ├─ api/site.ts (Node function)  ───►  ├─ published_content (public snapshots, anon read = published only)
 │   publishable key only              ├─ Auth (email link, Google optional, TOTP MFA optional)
 ├─ /m/* rewrite ─────────────────────►├─ Storage: public-media, public-documents (public);
 └─ Cron 03:17 UTC daily keep-awake    │   private-research, private-correspondence, private-certificates,
                                       │   private-drafts, backups (private, signed URLs only)
                                       └─ Edge Function migrate-content (one-time import, token now expired)
```

## Publishing model

1. Every editable record (project, paper, refutation, explainer) has a `publication_state`:
   `draft`, `private`, `unlisted`, `published`, `archived`.
2. Editing never changes the public site. The workspace autosaves the **draft** (2.5 s after typing stops),
   with optimistic concurrency (`version` column) so two windows cannot silently overwrite each other.
3. **Publish** calls `public.publish(type, id, visibility)`. It builds a public-only JSON payload
   (`private.*_payload`), checks rules (abstract present, refutation checklist, author-contact override,
   public assets only), and writes one row in `published_content`. That row is all the public site can read.
4. **Unlisted** projects get a snapshot with `visibility = 'unlisted'`: reachable at `/<slug>` (noindex),
   never in lists, home page or sitemap. Unlisted is not private.
5. **Unpublish / private / archive** removes the snapshot. Within about a minute (CDN `s-maxage=30`,
   `stale-while-revalidate=60`) the page is gone.
6. Each save with "Save" or "Save version", each publish and each restore writes a full snapshot in
   `content_revisions`. Any version can be restored as the new draft.

## Request flow (public)

- `/`, `/research`, `/refutations`, `/projects`: static HTML. `site.js` fetches `/api/public/home|research|projects|settings`.
- `/<slug>`: rewrite to `api/site?r=page`. Published or unlisted project → `project.html` with title, description,
  canonical, Open Graph, JSON-LD. Unknown slug → `redirects` table, else `404.html` with status 404.
  Reserved words (admin, api, assets, media, papers, …) never resolve to a project.
- `/sitemap.xml`: published projects, pages and local explainers.
- `/m/<public bucket>/<path>`: rewrite to Supabase public storage, so public uploads use the site's own domain.
- `?preview=type:id`: the page loads the owner's *saved draft* through `rpc/preview_payload` with the owner's own
  session from this browser. Anyone else gets an error banner and the normal public page.

## Why this shape

- **No build step, no framework**: the original site was plain HTML/JS; keeping it means no risk to its look.
- **Snapshots instead of live queries**: the public site can never show a half-edited draft, and RLS for anon is one
  simple rule (`visibility = 'published'`).
- **No secret key anywhere**: the Vercel function uses only the publishable key; owner actions run with the
  owner's own JWT. A leaked Vercel environment exposes nothing that is not already public.
- **Cost**: Supabase Free + Vercel Hobby = $0/month. Limits: 500 MB database, 1 GB storage, 5 GB egress,
  projects pause after 7 days without activity (the daily cron prevents this).

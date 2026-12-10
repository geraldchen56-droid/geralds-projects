# Migration report

Date: 10–11 December 2026 (Asia/Shanghai). Source: production commit `edb91de72f84c9dc2a18d26c958ab1085b157243`
(deployment `dpl_683wjmgQLAm4Cab9nA6QJE6aZPFQ`). Backup branch: `backup/pre-supabase-original` at the same commit.

## Method

1. `scripts/migrate-content/build_bundle.py` read every file with `git show edb91de:<path>` (so later edits could not leak in),
   computed SHA-256, size and image/video dimensions, extracted the home/profile text from `index.html` verbatim
   (`<em>` kept as `*word*`), and wrote `supabase/seed/content-bundle.json`. Zero missing files, zero warnings.
2. Edge Function `migrate-content` (runs inside Supabase with its built-in service role; authorised by a single-use token
   whose hash was stored in `migration_tokens`) inserted the records **only if missing** (idempotent; it was run twice),
   created the owner auth user and the `admin_users` row, and uploaded the 17 hidden PDFs to the private `private-drafts`
   bucket after checking each checksum. The token is expired.
3. Visible content was published with the same `publish` code path the workspace uses (legacy mode: refutation checklist
   skipped, because these notes were already public).

## Exact counts

| Item | Source | Database | Public snapshot |
|---|---|---|---|
| Project categories | 4 sections | 4 | 4 (read directly) |
| Projects | 11 | 11 | 11 published |
| Research papers | 4 | 4 | 4 published |
| Paper metrics ("numbers") | 12 | 12 | in paper snapshots |
| Paper links | 6 | 6 | in paper snapshots |
| Journals (from "venue") | 4 | 4 (names only) | not public |
| Explainers | 3 local + 1 external (Root T) | 4 | 4 published |
| Mathematical areas | 9 | 9 | 9 |
| Refutations | 30 | 30 | **13** published |
| Hidden refutations | 17 (`"hidden": true`) | 17, state `draft` | **0** |
| Redirects | 1 (`/probability-lab` → `/ib-aahl-lab`) | 1 | also in `vercel.json` |
| Site settings / profile | 1 / 1 | 1 / 1 | 1 site snapshot |
| Static media assets (repo files) | 46 (11 videos, 11 posters, 11 wide covers, 13 public PDFs) | 46 rows, bucket `static` | served from Git |
| Private PDFs | 17 | 17 rows + 17 objects in `private-drafts` | none |
| Total `media_assets` | | 63 | |

Note: the brief said 12 visible refutations; the source actually has 13 visible and 17 hidden (30 total).

## Verification

- Full public payload dump was compared with the source JSON: text, order and Unicode (⌈ ⌉, ≡, subscripts) unchanged.
- Visual test: the five main pages rendered by the original code (`edb91de`, old JSON) and by the new code (API data)
  are **pixel-identical** at 1440 px width (see TEST_REPORT).
- Live preview API returns 11 projects in 4 sections, 4 papers, 13 refutations, 4 explainers.

## What was not invented

- All refutations: scope `unclassified`, verification `not_recorded`, author contact `not_recorded`.
  The overview page therefore shows these as needing attention. Nothing was marked verified or contacted.
- Papers: academic status `working_paper` (matches the public text "Working paper"); no publication dates, no DOIs.
- Journals: names only, taken from "Prepared for …"; no submission records were created.
- Display dates of refutations are the dates from `research.json`.

## Not migrated (by design)

- Data inside linked apps (journal entries, study records, game accounts, users): not touched, needs separate authorisation.
- Supabase projects "edge-lab" (paused) and "Eco blog app": not touched.

## Changes in the repository

- `projects.json`, `research.json` → `supabase/seed/legacy/` (record only; not read by the site).
- 17 hidden PDFs removed from `papers/notes/` (now 13 remain, all for public notes):
  abdian-multicone-complement-das, conjecture115, das-trinajstic-ga-indices, fan-yu-wang-chromatic-least-eigenvalue,
  fullerene_diameter, gao_randic, hamzeh-reti-irm2-lollipop, indicated-total-domination, kraus-dehmer-schutte-ifs-tree,
  local_energy, petersen, pisot_L615, shallow_bijection, spectral_conj2, tcore-hook-bias, toda, zombie_damage (`_disproof.pdf`).
- `vercel.json`: the 11 hand-written project rewrites were replaced by one dynamic route.

## Open issue: earlier exposure of hidden PDFs

Before this work, all 17 hidden PDFs were **publicly downloadable** at `https://geralds-projects.vercel.app/papers/notes/<file>`
and are in the history of the **public** GitHub repository. After the production deploy they return 404 on the site, but
Git history, forks, and web archives may still hold copies. Options (your decision): rewrite Git history and force-push
(breaks existing clones), make the repository private (Vercel Hobby still deploys private repos), or accept the exposure.

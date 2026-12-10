# Test report

Date: 11 December 2026 (Asia/Shanghai). Every result below was executed. Items not executed are listed as such.

## 1. Database security (RLS) — executed, all passed

Method: SQL run as role `anon` or `authenticated` with forged JWT claims; each test inside a sub-transaction that is
rolled back (no data changed). 27 checks × 3 personas = 81 results.

| Check | Visitor (anon) | Signed-in stranger (claims `role=admin` in user/app metadata) | Owner |
|---|---|---|---|
| `is_owner()` | false | false | true |
| Non-published rows in `published_content` | 0 | 0 | 0 |
| Published snapshots visible | 33 | 33 | 33 |
| Read projects / refutations / submissions / media / owner_private / admin_users / audit / revisions / system_events / link_checks | permission denied | 0 rows | full |
| List private storage objects | 0 | 0 | 17 |
| List public storage objects | 0 | 0 | 0 (none uploaded yet) |
| `get_public_item` for a hidden refutation | null / denied | null | null (drafts have no snapshot) |
| `dashboard_stats`, `admin_search`, `preview_payload`, `link_targets` | permission denied | Not authorised | works |
| Insert project | denied | RLS violation | allowed |
| Update `published_content` directly | denied | denied | denied (only via functions) |
| Insert own row into `admin_users` | denied | denied | denied |
| Publish hidden refutation | denied | Not authorised | refused: checklist incomplete |
| Upload to private bucket | RLS violation | RLS violation | allowed |

MFA rule (simulated verified TOTP factor for the owner, rolled back): `is_owner()` = **false at aal1, true at aal2**.

## 2. Publishing rules — executed, all passed (rolled back)

| Scenario | Result |
|---|---|
| Edit a published project's draft | public name unchanged |
| Save revision → edit → `restore_revision` | previous value restored |
| Unpublish → visitor `get_public_item` | null |
| Publish **unlisted** → visitor list / exact slug | 0 rows in list; reachable by slug with `visibility=unlisted` |
| Publish hidden refutation without checklist | refused |
| With checklist, author contact not recorded, no override | refused |
| With documented override | published |
| Private working PDF in public payload | not present |

## 3. Supabase advisors — executed

- Security: `security_definer_function_executable` warnings for 19 functions — expected; each checks `is_owner()` (section 1).
  `is_owner`, `get_public_item` are public by design. `migration_tokens` RLS without policy — intended.
  Leaked-password protection — not applicable (no passwords).

## 4. Preview deployment — executed (Vercel preview of branch `claude/supabase-backend`)

| URL | Expected | Result |
|---|---|---|
| `/api/public/home` | 11 projects / 4 sections / 4 papers / 13 refutations / 4 explainers | pass |
| `/api/public/config` | publishable key only | pass |
| `/api/public/refutations/conjecture115` (hidden) | 404 | pass |
| `/papers/notes/conjecture115_disproof.pdf` (hidden PDF) | 404 | pass |
| `/edge-lab` | 200, project title, description, canonical, OG, JSON-LD | pass (after a fix to tag order) |
| `/probability-lab` | redirect to `/ib-aahl-lab` | pass |
| `/no-such-project-xyz` | 404 page, status 404, noindex | pass |
| `/sitemap.xml` | 4 pages + 11 projects + 3 explainers, no hidden content | pass |
| `/robots.txt` | disallow /admin, /api/ | pass |
| `/admin`, `/admin/projects`, `/admin/refutations` | workspace HTML, CSP, `no-store`, `X-Frame-Options: DENY` | pass (after a rewrite fix) |

## 5. Browser tests — executed (headless Chrome, local server)

- **Visual regression:** original code at `edb91de` with original JSON vs new code with API-shaped data:
  `/`, `/research`, `/refutations`, `/projects`, `/edge-lab` at 1440×900 full page → **0 differing pixels**, identical
  main text.
- **Workspace smoke test** (Supabase mocked): login screen renders (Google + email); all 17 routes render with a title;
  every editor tab of project (6), paper (5), refutation (7) opens; **0 console errors, 0 page errors**;
  desktop 1360 px and mobile 390 px screenshots checked; mobile menu/search layout fixed after the first run.

## 6. Not executed (needs you)

- Real sign-in (email link / Google) on production: needs the Supabase Auth URL settings (DEPLOYMENT.md) and your inbox.
- Real upload, replace, delete, backup export and link check against live Supabase: need your signed-in session.
- Real MFA enrolment with an authenticator app.
- Lighthouse/performance audit.

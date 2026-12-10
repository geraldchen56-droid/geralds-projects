# Workspace guide

This guide uses simple English (ASD-STE100 style): short sentences, one instruction in each step.

## 1. Sign in

1. Go to **https://geralds-projects.vercel.app/admin**.
2. Type your email address. Click **Email me a sign-in link**.
3. Open the email on the same device. Click the link.
4. The workspace opens.

Only your account can open the workspace. Other accounts are signed out at once.

**Recommended:** turn on two-step verification.
1. Click **Account → Security & two-step verification**.
2. Click **Turn on two-step verification**.
3. Scan the QR code with an authenticator app.
4. Type the 6-digit code. Click **Verify and turn on**.

After this, each sign-in also asks for a code.

## 2. How saving and publishing work

- The workspace saves your changes automatically, 2–3 seconds after you stop typing.
- **Saved changes are not public.** The public site changes only when you click **Publish**.
- **Save** and **Save version** also keep a copy in **History**.
- If you edit the same record in two windows, the workspace warns you. It does not overwrite in silence.
- If the browser closes before a save, the workspace offers to restore your changes next time.

| State | Meaning |
|---|---|
| Draft | Not public. Work in progress. |
| Private | Not public. Kept for you only. |
| Unlisted | Public at its own address only. Not in lists. Not in search engines. **Not private.** |
| Published | Public. |
| Archived | Removed from the site. Kept with its history. |

## 3. Projects

1. Click **Projects**.
2. To change the order, drag a row, or use the ↑ and ↓ buttons. The order changes on the site at once.
3. To edit, click the project name.
4. Use the tabs: **Identity**, **Content**, **Media**, **Links**, **SEO**, **Private notes**.
5. Click **Preview** to see the draft on the real page (only you can see it).
6. Click **Publish**.

To add a project: click **+ New → New project**. Type the name. Fill the tabs. Click **Publish**.

To move a project to a different section: open it, change **Category**, then Publish.

To change sections: click **Categories** on the Projects page.

**Note:** if you change the address (slug) of a published project, the old address redirects to the new one.

## 4. Research papers

1. Click **Research**. Click a paper.
2. **Paper** tab: title, abstract, status. Use `$…$` for maths. The preview shows the result.
3. **Academic status** is private. **Status text on the website** is what visitors see.
4. **Metrics & links**: the numbers and links on /research.
5. **Manuscripts & PDF**: private manuscript versions.
6. **Submissions**: journal submissions and reviewer comments.
7. **Experiments & data**: reproducibility records, datasets, documents, tasks.

**Public PDF — caution.** Many journals refuse papers that were public before or during review.
1. Read the journal's preprint policy first.
2. Click **Publish a PDF…**. Choose the file.
3. Type `PUBLISH PDF` to confirm.

## 5. Journal submissions

1. Click **Journal submissions**.
2. Click **+ New submission**. Choose the paper.
3. Fill the journal, manuscript ID, dates and status.
4. Record each email or letter in **Correspondence**.

Everything here is private. The workspace never contacts a journal.

## 6. Refutations

1. Click **Refutations**. Use the filters to find a note.
2. Open a note. Fill **Conjecture & source** and **Counterexample**.
3. Record checks in **Verification**. Record only checks that really happened.
4. Record contact with the author in **Author contact**. The workspace never sends email.
5. Choose the PDFs in **PDF**.
6. Tick each item in **Publish checklist**.
7. Click **Publish**.

The 17 hidden notes are drafts. They stay private until you publish each one.
If the author contact is not recorded, Publish asks for a written reason. The reason goes in the log.

To import several notes: click **Import…**, paste JSON, click **Preview**, then **Import as drafts**.

## 7. Media

1. Click **Media**.
2. Choose where the files go (public or private).
3. Drop files on the box, or click it.
4. Click a file to change its name, alt text and caption, to see where it is used, or to replace it.

- **Replace file** changes the file everywhere it is used.
- **Delete** works only when the file is not used. Delete cannot be undone.
- SVG, HTML and script files are refused.
- Private files open only for you, with a short-lived link.

## 8. Website settings

- **Site**: home page text, sections, announcement banner, layout, clock, SEO.
- **About me**: biography, footer, disclosures.
- **Redirects**: old address → new address.
- **Security**: two-step verification, sign out everywhere.

After changes on **Site** or **About me**, click **Publish settings & profile**.

## 9. Search

Press **Ctrl K** (or **⌘ K**). Type a title, slug, DOI, arXiv ID, journal or file name. Press **Enter**.

## 10. Backups

1. Click **Backups**.
2. Click **Export backup now**.
3. Keep the downloaded file on your computer.

Do this after big changes, and at least once each month. The free plan has no automatic backups.

## 11. If something goes wrong

| Problem | Do this |
|---|---|
| Wrong text is public | Open the record → **History** → **Restore** → **Publish**. Or **More → Unpublish**. |
| "Your session ended" | Sign in again. |
| "This record changed somewhere else" | Choose **Keep mine** or **Cancel** to load the other version. |
| The site shows an old version | Wait 1 minute. Then refresh. |
| The overview shows errors | Click **Activity history → System events**. |

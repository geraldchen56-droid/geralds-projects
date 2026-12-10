// Overview, projects, explainers, analytics, activity.
import { sb, h, clear, toast, fail, modal, confirmBox, promptBox, fmtDate, ago, bytes, statePill, slugify, debounce, emText, assetUrl } from './lib.js';
import { recordEditor, childList, dragWire, pickAsset, thumbFor } from './editor.js';
import { go } from './app.js';

const FREE = { db: 500 * 1024 * 1024, storage: 1024 * 1024 * 1024 };
const PUB_STATES = [['draft', 'Draft'], ['private', 'Private'], ['unlisted', 'Unlisted'], ['published', 'Published'], ['archived', 'Archived']];

export function pageHead(title, sub, ...actions) {
  return h('div', { class: 'head' }, h('div', {}, sub ? h('p', { class: 'lbl' }, sub) : null, h('h1', {}, title)), h('div', { class: 'row' }, actions));
}

// ------------------------------------------------------------------ overview
export async function overview(root) {
  root.append(pageHead('Overview', new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())));
  const t0 = performance.now();
  const { data: s, error } = await sb.rpc('dashboard_stats');
  const dbMs = Math.round(performance.now() - t0);
  if (error) { root.append(h('p', { class: 'warnbox' }, 'The database did not answer: ' + error.message)); return; }
  const stat = (n, label, href, alert) => h('a', { class: 'stat' + (alert ? ' alert' : ''), href }, h('b', {}, n ?? 0), h('span', { class: 'lbl' }, label));
  root.append(h('div', { class: 'stats' },
    stat(s.papers_public, 'Papers public', '/admin/research'), stat(s.papers_draft, 'Papers draft / private', '/admin/research'),
    stat(s.papers_under_review, 'Under review', '/admin/submissions'), stat(s.papers_revisions, 'Revisions requested', '/admin/submissions', s.papers_revisions > 0),
    stat(s.papers_accepted, 'Accepted', '/admin/research'), stat(s.papers_published, 'Published (academic)', '/admin/research'),
    stat(s.refutations_public, 'Refutations public', '/admin/refutations'), stat(s.refutations_total - s.refutations_public, 'Refutations not public', '/admin/refutations'),
    stat(s.verifications_pending, 'Verification not recorded', '/admin/refutations', s.verifications_pending > 0),
    stat(s.authors_awaiting, 'Awaiting author reply', '/admin/refutations'),
    stat(s.projects_public, 'Projects public', '/admin/projects'), stat(s.projects_in_progress, 'Projects in progress', '/admin/projects'),
    stat(s.unresolved_comments, 'Open reviewer comments', '/admin/research', s.unresolved_comments > 0),
    stat(s.broken_links, 'Broken links', '/admin/dashboard#links', s.broken_links > 0)));

  const grid = h('div', { class: 'grid2' });
  root.append(grid);
  const col1 = h('div'), col2 = h('div');
  grid.append(col1, col2);

  // deadlines + warnings
  col1.append(h('section', { class: 'panel' }, h('h3', {}, 'Needs attention'),
    (s.deadlines || []).length ? h('div', { class: 'list' }, s.deadlines.map((d) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 'title' }, d.paper), h('div', { class: 'lbl' }, d.journal || '')), h('span', { class: 'pill warn' }, 'due ' + d.due)))) : null,
    (s.warnings || []).length ? h('ul', { style: { margin: '10px 0 0', paddingLeft: '18px' } }, s.warnings.slice(0, 20).map((w) => h('li', { class: 'mute' }, w)),
      s.warnings.length > 20 ? h('li', { class: 'mute' }, `…and ${s.warnings.length - 20} more`) : null) : null,
    !(s.deadlines || []).length && !(s.warnings || []).length ? h('p', { class: 'mute' }, 'Nothing needs attention.') : null));

  col1.append(h('section', { class: 'panel' }, h('h3', {}, 'Recent edits'), h('div', { class: 'list' },
    (s.recent_edits || []).map((e) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 'title' }, `${e.action} ${e.content_type}`), h('div', { class: 'lbl' }, (e.changed_fields || []).join(', ') || '')), h('span', { class: 'mute' }, ago(e.at)))),
    !(s.recent_edits || []).length ? h('p', { class: 'mute' }, 'No edits yet.') : null)));

  col1.append(h('section', { class: 'panel' }, h('h3', {}, 'Recent publishing'), h('div', { class: 'list' },
    (s.recent_publications || []).map((e) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 'title' }, `${e.action} · ${e.content_type}${e.slug ? ' · ' + e.slug : ''}`), e.notes ? h('div', { class: 'lbl' }, e.notes) : null), h('span', { class: 'mute' }, ago(e.at)))))));

  // health
  const health = h('dl', { class: 'kv' });
  col2.append(h('section', { class: 'panel' }, h('h3', {}, 'System health'), health));
  const kv = (k, v) => health.append(h('dt', {}, k), h('dd', {}, v));
  kv('Database', `answering (${dbMs} ms)`);
  const t1 = performance.now();
  fetch('/api/public/settings', { cache: 'no-store' }).then((r) => kv('Public data API', `${r.ok ? 'answering' : 'ERROR ' + r.status} (${Math.round(performance.now() - t1)} ms)`))
    .catch(() => kv('Public data API', 'not reachable'));
  kv('Last link check', s.last_link_check ? ago(s.last_link_check) : 'never');
  kv('Plan', 'Supabase Free · Vercel Hobby. Free projects pause after 7 days without activity; a daily job keeps this one awake.');

  const storage = (s.storage || []);
  const total = storage.reduce((a, b) => a + Number(b.bytes || 0), 0);
  col2.append(h('section', { class: 'panel' }, h('h3', {}, 'Storage'),
    h('p', { class: 'mute' }, `${bytes(total)} of the 1 GB free storage used (${(total / FREE.storage * 100).toFixed(1)}%). Repository media is served by Vercel and is not counted here.`),
    h('progress', { max: FREE.storage, value: total }),
    h('table', { class: 't', style: { marginTop: '10px' } }, h('tbody', {}, storage.map((b) => h('tr', {}, h('td', {}, b.bucket), h('td', {}, b.objects + ' files'), h('td', {}, bytes(b.bytes))))))));

  const errs = (s.recent_errors || []);
  col2.append(h('section', { class: 'panel' }, h('h3', {}, 'Errors (last 14 days)'),
    errs.length ? h('div', { class: 'list' }, errs.map((e) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 'title' }, `${e.level} · ${e.source}`), h('div', { class: 'lbl', style: { whiteSpace: 'normal' } }, e.message)), h('span', { class: 'mute' }, ago(e.at)))))
      : h('p', { class: 'mute' }, 'No errors recorded.')));

  col2.append(await linkPanel());
}

async function linkPanel() {
  const out = h('div');
  const panel = h('section', { class: 'panel', id: 'links' }, h('div', { class: 'row between' }, h('h3', {}, 'Link check'),
    h('button', { class: 'btn sm', type: 'button', onclick: async (e) => {
      e.target.disabled = true; e.target.textContent = 'Checking…';
      try {
        const { data: { session } } = await sb.auth.getSession();
        const r = await fetch('/api/site?r=linkcheck', { method: 'POST', headers: { authorization: 'Bearer ' + session.access_token } });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Link check failed (' + r.status + ')');
        toast(`Checked ${j.checked} links, ${j.broken} broken`, j.broken ? 'err' : 'ok');
        load();
      } catch (err) { fail(err, 'linkcheck'); }
      e.target.disabled = false; e.target.textContent = 'Check all links now';
    } }, 'Check all links now')), h('p', { class: 'mute' }, 'Checks every public link in projects, papers, refutations and explainers. The site server does the check, so it uses no browser data.'), out);
  const load = async () => {
    const { data } = await sb.from('link_checks').select('*').order('checked_at', { ascending: false }).limit(200);
    const latest = new Map(); for (const r of data || []) if (!latest.has(r.url)) latest.set(r.url, r);
    const bad = [...latest.values()].filter((r) => !r.ok);
    clear(out).append(bad.length ? h('div', { class: 'list' }, bad.map((r) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 'title' }, r.url), h('div', { class: 'lbl' }, `${r.content_type} · ${r.status || r.error || 'error'}`)), h('a', { class: 'btn sm', href: r.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open'))))
      : h('p', { class: latest.size ? 'okbox' : 'mute' }, latest.size ? `All ${latest.size} links answered on the last check.` : 'No check has run yet.'));
  };
  await load();
  return panel;
}

// ------------------------------------------------------------------ projects
export async function createProject() {
  const name = await promptBox('New project', 'Project name');
  if (!name) return;
  let slug = slugify(name);
  const { data: c } = await sb.from('project_categories').select('id').order('position').limit(1).maybeSingle();
  const { data: n } = await sb.from('projects').select('id', { count: 'exact', head: true });
  for (let i = 2; i < 20; i++) {
    const { data: ex } = await sb.from('projects').select('id').eq('slug', slug).maybeSingle();
    if (!ex) break; slug = slugify(name) + '-' + i;
  }
  const { data, error } = await sb.from('projects').insert({ name, slug, category_id: c?.id || null, position: 999 }).select('id').single();
  if (error) return fail(error);
  toast('Draft created. It stays private until you publish it.', 'ok');
  go('/admin/projects/' + data.id);
}

export async function projects(root) {
  root.append(pageHead('Projects', 'Portfolio', h('button', { class: 'btn', type: 'button', onclick: () => categoriesModal(() => go('/admin/projects')) }, 'Categories'),
    h('button', { class: 'btn primary', type: 'button', onclick: createProject }, '+ New project')));
  root.append(h('p', { class: 'mute' }, 'Drag rows (or use the arrows) to change the order on the public site. The order changes at once; content changes need Publish.'));
  const [{ data: cats, error: e1 }, { data: rows, error: e2 }] = await Promise.all([
    sb.from('project_categories').select('*').is('archived_at', null).order('position'),
    sb.from('projects').select('id, name, slug, project_kind, year, publication_state, development_status, featured, category_id, position, cover_poster_asset_id, updated_at').order('position')]);
  if (e1 || e2) return fail(e1 || e2);
  const groups = [...cats, { id: null, name: 'No category', slug: '' }];
  for (const c of groups) {
    const items = rows.filter((p) => (p.category_id || null) === c.id);
    if (c.id === null && !items.length) continue;
    const list = h('div', { class: 'list' });
    const save = async (ids) => { const { error } = await sb.rpc('reorder', { p_type: 'project', p_ids: ids, p_group: c.id }); if (error) return fail(error); toast('Order saved', 'ok'); };
    items.forEach((p, i) => {
      const move = async (d) => { const ids = items.map((x) => x.id); const j = i + d; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; await save(ids); go('/admin/projects'); };
      const thumb = h('div', { class: 'thumb' });
      if (p.cover_poster_asset_id) sb.from('media_assets').select('*').eq('id', p.cover_poster_asset_id).maybeSingle().then(async ({ data }) => thumb.replaceWith(await thumbFor(data)));
      const it = h('div', { class: 'item', draggable: 'true', dataset: { id: p.id } }, h('span', { class: 'handle', 'aria-hidden': 'true' }, '⋮⋮'), thumb,
        h('div', { class: 'grow' }, h('a', { class: 'title', href: '/admin/projects/' + p.id, style: { display: 'block' } }, p.name),
          h('div', { class: 'lbl' }, `/${p.slug} · ${p.project_kind || 'no kind'} · ${p.year || 'no year'} · edited ${ago(p.updated_at)}`)),
        p.featured ? h('span', { class: 'pill' }, 'featured') : null, statePill(p.publication_state),
        h('button', { class: 'btn sm ghost', type: 'button', 'aria-label': 'Move up', onclick: () => move(-1) }, '↑'),
        h('button', { class: 'btn sm ghost', type: 'button', 'aria-label': 'Move down', onclick: () => move(1) }, '↓'));
      dragWire(it, list, save);
      list.append(it);
    });
    if (!items.length) list.append(h('p', { class: 'empty' }, 'No projects in this category.'));
    root.append(h('section', { class: 'panel' }, h('h3', {}, c.name, c.is_visible === false ? h('span', { class: 'pill', style: { marginLeft: '8px' } }, 'hidden') : null), list));
  }
}

function categoriesModal(done) {
  const list = h('div', { class: 'list' });
  const m = modal('Project categories', h('div', {}, h('p', { class: 'mute' }, 'Category names show on the public projects page at once. A category with projects cannot be deleted; hide or archive it.'), list,
    h('button', { class: 'btn', type: 'button', style: { marginTop: '12px' }, onclick: async () => {
      const name = await promptBox('New category', 'Name'); if (!name) return;
      const { count } = await sb.from('project_categories').select('id', { count: 'exact', head: true });
      const { error } = await sb.from('project_categories').insert({ name, slug: slugify(name), position: count || 0 }); if (error) return fail(error); load();
    } }, '+ Add category')), { wide: true });
  m.el.addEventListener('close', () => done?.());
  const load = async () => {
    const { data } = await sb.from('project_categories').select('*').is('archived_at', null).order('position');
    clear(list);
    for (const c of data) {
      const it = h('div', { class: 'item', draggable: 'true', dataset: { id: c.id } }, h('span', { class: 'handle' }, '⋮⋮'),
        h('input', { type: 'text', value: c.name, 'aria-label': 'Category name', onchange: async (e) => { const { error } = await sb.from('project_categories').update({ name: e.target.value }).eq('id', c.id); if (error) fail(error); else toast('Saved', 'ok'); } }),
        h('input', { type: 'text', value: c.description || '', placeholder: 'Description', 'aria-label': 'Description', onchange: async (e) => { const { error } = await sb.from('project_categories').update({ description: e.target.value }).eq('id', c.id); if (error) fail(error); } }),
        h('label', { class: 'check', style: { margin: 0 } }, h('input', { type: 'checkbox', checked: c.is_visible, onchange: async (e) => { const { error } = await sb.from('project_categories').update({ is_visible: e.target.checked }).eq('id', c.id); if (error) fail(error); } }), 'visible'),
        h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
          const { count } = await sb.from('projects').select('id', { count: 'exact', head: true }).eq('category_id', c.id);
          if (count) return toast(`${count} project(s) use this category. Move them first, or untick "visible".`, 'err');
          if (!(await confirmBox('Delete category?', c.name, { danger: true, ok: 'Delete' }))) return;
          const { error } = await sb.from('project_categories').delete().eq('id', c.id); if (error) return fail(error); load();
        } }, 'Delete'));
      dragWire(it, list, async (ids) => { const { error } = await sb.rpc('reorder', { p_type: 'category', p_ids: ids }); if (error) fail(error); });
      list.append(it);
    }
  };
  load();
}

const DEV = [['unspecified', 'Not stated'], ['planned', 'Planned'], ['in_progress', 'In progress'], ['completed', 'Completed'], ['maintained', 'Maintained'], ['discontinued', 'Discontinued']];
const PUBLIC_MEDIA = { visibility: 'public' };

export async function projectEditor(root, id) {
  const { data: cats } = await sb.from('project_categories').select('id, name').is('archived_at', null).order('position');
  const { data: tags } = await sb.from('project_tags').select('tag').eq('project_id', id);
  await recordEditor(root, {
    table: 'projects', type: 'project', id, kicker: 'Project', publish: true, title: (r) => r.name || 'Untitled project',
    tabs: [
      { id: 'identity', label: 'Identity', render: (c) => [
        ...c.fields([[{ k: 'name', label: 'Name' }, { k: 'display_title', label: 'Display title on the card', help: 'Empty = the name in lower case (current style)' }],
          [{ k: 'slug', label: 'Address', type: 'slug', help: `Page: /${c.row.slug}. If you change it after publishing, the old address redirects to the new one.` },
            { k: 'project_kind', label: 'Kind', help: 'Example: Web app, Game, Research tool' }, { k: 'year', label: 'Year', help: '2025 or 2024–2025' }],
          [{ k: 'category_id', label: 'Category', type: 'select', nullable: true, options: cats.map((x) => [x.id, x.name]) },
            { k: 'development_status', label: 'Development status', type: 'select', options: DEV },
            { k: 'status_label', label: 'Custom status text', help: 'Optional. Overrides the status shown on the card.' }],
          [{ k: 'featured', label: 'Featured', type: 'bool' }, { k: 'homepage_eligible', label: 'Show on the home page', type: 'bool' }]]),
        tagField(id, (tags || []).map((t) => t.tag)),
      ] },
      { id: 'content', label: 'Content', render: (c) => c.fields([
        { k: 'short_description', label: 'Short description', type: 'textarea' },
        { k: 'what_it_does', label: 'What it does', type: 'textarea', help: 'Shown on the project page. Use *word* for italics.' },
        { k: 'why_i_built_it', label: 'Why I built it', type: 'textarea' },
        { k: 'long_description', label: 'Long description (optional)', type: 'textarea' }]) },
      { id: 'media', label: 'Media', render: async (c) => [
        h('div', { class: 'row', style: { alignItems: 'start', gap: '24px', marginBottom: '16px' } }, await cardPreview(c.row),
          h('div', { class: 'grow', style: { flex: 1, minWidth: '260px' } }, ...c.fields([
            { type: 'note', label: 'Only public files can be used on public pages. Private files are refused at publish time.' },
            { k: 'cover_video_asset_id', label: 'Cover video (card)', type: 'asset', assetTypes: ['video'], ...PUBLIC_MEDIA },
            { k: 'cover_poster_asset_id', label: 'Poster image (shown before the video plays)', type: 'asset', assetTypes: ['image'], ...PUBLIC_MEDIA },
            { k: 'wide_screenshot_asset_id', label: 'Wide screenshot (project page)', type: 'asset', assetTypes: ['image'], ...PUBLIC_MEDIA },
            { k: 'social_image_asset_id', label: 'Social sharing image', type: 'asset', assetTypes: ['image'], ...PUBLIC_MEDIA },
            { k: 'video_credit', label: 'Video credit' }]))),
        await childList({ table: 'project_gallery', fk: 'project_id', fkValue: id, reorder: 'gallery', label: 'Gallery',
          title: (r) => r.caption || '(no caption)', sub: (r) => (r.is_visible ? 'visible' : 'hidden'),
          noAdd: true, addButton: galleryAdd(id, c),
          fields: [{ k: 'asset_id', label: 'Picture', type: 'asset', assetTypes: ['image', 'video'], ...PUBLIC_MEDIA }, { k: 'caption', label: 'Caption' }, { k: 'alt_text', label: 'Alt text (for screen readers)' }, { k: 'is_visible', label: 'Visible', type: 'bool' }] })
      ] },
      { id: 'links', label: 'Links', render: async (c) => [
        ...c.fields([[{ k: 'live_url', label: 'Live site URL', type: 'url' }, { k: 'github_url', label: 'Source code URL', type: 'url' }]]),
        await childList({ table: 'project_links', fk: 'project_id', fkValue: id, reorder: 'project_link', label: 'More links', title: (r) => r.label || r.url || 'New link', sub: (r) => r.url,
          defaults: { label: 'New link', url: 'https://example.com' },
          fields: [[{ k: 'label', label: 'Label' }, { k: 'url', label: 'URL', type: 'url' }],
            [{ k: 'link_type', label: 'Type', type: 'select', options: ['live', 'github', 'docs', 'video', 'paper', 'explainer', 'custom'].map((x) => [x, x]) }, { k: 'is_visible', label: 'Visible', type: 'bool' }]] }),
      ] },
      { id: 'seo', label: 'SEO', render: (c) => {
        const snip = h('div', { class: 'panel' });
        const paint = () => clear(snip).append(h('p', { class: 'lbl' }, 'Search result preview'),
          h('div', { style: { color: '#8ab4f8', fontSize: '18px' } }, c.row.seo_title || `${c.row.name} — Gerald Chen`),
          h('div', { class: 'mute' }, `${location.origin}/${c.row.slug}`),
          h('div', {}, (c.row.seo_description || c.row.short_description || c.row.what_it_does || '').slice(0, 160)));
        paint();
        const f = c.fields([{ k: 'seo_title', label: 'Page title (optional)', help: 'Empty = "Name — Gerald Chen"' }, { k: 'seo_description', label: 'Description (optional)', type: 'textarea', help: 'Empty = the short description. About 150 characters.' }]);
        root.addEventListener('input', debounce(paint, 200));
        return [...f, snip];
      } },
      { id: 'private', label: 'Private notes', render: (c) => c.fields([
        { type: 'note', label: 'These fields never go to the public site.' },
        { k: 'private_notes', label: 'Notes', type: 'textarea' }, { k: 'analytics_url', label: 'Analytics dashboard URL', type: 'url' },
        { k: 'metadata', label: 'Extra data (JSON)', type: 'json' }]) },
    ],
  });
}

function galleryAdd(id, c) {
  return h('button', { class: 'btn', type: 'button', onclick: async () => {
    const a = await pickAsset({ types: ['image', 'video'], visibility: 'public' });
    if (!a) return;
    const { count } = await sb.from('project_gallery').select('id', { count: 'exact', head: true }).eq('project_id', id);
    const { error } = await sb.from('project_gallery').insert({ project_id: id, asset_id: a.id, position: count || 0, alt_text: a.alt_text || '' });
    if (error) return fail(error);
    toast('Added to the gallery. Publish to show it.', 'ok'); c.reload();
  } }, '+ Add picture to gallery');
}

function tagField(id, tags) {
  const input = h('input', { type: 'text', value: tags.join(', '), onchange: async () => {
    const next = [...new Set(input.value.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 30);
    const { error: e1 } = await sb.from('project_tags').delete().eq('project_id', id);
    if (e1) return fail(e1);
    if (next.length) { const { error } = await sb.from('project_tags').insert(next.map((tag) => ({ project_id: id, tag }))); if (error) return fail(error); }
    toast('Tags saved', 'ok');
  } });
  return h('label', { class: 'f' }, h('span', {}, 'Tags'), input, h('span', { class: 'help' }, 'Comma separated. Used for search.'));
}

async function cardPreview(row) {
  const card = h('div', { class: 'pv-card' });
  const get = async (aid) => (aid ? (await sb.from('media_assets').select('*').eq('id', aid).maybeSingle()).data : null);
  const [poster, video] = await Promise.all([get(row.cover_poster_asset_id), get(row.cover_video_asset_id)]);
  try {
    if (video) card.append(h('video', { src: await assetUrl(video), poster: poster ? await assetUrl(poster) : null, muted: true, loop: true, autoplay: true, playsinline: true }));
    else if (poster) card.append(h('img', { src: await assetUrl(poster), alt: '' }));
  } catch { /* preview only */ }
  card.append(h('div', { class: 'n' }, emText(row.display_title || (row.name || '').toLowerCase())));
  return h('div', {}, h('p', { class: 'lbl' }, 'Card preview'), card);
}

// ------------------------------------------------------------------ explainers
export async function createExplainer() {
  const title = await promptBox('New explainer', 'Title'); if (!title) return;
  const { data, error } = await sb.from('explainers').insert({ title, slug: slugify(title), url: '/explainers/' + slugify(title) + '/', position: 999 }).select('id').single();
  if (error) return fail(error);
  go('/admin/explainers/' + data.id);
}
export async function explainers(root) {
  root.append(pageHead('Explainers', 'Interactive pages', h('button', { class: 'btn primary', type: 'button', onclick: createExplainer }, '+ New explainer')));
  const { data, error } = await sb.from('explainers').select('*').order('position');
  if (error) return fail(error);
  const list = h('div', { class: 'list' });
  for (const e of data) {
    const it = h('div', { class: 'item', draggable: 'true', dataset: { id: e.id } }, h('span', { class: 'handle' }, '⋮⋮'),
      h('div', { class: 'grow' }, h('a', { class: 'title', href: '/admin/explainers/' + e.id, style: { display: 'block' } }, e.title), h('div', { class: 'lbl' }, e.url + (e.is_external ? ' · external' : ''))),
      statePill(e.publication_state), h('a', { class: 'btn sm', href: e.url, target: '_blank', rel: 'noopener' }, 'Open'));
    dragWire(it, list, async (ids) => { const { error } = await sb.rpc('reorder', { p_type: 'explainer', p_ids: ids }); if (error) fail(error); else toast('Order saved', 'ok'); });
    list.append(it);
  }
  root.append(h('p', { class: 'mute' }, 'Explainer pages themselves are files in the repository (folder /explainers). Here you manage their listing, links and status.'), list);
}
export async function explainerEditor(root, id) {
  const [{ data: papers }, { data: projs }] = await Promise.all([sb.from('research_papers').select('id, title').order('position'), sb.from('projects').select('id, name').order('position')]);
  await recordEditor(root, { table: 'explainers', type: 'explainer', id, kicker: 'Explainer', publish: true, title: (r) => r.title,
    tabs: [{ id: 'main', label: 'Details', render: (c) => c.fields([
      [{ k: 'title', label: 'Title' }, { k: 'slug', label: 'Slug', type: 'slug' }],
      { k: 'description', label: 'Description', type: 'textarea' },
      [{ k: 'url', label: 'URL', help: 'A site path like /explainers/x/ or an https:// address' }, { k: 'is_external', label: 'External site', type: 'bool' }],
      [{ k: 'paper_id', label: 'Related paper', type: 'select', nullable: true, options: papers.map((p) => [p.id, p.title]) },
        { k: 'project_id', label: 'Related project', type: 'select', nullable: true, options: projs.map((p) => [p.id, p.name]) }],
      { k: 'static_directory', label: 'Folder in the repository', readonly: true },
      { k: 'preview_asset_id', label: 'Preview image', type: 'asset', assetTypes: ['image'], visibility: 'public' },
      { k: 'version_notes', label: 'Version notes (private)', type: 'textarea' }]) }] });
}

// ------------------------------------------------------------------ analytics (honest)
export async function analytics(root) {
  root.append(pageHead('Analytics', 'Traffic'));
  root.append(h('div', { class: 'warnbox' }, 'Visitor numbers are not collected by this workspace, so none are shown here. Nothing on this page is estimated.'));
  root.append(h('section', { class: 'panel' }, h('h3', {}, 'Where to see visitors'),
    h('p', {}, 'Vercel Web Analytics (free on the Hobby plan, privacy-friendly, no cookies) can count page views. To turn it on: Vercel → project geralds-projects → Analytics → Enable. After that, the numbers are in the Vercel dashboard.'),
    h('a', { class: 'btn', href: 'https://vercel.com/dashboard', target: '_blank', rel: 'noopener' }, 'Open Vercel dashboard ↗')));
  const [{ data: ev }, { data: pc }] = await Promise.all([
    sb.from('publication_events').select('at, action, content_type').gte('at', new Date(Date.now() - 365 * 864e5).toISOString()).limit(2000),
    sb.from('published_content').select('content_type, visibility')]);
  const byMonth = {};
  for (const e of ev || []) { const m = e.at.slice(0, 7); byMonth[m] = (byMonth[m] || 0) + 1; }
  const counts = {}; for (const p of pc || []) counts[`${p.content_type} (${p.visibility})`] = (counts[`${p.content_type} (${p.visibility})`] || 0) + 1;
  root.append(h('section', { class: 'panel' }, h('h3', {}, 'What this workspace does measure'),
    h('table', { class: 't' }, h('thead', {}, h('tr', {}, h('th', {}, 'Live content'), h('th', {}, 'Count'))), h('tbody', {}, Object.entries(counts).sort().map(([k, v]) => h('tr', {}, h('td', {}, k), h('td', {}, v))))),
    h('h3', { style: { marginTop: '18px' } }, 'Publishing actions per month'),
    h('table', { class: 't' }, h('tbody', {}, Object.entries(byMonth).sort().reverse().map(([k, v]) => h('tr', {}, h('td', {}, k), h('td', {}, v)))))));
  root.append(h('section', { class: 'panel' }, h('h3', {}, 'Not available'),
    h('ul', {}, ['Page views and visitors (use Vercel Web Analytics)', 'Referrers and countries (Vercel Web Analytics)', 'PDF downloads (not tracked; adding tracking would need a counter endpoint)', 'Time on page (not tracked)'].map((x) => h('li', { class: 'mute' }, x)))));
}

// ------------------------------------------------------------------ activity
export async function activity(root) {
  root.append(pageHead('Activity history', 'Audit'));
  const type = h('select', { 'aria-label': 'Filter by type' }, h('option', { value: '' }, 'All types'),
    ['projects', 'research_papers', 'refutations', 'explainers', 'media_assets', 'site_settings', 'public_profile', 'research_submissions', 'project_categories', 'redirects'].map((t) => h('option', { value: t }, t)));
  const tabs = h('div', { class: 'tabs' });
  const body = h('div');
  let mode = 'audit', page = 0;
  const load = async () => {
    clear(tabs).append(...[['audit', 'Edits'], ['pub', 'Publishing'], ['sys', 'System events']].map(([m, l]) => h('button', { type: 'button', 'aria-selected': String(mode === m), onclick: () => { mode = m; page = 0; load(); } }, l)));
    clear(body);
    let q;
    if (mode === 'audit') { q = sb.from('audit_logs').select('*').order('at', { ascending: false }); if (type.value) q = q.eq('content_type', type.value); }
    else if (mode === 'pub') q = sb.from('publication_events').select('*').order('at', { ascending: false });
    else q = sb.from('system_events').select('*').order('at', { ascending: false });
    const { data, error } = await q.range(page * 100, page * 100 + 99);
    if (error) return fail(error);
    const cols = mode === 'audit' ? [['at', 'When'], ['action', 'Action'], ['content_type', 'Type'], ['summary', 'Record'], ['changed_fields', 'Fields']]
      : mode === 'pub' ? [['at', 'When'], ['action', 'Action'], ['content_type', 'Type'], ['slug', 'Slug'], ['notes', 'Notes']]
        : [['at', 'When'], ['level', 'Level'], ['source', 'Source'], ['message', 'Message']];
    body.append(h('div', { style: { overflowX: 'auto' } }, h('table', { class: 't' }, h('thead', {}, h('tr', {}, cols.map(([, l]) => h('th', {}, l)))),
      h('tbody', {}, data.map((r) => h('tr', {}, cols.map(([k]) => h('td', {}, k === 'at' ? fmtDate(r[k]) : Array.isArray(r[k]) ? r[k].join(', ') : r[k] ?? '')))))),
      !data.length ? h('p', { class: 'empty' }, 'Nothing recorded.') : null),
    h('div', { class: 'row end', style: { marginTop: '12px' } },
      page ? h('button', { class: 'btn', type: 'button', onclick: () => { page--; load(); } }, '← Newer') : null,
      data.length === 100 ? h('button', { class: 'btn', type: 'button', onclick: () => { page++; load(); } }, 'Older →') : null));
  };
  type.onchange = () => { page = 0; load(); };
  root.append(h('div', { class: 'row', style: { marginBottom: '12px' } }, type, h('span', { class: 'mute' }, 'The log records which fields changed, never their values.')), tabs, body);
  load();
}

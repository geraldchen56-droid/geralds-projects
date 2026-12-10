// Media library, website settings (incl. security/MFA, redirects), backups.
import { sb, h, clear, toast, fail, modal, confirmBox, promptBox, fmtDate, ago, bytes, debounce, sha256Hex, download, assetUrl, CONFIG } from './lib.js';
import { BUCKETS, uploadFile, thumbFor, makePublicCopy, recordEditor } from './editor.js';
import { go } from './app.js';
import { pageHead } from './views.js';

// ------------------------------------------------------------------ media
export async function media(root, params) {
  root.append(pageHead('Media', 'Library'));
  const bucketSel = h('select', { 'aria-label': 'Upload to' }, Object.entries(BUCKETS).map(([k, b]) => h('option', { value: k }, b.label)));
  const fileIn = h('input', { type: 'file', multiple: true, hidden: true });
  const queue = h('div', { class: 'list' });
  const zone = h('div', { class: 'drop-zone', tabindex: '0', role: 'button', onclick: () => fileIn.click(), onkeydown: (e) => (e.key === 'Enter' || e.key === ' ') && fileIn.click() },
    h('p', {}, 'Drop files here, or click to choose. Files go to: '), bucketSel, h('p', { class: 'lbl', style: { marginTop: '10px' } },
      'Images, video and PDFs. SVG, HTML and scripts are refused. Public buckets are readable by anyone with the link.'));
  bucketSel.onclick = (e) => e.stopPropagation();
  const upload = async (files) => {
    for (const f of files) {
      const prog = h('progress', { max: 1, value: 0 });
      const row = h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 'title' }, f.name), prog));
      queue.append(row);
      try { await uploadFile(f, bucketSel.value, (p) => (prog.value = p)); row.replaceWith(h('div', { class: 'item' }, h('span', {}, '✓ ' + f.name))); }
      catch (e) { fail(e, 'upload'); row.append(h('span', { class: 'pill archived' }, 'failed')); }
    }
    load();
  };
  fileIn.onchange = () => upload([...fileIn.files]);
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); upload([...e.dataTransfer.files]); });

  const fType = h('select', { 'aria-label': 'Type' }, h('option', { value: '' }, 'All types'), ['image', 'video', 'pdf', 'document', 'data', 'code', 'other'].map((x) => h('option', { value: x }, x)));
  const fBucket = h('select', { 'aria-label': 'Location' }, h('option', { value: '' }, 'All locations'), h('option', { value: 'static' }, 'Repository (original site files)'),
    Object.entries(BUCKETS).map(([k, b]) => h('option', { value: k }, b.label)), h('option', { value: 'backups' }, 'Backups'));
  const fText = h('input', { type: 'search', placeholder: 'Search file names and captions', 'aria-label': 'Search media' });
  const fArch = h('label', { class: 'check', style: { margin: 0 } }, h('input', { type: 'checkbox' }), 'show archived');
  const grid = h('div', { class: 'media-grid' });
  const load = async () => {
    let q = sb.from('media_assets').select('*').order('created_at', { ascending: false }).limit(500);
    if (fType.value) q = q.eq('asset_type', fType.value);
    if (fBucket.value) q = q.eq('storage_bucket', fBucket.value);
    if (!fArch.firstChild.checked) q = q.is('archived_at', null);
    if (fText.value.trim()) { const t = fText.value.trim().replace(/[%,()]/g, ''); q = q.or(`display_name.ilike.%${t}%,original_filename.ilike.%${t}%,caption.ilike.%${t}%,object_path.ilike.%${t}%`); }
    const { data, error } = await q;
    if (error) return fail(error);
    clear(grid);
    if (!data.length) grid.append(h('p', { class: 'empty' }, 'No files match.'));
    for (const a of data) {
      const pic = h('div', { class: 'pic' });
      grid.append(h('button', { type: 'button', class: 'media-card', onclick: () => detail(a, load) }, pic,
        h('div', { class: 'cap' }, h('div', { class: 'title' }, a.display_name || a.original_filename || a.object_path),
          h('div', { class: 'lbl' }, `${a.storage_bucket === 'static' ? 'repository' : a.visibility} · ${bytes(a.size_bytes)}${a.status !== 'ready' ? ' · ' + a.status : ''}${a.archived_at ? ' · archived' : ''}`))));
      thumbFor(a).then((t) => pic.replaceWith(Object.assign(t, { className: 'pic' })));
    }
  };
  for (const x of [fType, fBucket, fArch]) x.onchange = load;
  fText.oninput = debounce(load, 250);
  root.append(zone, fileIn, queue, h('div', { class: 'row', style: { margin: '6px 0 14px' } }, fText, fType, fBucket, fArch), grid);
  await load();
  if (params?.get('upload')) zone.focus();
  if (params?.get('id')) { const { data } = await sb.from('media_assets').select('*').eq('id', params.get('id')).maybeSingle(); if (data) detail(data, load); }
}

async function detail(a, reload) {
  const body = h('div');
  const m = modal(a.display_name || a.original_filename || 'File', body, { wide: true });
  const isStatic = a.storage_bucket === 'static';
  let url = null;
  try { url = await assetUrl(a, 600); } catch { /* shown below */ }
  const pv = h('div', { style: { maxHeight: '50vh', overflow: 'hidden', borderRadius: '12px', background: 'var(--bg3)', display: 'grid', placeItems: 'center', marginBottom: '14px' } });
  if (url && a.asset_type === 'image') pv.append(h('img', { src: url, alt: a.alt_text || '', style: { maxWidth: '100%', maxHeight: '50vh' } }));
  else if (url && a.asset_type === 'video') pv.append(h('video', { src: url, controls: true, style: { maxWidth: '100%', maxHeight: '50vh' } }));
  else if (url && a.asset_type === 'pdf') pv.append(h('iframe', { src: url, title: 'PDF preview', style: { width: '100%', height: '50vh', border: 0 } }));
  else pv.append(h('p', { class: 'mute', style: { padding: '30px' } }, 'No preview'));
  const save = debounce(async (k, v) => { const { error } = await sb.from('media_assets').update({ [k]: v }).eq('id', a.id); if (error) fail(error); else { a[k] = v; toast('Saved', 'ok'); } }, 700);
  const field = (k, l, ta) => h('label', { class: 'f' }, h('span', {}, l), h(ta ? 'textarea' : 'input', { type: 'text', value: a[k] || '', oninput: (e) => save(k, e.target.value) }, ta ? a[k] || '' : null));
  const usage = h('div', { class: 'list' }, h('p', { class: 'mute' }, 'Checking where this file is used…'));
  const { data: uses, error: ue } = await sb.rpc('media_usage', { p_asset: a.id });
  clear(usage).append(...(ue ? [h('p', { class: 'warnbox' }, ue.message)] : uses.length ? uses.map((u) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 'title' }, u.label || u.content_type), h('div', { class: 'lbl' }, `${u.content_type} · ${u.field}`)))) : [h('p', { class: 'mute' }, 'Not used anywhere.')]));
  const publicUrl = a.visibility === 'public' ? (isStatic ? location.origin + a.object_path : location.origin + '/m/' + a.storage_bucket + '/' + a.object_path) : null;

  const replaceIn = h('input', { type: 'file', hidden: true, onchange: async () => {
    const f = replaceIn.files[0]; if (!f) return;
    const bucket = isStatic ? (a.asset_type === 'pdf' ? 'public-documents' : 'public-media') : a.storage_bucket;
    try {
      const n = await uploadFile(f, bucket);
      if (!(await confirmBox('Replace everywhere?', `"${f.name}" replaces this file in ${uses?.length || 0} place(s). Live pages that use it update at once. The old file is archived, not deleted.`, { ok: 'Replace' }))) return;
      const { data: cnt, error } = await sb.rpc('replace_asset', { p_old: a.id, p_new: n.id }); if (error) throw error;
      await sb.from('media_assets').update({ archived_at: new Date().toISOString() }).eq('id', a.id);
      toast(`Replaced in ${cnt} place(s)`, 'ok'); m.close(); reload();
    } catch (e) { fail(e, 'replace'); }
  } });

  body.append(pv, h('div', { class: 'grid2' },
    h('div', {}, field('display_name', 'Name'), field('alt_text', 'Alt text (describe the picture)'), field('caption', 'Caption', true), field('credit', 'Credit'), field('license', 'Licence'), field('source_url', 'Source URL')),
    h('div', {},
      h('dl', { class: 'kv' }, ...[['Location', isStatic ? 'Repository (deployed with the site)' : a.storage_bucket], ['Visibility', a.visibility], ['Type', a.mime_type || a.asset_type],
        ['Size', bytes(a.size_bytes)], ['Dimensions', a.width ? `${a.width} × ${a.height}` : '—'], ['Duration', a.duration_seconds ? a.duration_seconds + ' s' : '—'],
        ['SHA-256', a.sha256 ? a.sha256.slice(0, 16) + '…' : '—'], ['Uploaded', fmtDate(a.created_at)], ['File', a.original_filename || a.object_path]].flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      h('h3', { style: { margin: '16px 0 8px' } }, 'Used in'), usage,
      h('div', { class: 'row', style: { marginTop: '16px' } },
        publicUrl ? h('button', { class: 'btn sm', type: 'button', onclick: () => navigator.clipboard.writeText(publicUrl).then(() => toast('Link copied', 'ok')) }, 'Copy public link') : null,
        url ? h('a', { class: 'btn sm', href: url, target: '_blank', rel: 'noopener' }, 'Open') : null,
        h('button', { class: 'btn sm', type: 'button', onclick: () => replaceIn.click() }, 'Replace file…'), replaceIn,
        a.visibility === 'private' && ['pdf', 'image', 'video'].includes(a.asset_type) ? h('button', { class: 'btn sm', type: 'button', onclick: async () => {
          if (!(await confirmBox('Make a public copy?', 'A copy goes into a public bucket. Anyone with its link can open it. The private file stays private.', { ok: 'Make public copy', danger: true }))) return;
          try { await makePublicCopy(a, a.asset_type === 'pdf' ? 'public-documents' : 'public-media'); toast('Public copy created', 'ok'); m.close(); reload(); } catch (e) { fail(e); }
        } }, 'Make public copy') : null,
        a.archived_at ? h('button', { class: 'btn sm', type: 'button', onclick: async () => { await sb.from('media_assets').update({ archived_at: null }).eq('id', a.id); m.close(); reload(); } }, 'Unarchive')
          : h('button', { class: 'btn sm', type: 'button', onclick: async () => {
            if (uses?.length) return toast('This file is in use. Replace it or remove it from those records first.', 'err');
            await sb.from('media_assets').update({ archived_at: new Date().toISOString() }).eq('id', a.id); toast('Archived', 'ok'); m.close(); reload();
          } }, 'Archive'),
        !isStatic ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
          if (uses?.length) return toast(`Cannot delete: used in ${uses.length} place(s).`, 'err');
          if (!(await confirmBox('Delete permanently?', 'The file is removed from storage. This cannot be undone. If it was public, copies others downloaded remain.', { danger: true, ok: 'Delete', requireText: 'DELETE' }))) return;
          const { error: se } = await sb.storage.from(a.storage_bucket).remove([a.object_path]);
          if (se && !/not found/i.test(se.message)) return fail(se);
          const { error } = await sb.from('media_assets').delete().eq('id', a.id); if (error) return fail(error);
          toast('Deleted', 'ok'); m.close(); reload();
        } }, 'Delete') : h('span', { class: 'lbl' }, 'Repository files cannot be deleted here.')))));
}

// ------------------------------------------------------------------ settings
export async function settings(root) {
  root.append(pageHead('Website settings', 'Site', h('button', { class: 'btn primary', type: 'button', onclick: publishSite }, 'Publish settings & profile')));
  root.append(h('p', { class: 'mute' }, 'Changes save as you type, but the public site changes only when you press "Publish settings & profile".'));
  const tabs = h('div', { class: 'tabs' });
  const body = h('div');
  const SECTIONS = [['site', 'Site'], ['profile', 'About me'], ['redirects', 'Redirects'], ['security', 'Security'], ['private', 'Private details']];
  let cur = location.hash.slice(1) || 'site';
  const show = async (id) => {
    try { body._cleanup?.(); } catch { /* ignore */ }
    cur = id; history.replaceState({}, '', '#' + id);
    clear(tabs).append(...SECTIONS.map(([k, l]) => h('button', { type: 'button', 'aria-selected': String(k === id), onclick: () => show(k) }, l)));
    clear(body);
    if (id === 'site') await siteSettings(body);
    else if (id === 'profile') await profileSettings(body);
    else if (id === 'redirects') await redirects(body);
    else if (id === 'security') await security(body);
    else await privateSettings(body);
  };
  root.append(tabs, body);
  root._cleanup = () => body._cleanup?.();
  show(SECTIONS.some(([k]) => k === cur) ? cur : 'site');
}

async function publishSite() {
  if (!(await confirmBox('Publish settings and profile?', 'The current site settings and "About me" text become public within about a minute.', { ok: 'Publish' }))) return;
  const { error } = await sb.rpc('publish_site'); if (error) return fail(error); toast('Published', 'ok');
}

async function siteSettings(root) {
  await recordEditor(root, { table: 'site_settings', type: 'settings', id: true, kicker: 'Site settings', title: () => 'Site',
    tabs: [
      { id: 'home', label: 'Home page', render: (c) => c.fields([
        [{ k: 'site_title', label: 'Site title' }, { k: 'home_intro_label', label: 'Intro label' }],
        { k: 'home_headline', label: 'Headline', type: 'textarea', help: 'Use *word* for the italic accent' },
        { k: 'home_sections', label: 'Home sections (order and visibility)', type: 'json', array: true, help: 'List of {"id": "research|refutations|projects|about", "visible": true}' },
        [{ k: 'featured_papers_count', label: 'Papers on home', type: 'number' }, { k: 'featured_refutations_count', label: 'Refutations on home', type: 'number' }, { k: 'featured_projects_count', label: 'Projects on home', type: 'number' }],
        [{ k: 'announcement_text', label: 'Announcement banner text', help: 'Empty = no banner' }, { k: 'announcement_url', label: 'Announcement link', type: 'url' }]]) },
      { id: 'layout', label: 'Layout', render: (c) => c.fields([
        [{ k: 'home_layout', label: 'Layout' }, { k: 'cards_per_row', label: 'Cards per row', type: 'number' }, { k: 'theme_default', label: 'Default theme', type: 'select', options: [['dark', 'Dark'], ['light', 'Light'], ['system', 'System']] }],
        [{ k: 'show_kind', label: 'Show project kind', type: 'bool' }, { k: 'show_categories', label: 'Show categories', type: 'bool' }, { k: 'outline', label: 'Card outlines', type: 'bool' }],
        [{ k: 'clock_visible', label: 'Show clock', type: 'bool' }, { k: 'clock_label', label: 'Clock label' }, { k: 'clock_timezone', label: 'Clock time zone', help: 'IANA name, e.g. Asia/Shanghai' }],
        [{ k: 'contact_visible', label: 'Show contact', type: 'bool' }, { k: 'footer_visible', label: 'Show footer', type: 'bool' }, { k: 'maintenance_mode', label: 'Maintenance notice', type: 'bool' }],
        { k: 'nav_links', label: 'Navigation links', type: 'json', array: true }]) },
      { id: 'seo', label: 'SEO', render: (c) => c.fields([{ k: 'meta_description', label: 'Meta description', type: 'textarea' }, { k: 'social_description', label: 'Social sharing description', type: 'textarea' },
        { k: 'default_seo_image_asset_id', label: 'Default sharing image', type: 'asset', assetTypes: ['image'], visibility: 'public' }]) }] });
}

async function profileSettings(root) {
  await recordEditor(root, { table: 'public_profile', type: 'profile', id: true, kicker: 'About me', title: (r) => r.display_name,
    tabs: [
      { id: 'bio', label: 'Profile', render: (c) => c.fields([
        [{ k: 'display_name', label: 'Name' }, { k: 'subtitle', label: 'Subtitle' }],
        { k: 'short_intro', label: 'Short intro', type: 'textarea' }, { k: 'biography', label: 'Biography', type: 'textarea', help: 'Use *word* for italics' },
        [{ k: 'education', label: 'Education' }, { k: 'location_label', label: 'Location' }, { k: 'timezone', label: 'Time zone' }],
        [{ k: 'contact_email', label: 'Public contact email', help: 'Shown on the site. Leave empty to hide.' }, { k: 'github_url', label: 'GitHub', type: 'url' }],
        { k: 'profile_image_asset_id', label: 'Profile picture', type: 'asset', assetTypes: ['image'], visibility: 'public' },
        { k: 'social_links', label: 'Social links', type: 'json', array: true }, { k: 'statements', label: 'Statements', type: 'json', array: true }]) },
      { id: 'notes', label: 'Notes & footer', render: (c) => c.fields([{ k: 'ai_disclosure', label: 'AI disclosure', type: 'textarea' }, { k: 'privacy_note', label: 'Privacy note', type: 'textarea' },
        { k: 'footer_text', label: 'Footer (P.S.)', type: 'textarea' }, { k: 'copyright_text', label: 'Copyright line' }]) }] });
}

async function privateSettings(root) {
  root.append(h('p', { class: 'mute' }, 'Only you can read these. They never go to the public site.'));
  await recordEditor(root, { table: 'owner_private', type: null, id: true, kicker: 'Private', title: () => 'Private details',
    tabs: [{ id: 'p', label: 'Details', render: (c) => c.fields([{ k: 'private_email', label: 'Private email' }]) }] });
  root.querySelector('.ed-head .row')?.remove();
}

async function redirects(root) {
  root.append(h('p', { class: 'mute' }, 'Old address → new address. Renaming a published project adds one automatically. Changes apply within about a minute.'));
  const list = h('div', { class: 'list' });
  const load = async () => {
    const { data, error } = await sb.from('redirects').select('*').order('old_path');
    if (error) return fail(error);
    clear(list);
    for (const r of data) {
      const upd = debounce(async (k, v) => { const { error } = await sb.from('redirects').update({ [k]: v }).eq('id', r.id); if (error) fail(error); else toast('Saved', 'ok'); }, 700);
      list.append(h('div', { class: 'item', style: { flexWrap: 'wrap' } },
        h('input', { type: 'text', value: r.old_path, 'aria-label': 'From', style: { maxWidth: '220px' }, oninput: (e) => upd('old_path', e.target.value) }), '→',
        h('input', { type: 'text', value: r.destination_path, 'aria-label': 'To', style: { maxWidth: '260px' }, oninput: (e) => upd('destination_path', e.target.value) }),
        h('select', { 'aria-label': 'Type', onchange: (e) => upd('redirect_type', Number(e.target.value)) }, [308, 307, 301, 302].map((n) => h('option', { value: n, selected: r.redirect_type === n || null }, n === 308 ? '308 permanent' : n === 307 ? '307 temporary' : String(n)))),
        h('label', { class: 'check', style: { margin: 0 } }, h('input', { type: 'checkbox', checked: r.enabled, onchange: (e) => upd('enabled', e.target.checked) }), 'on'),
        h('button', { class: 'btn sm danger', type: 'button', onclick: async () => { if (!(await confirmBox('Remove redirect?', r.old_path, { danger: true, ok: 'Remove' }))) return; await sb.from('redirects').delete().eq('id', r.id); load(); } }, 'Remove')));
    }
    if (!data.length) list.append(h('p', { class: 'empty' }, 'No redirects.'));
  };
  root.append(list, h('button', { class: 'btn', type: 'button', style: { marginTop: '12px' }, onclick: async () => {
    const from = await promptBox('New redirect', 'Old path (starts with /)'); if (!from) return;
    const to = await promptBox('New redirect', 'New path or https:// URL'); if (!to) return;
    const { error } = await sb.from('redirects').insert({ old_path: from.trim().toLowerCase(), destination_path: to.trim() }); if (error) return fail(error); load();
  } }, '+ Add redirect'));
  load();
}

async function security(root) {
  const box = h('div');
  root.append(h('section', { class: 'panel', id: 'security' }, h('h3', {}, 'Two-step verification (authenticator app)'), box),
    h('section', { class: 'panel' }, h('h3', {}, 'Sessions'), h('p', { class: 'mute' }, 'Sign out on every browser and device where this account is signed in.'),
      h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (!(await confirmBox('Sign out everywhere?', 'You must sign in again on every device, including this one.', { danger: true, ok: 'Sign out everywhere' }))) return; await sb.auth.signOut({ scope: 'global' }); } }, 'Sign out everywhere')),
    h('section', { class: 'panel' }, h('h3', {}, 'Account'), await accountInfo()));
  const paint = async () => {
    const { data, error } = await sb.auth.mfa.listFactors();
    if (error) return clear(box).append(h('p', { class: 'warnbox' }, error.message));
    const verified = (data.totp || []).filter((f) => f.status === 'verified');
    clear(box);
    if (verified.length) {
      box.append(h('p', { class: 'okbox' }, 'On. Every sign-in asks for a code from your authenticator app.'),
        ...verified.map((f) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 'title' }, f.friendly_name || 'Authenticator'), h('div', { class: 'lbl' }, 'added ' + fmtDate(f.created_at))),
          h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
            if (!(await confirmBox('Turn off two-step verification?', 'Your account becomes protected by the sign-in link or Google only.', { danger: true, ok: 'Turn off' }))) return;
            const { error } = await sb.auth.mfa.unenroll({ factorId: f.id }); if (error) return fail(error); toast('Turned off', 'ok'); paint();
          } }, 'Remove'))));
      return;
    }
    box.append(h('p', { class: 'mute' }, 'Off. Recommended: turn it on. You need an authenticator app (for example Google Authenticator, 1Password or Authy).'),
      h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        for (const f of (data.all || []).filter((x) => x.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: f.id });
        const { data: en, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator ' + new Date().toISOString().slice(0, 10) });
        if (error) return fail(error);
        const code = h('input', { type: 'text', inputmode: 'numeric', maxlength: 6, autocomplete: 'one-time-code', 'aria-label': 'Code' });
        clear(box).append(h('ol', {}, h('li', {}, 'Scan this QR code with your authenticator app.'), h('li', {}, 'Type the 6-digit code it shows.')),
          h('img', { class: 'qr', src: en.totp.qr_code, alt: 'QR code for the authenticator app' }),
          h('p', { class: 'lbl' }, 'Cannot scan? Enter this key: '), h('code', { class: 'mono', style: { overflowWrap: 'anywhere' } }, en.totp.secret),
          h('label', { class: 'f', style: { marginTop: '12px', maxWidth: '200px' } }, h('span', {}, 'Code'), code),
          h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => {
            const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: en.id, code: code.value.trim() });
            if (error) return toast('That code did not work. Try the next code.', 'err');
            toast('Two-step verification is on', 'ok'); paint();
          } }, 'Verify and turn on'), h('button', { class: 'btn', type: 'button', onclick: async () => { await sb.auth.mfa.unenroll({ factorId: en.id }); paint(); } }, 'Cancel')));
        code.focus();
      } }, 'Turn on two-step verification'));
  };
  paint();
}
async function accountInfo() {
  const { data } = await sb.auth.getUser();
  const u = data?.user;
  return h('dl', { class: 'kv' }, h('dt', {}, 'Email'), h('dd', {}, u?.email || '—'), h('dt', {}, 'Sign-in methods'), h('dd', {}, (u?.identities || []).map((i) => i.provider).join(', ') || '—'),
    h('dt', {}, 'Last sign-in'), h('dd', {}, fmtDate(u?.last_sign_in_at)), h('dt', {}, 'Access'), h('dd', {}, 'Owner (granted by account ID, not by email)'));
}

// ------------------------------------------------------------------ backups
const TABLES = ['site_settings', 'public_profile', 'owner_private', 'project_categories', 'projects', 'project_links', 'project_gallery', 'project_tags', 'journals',
  'research_papers', 'research_metrics', 'research_links', 'research_manuscripts', 'research_submissions', 'submission_correspondence', 'research_documents',
  'reviewer_comments', 'research_tasks', 'research_experiments', 'research_datasets', 'mathematical_areas', 'refutations', 'refutation_verifications',
  'refutation_correspondence', 'explainers', 'media_assets', 'redirects', 'published_content', 'content_revisions'];

async function buildExport() {
  const tables = {};
  for (const t of TABLES) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(t).select('*').range(from, from + 999);
      if (error) throw new Error(`${t}: ${error.message}`);
      rows.push(...data);
      if (data.length < 1000) break;
    }
    tables[t] = rows;
  }
  const body = JSON.stringify(tables);
  const sum = await sha256Hex(new TextEncoder().encode(body));
  const counts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
  return { text: JSON.stringify({ format: 'geralds-portfolio-backup', format_version: 1, created_at: new Date().toISOString(), supabase_project: CONFIG.supabaseUrl, sha256_of_tables: sum, counts, tables }), counts, sum };
}

export async function verifyBackup(text) {
  const j = JSON.parse(text);
  if (j.format !== 'geralds-portfolio-backup') throw new Error('This is not a workspace backup file');
  const sum = await sha256Hex(new TextEncoder().encode(JSON.stringify(j.tables)));
  if (sum !== j.sha256_of_tables) throw new Error('Checksum does not match: the file is damaged or was edited');
  for (const [k, n] of Object.entries(j.counts)) if ((j.tables[k] || []).length !== n) throw new Error(`Count mismatch in ${k}`);
  return j;
}

export async function backups(root) {
  root.append(pageHead('Backups', 'Safety'));
  root.append(h('div', { class: 'warnbox' }, 'The Supabase Free plan has no automatic daily backups you can restore yourself. Export a backup here after big changes, and keep a copy on your own computer. Media files in storage are not inside the export (their list and checksums are).'));
  const list = h('div', { class: 'list' });
  const status = h('p', { class: 'mute' });
  root.append(h('section', { class: 'panel' }, h('h3', {}, 'Export'), h('p', { class: 'mute' }, 'Exports every content table (including private research records) to one JSON file, checks it, downloads it, and keeps a copy in the private backups bucket.'),
    h('button', { class: 'btn primary', type: 'button', onclick: async (e) => {
      e.target.disabled = true; status.textContent = 'Exporting…';
      try {
        const { text, counts, sum } = await buildExport();
        await verifyBackup(text);
        const name = `backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
        download(name, text);
        const path = `${crypto.randomUUID()}/${name}`;
        const { error: ue } = await sb.storage.from('backups').upload(path, new Blob([text], { type: 'application/json' }), { contentType: 'application/json', upsert: false });
        if (ue) throw ue;
        const { data: back, error: de } = await sb.storage.from('backups').download(path);
        if (de) throw de;
        const ok = (await sha256Hex(await back.arrayBuffer())) === (await sha256Hex(new TextEncoder().encode(text)));
        const { error } = await sb.from('backups').insert({ kind: 'content_export', record_counts: counts, size_bytes: text.length, storage_path: path, validated: ok, notes: 'sha256 ' + sum });
        if (error) throw error;
        status.textContent = ok ? `Done. ${Object.values(counts).reduce((a, b) => a + b, 0)} records, ${bytes(text.length)}. Stored copy verified.` : 'Exported, but the stored copy did not verify. Keep the downloaded file.';
        load();
      } catch (err) { fail(err, 'backup'); status.textContent = 'Export failed.'; }
      e.target.disabled = false;
    } }, 'Export backup now'), status));
  const testIn = h('input', { type: 'file', accept: '.json,application/json', onchange: async () => {
    const f = testIn.files[0]; if (!f) return;
    try {
      const j = await verifyBackup(await f.text());
      const { data: cur } = await sb.rpc('dashboard_stats');
      modal('Backup is valid', h('div', {}, h('p', { class: 'okbox' }, `Checksum OK. Made ${fmtDate(j.created_at)}.`),
        h('table', { class: 't' }, h('thead', {}, h('tr', {}, h('th', {}, 'Table'), h('th', {}, 'Records in file'))), h('tbody', {}, Object.entries(j.counts).map(([k, v]) => h('tr', {}, h('td', {}, k), h('td', {}, v))))),
        h('p', { class: 'mute', style: { marginTop: '12px' } }, 'To restore missing records, use "Restore missing records" below. To roll back everything, follow docs/BACKUP_AND_RESTORE.md.')), { wide: true });
      await sb.from('backups').insert({ kind: 'restore_test', record_counts: j.counts, size_bytes: f.size, validated: true, notes: 'Validated file ' + f.name + (cur ? '' : '') });
      load();
    } catch (e) { fail(e, 'backup test'); }
  } });
  const restoreIn = h('input', { type: 'file', accept: '.json,application/json', onchange: () => restoreMissing(restoreIn.files[0]) });
  root.append(h('section', { class: 'panel' }, h('h3', {}, 'Check a backup file'), h('p', { class: 'mute' }, 'Reads a backup file in this browser, checks its checksum and counts. Nothing is changed.'), testIn),
    h('section', { class: 'panel' }, h('h3', {}, 'Restore missing records'), h('p', { class: 'mute' }, 'Adds back records that are in the backup but no longer in the database (for example after an accidental delete). Existing records are never overwritten. Restored content stays unpublished until you publish it.'), restoreIn),
    h('section', { class: 'panel' }, h('h3', {}, 'History'), list));
  const load = async () => {
    const { data } = await sb.from('backups').select('*').order('created_at', { ascending: false }).limit(50);
    clear(list).append(...(data || []).map((b) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 'title' }, `${b.kind.replace('_', ' ')} · ${fmtDate(b.created_at)}`),
      h('div', { class: 'lbl' }, `${Object.values(b.record_counts || {}).reduce((a, c) => a + c, 0)} records · ${bytes(b.size_bytes)} · ${b.validated ? 'verified' : 'NOT verified'}`)),
    b.storage_path ? h('button', { class: 'btn sm', type: 'button', onclick: async () => {
      const { data: s, error } = await sb.storage.from('backups').createSignedUrl(b.storage_path, 60, { download: true }); if (error) return fail(error); location.href = s.signedUrl;
    } }, 'Download') : null)), !(data || []).length ? h('p', { class: 'mute' }, 'No backups yet.') : null);
  };
  load();
}

// Parent tables first so foreign keys resolve.
const RESTORE_ORDER = ['project_categories', 'mathematical_areas', 'journals', 'media_assets', 'projects', 'project_links', 'project_gallery', 'research_papers', 'research_metrics',
  'research_links', 'research_manuscripts', 'research_submissions', 'submission_correspondence', 'research_documents', 'reviewer_comments', 'research_tasks',
  'research_experiments', 'research_datasets', 'refutations', 'refutation_verifications', 'refutation_correspondence', 'explainers', 'redirects'];
async function restoreMissing(file) {
  if (!file) return;
  try {
    const j = await verifyBackup(await file.text());
    const plan = [];
    for (const t of RESTORE_ORDER) {
      const rows = j.tables[t] || []; if (!rows.length) continue;
      const ids = new Set();
      for (let i = 0; i < rows.length; i += 200) {
        const { data, error } = await sb.from(t).select('id').in('id', rows.slice(i, i + 200).map((r) => r.id)); if (error) throw error;
        data.forEach((r) => ids.add(r.id));
      }
      const missing = rows.filter((r) => !ids.has(r.id)).map((r) => ('publication_state' in r ? { ...r, publication_state: r.publication_state === 'archived' ? 'archived' : 'draft', published_at: null } : r));
      if (missing.length) plan.push([t, missing]);
    }
    if (!plan.length) return toast('Nothing is missing. The database has every record in this backup.', 'ok');
    if (!(await confirmBox('Restore missing records?', plan.map(([t, r]) => `${t}: ${r.length}`).join(' · ') + '. They come back as drafts.', { ok: 'Restore' }))) return;
    for (const [t, rows] of plan) {
      const { error } = await sb.from(t).insert(rows.map(({ version, ...r }) => r)); if (error) throw new Error(`${t}: ${error.message}`);
    }
    await sb.from('backups').insert({ kind: 'restore_test', record_counts: Object.fromEntries(plan.map(([t, r]) => [t, r.length])), validated: true, notes: 'Restored missing records from ' + file.name });
    toast('Restored. Review and publish what you need.', 'ok'); go('/admin/backups');
  } catch (e) { fail(e, 'restore'); }
}

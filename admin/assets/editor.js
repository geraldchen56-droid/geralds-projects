// Generic record editor: fields, autosave with optimistic concurrency,
// revisions, publish controls, child lists with drag reordering, media upload/picker.
import { sb, h, clear, toast, fail, modal, confirmBox, promptBox, fmtDate, ago, bytes, statePill, slugify, debounce,
  sha256Hex, isSafeUrl, mathPreview, assetUrl, logEvent, CONFIG } from './lib.js';

// ------------------------------------------------------------------ uploads
export const BUCKETS = {
  'public-media': { label: 'Public images & video', public: true, max: 50, accept: ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4', 'video/webm'] },
  'public-documents': { label: 'Public PDFs', public: true, max: 25, accept: ['application/pdf'] },
  'private-drafts': { label: 'Private drafts (staging)', public: false, max: 50, accept: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4', 'video/webm', 'text/plain', 'text/csv', 'application/json'] },
  'private-research': { label: 'Private research files', public: false, max: 50, accept: ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/x-tex', 'text/plain', 'text/csv', 'application/json', 'application/zip', 'application/gzip', 'application/x-tar', 'image/jpeg', 'image/png', 'image/webp'] },
  'private-correspondence': { label: 'Private correspondence', public: false, max: 25, accept: ['application/pdf', 'text/plain', 'message/rfc822', 'image/jpeg', 'image/png', 'image/webp'] },
  'private-certificates': { label: 'Private certificates', public: false, max: 25, accept: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] },
};
const EXT_MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', mp4: 'video/mp4', webm: 'video/webm',
  pdf: 'application/pdf', csv: 'text/csv', json: 'application/json', txt: 'text/plain', tex: 'application/x-tex', zip: 'application/zip',
  gz: 'application/gzip', tgz: 'application/gzip', tar: 'application/x-tar', eml: 'message/rfc822',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
const BLOCKED = /\.(svg|html?|xhtml|js|mjs|php|exe|sh|bat)$/i;

export function assetTypeOf(mime) {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime === 'application/pdf') return 'pdf';
  if (/csv|json/.test(mime)) return 'data';
  if (/zip|gzip|tar|tex/.test(mime)) return 'code';
  return 'document';
}
function probe(file, mime) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const done = (v) => { URL.revokeObjectURL(url); resolve(v); };
    if (mime.startsWith('image/')) {
      const i = new Image(); i.onload = () => done({ width: i.naturalWidth, height: i.naturalHeight }); i.onerror = () => done({}); i.src = url;
    } else if (mime.startsWith('video/')) {
      const v = document.createElement('video'); v.preload = 'metadata';
      v.onloadedmetadata = () => done({ width: v.videoWidth, height: v.videoHeight, duration_seconds: Math.round(v.duration * 1000) / 1000 });
      v.onerror = () => done({}); v.src = url;
    } else done({});
  });
}

// Validates, de-duplicates, uploads with progress, and records the asset. Returns the media_assets row.
export async function uploadFile(file, bucket, onProgress = () => {}) {
  const B = BUCKETS[bucket];
  if (!B) throw new Error('Unknown bucket');
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (BLOCKED.test(file.name)) throw new Error(`${file.name}: this file type is not allowed (active content)`);
  const mime = EXT_MIME[ext];
  if (!mime || !B.accept.includes(mime)) throw new Error(`${file.name}: .${ext} files cannot go in "${B.label}"`);
  if (file.type && file.type !== mime && !(mime === 'application/x-tex' || mime === 'message/rfc822' || mime === 'application/gzip')) {
    throw new Error(`${file.name}: the file content type (${file.type}) does not match its extension`);
  }
  if (file.size > B.max * 1024 * 1024) throw new Error(`${file.name}: ${bytes(file.size)} is over the ${B.max} MB limit`);
  const buf = await file.arrayBuffer();
  const sum = await sha256Hex(buf);
  const { data: dup } = await sb.from('media_assets').select('*').eq('storage_bucket', bucket).eq('sha256', sum).is('archived_at', null).maybeSingle();
  if (dup) { toast(`${file.name} is already in the library; using the existing copy`); return dup; }
  const meta = await probe(file, mime);
  const safeName = file.name.normalize('NFKD').replace(/[^\w.\-]+/g, '-').replace(/-+/g, '-').slice(-100);
  const path = `${crypto.randomUUID()}/${safeName}`;
  const { data: row, error } = await sb.from('media_assets').insert({
    storage_bucket: bucket, object_path: path, original_filename: file.name, display_name: file.name.replace(/\.[^.]+$/, ''),
    asset_type: assetTypeOf(mime), mime_type: mime, size_bytes: file.size, sha256: sum, visibility: B.public ? 'public' : 'private',
    status: 'staged', ...meta,
  }).select('*').single();
  if (error) throw error;
  const { data: sess } = await sb.auth.getSession();
  try {
    await new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('POST', `${CONFIG.supabaseUrl}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`);
      x.setRequestHeader('authorization', 'Bearer ' + sess.session.access_token);
      x.setRequestHeader('apikey', CONFIG.publishableKey);
      x.setRequestHeader('content-type', mime);
      x.setRequestHeader('x-upsert', 'false');
      x.setRequestHeader('cache-control', '31536000');
      x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      x.onload = () => (x.status < 300 ? resolve() : reject(new Error(`Upload failed (${x.status}): ${x.responseText.slice(0, 200)}`)));
      x.onerror = () => reject(new Error('Network error during upload'));
      x.send(file);
    });
  } catch (e) {
    await sb.from('media_assets').update({ status: 'failed' }).eq('id', row.id);
    logEvent('error', 'upload', `${file.name}: ${e.message}`);
    throw e;
  }
  const { data: ready, error: e2 } = await sb.from('media_assets').update({ status: 'ready' }).eq('id', row.id).select('*').single();
  if (e2) throw e2;
  return ready;
}

// Copies a private file into a public bucket as a new immutable asset (the private copy stays).
export async function makePublicCopy(asset, bucket) {
  const path = `${crypto.randomUUID()}/${asset.object_path.split('/').pop()}`;
  const { error } = await sb.storage.from(asset.storage_bucket).copy(asset.object_path, path, { destinationBucket: bucket });
  if (error) throw error;
  const { id, created_at, updated_at, version, storage_bucket, object_path, visibility, status, archived_at, ...rest } = asset;
  const { data, error: e2 } = await sb.from('media_assets').insert({ ...rest, storage_bucket: bucket, object_path: path, visibility: 'public', status: 'ready',
    display_name: (asset.display_name || asset.original_filename) + ' (public copy)' }).select('*').single();
  if (e2) throw e2;
  return data;
}

export async function thumbFor(a) {
  const box = h('div', { class: 'thumb' });
  if (!a) { box.textContent = '—'; return box; }
  try {
    if (a.asset_type === 'image') box.append(h('img', { src: await assetUrl(a), alt: '' }));
    else if (a.asset_type === 'video') box.append(h('video', { src: await assetUrl(a), muted: true, preload: 'metadata' }));
    else box.textContent = (a.mime_type || a.asset_type).split('/').pop().slice(0, 4).toUpperCase();
  } catch { box.textContent = '!'; }
  return box;
}

// Media picker. filter: { types: ['image'], visibility: 'public' }
export function pickAsset(filter = {}) {
  return new Promise(async (resolve) => {
    let q = sb.from('media_assets').select('*').is('archived_at', null).eq('status', 'ready').order('created_at', { ascending: false }).limit(300);
    if (filter.types) q = q.in('asset_type', filter.types);
    if (filter.visibility) q = q.eq('visibility', filter.visibility);
    const { data, error } = await q;
    if (error) { fail(error); return resolve(null); }
    const grid = h('div', { class: 'media-grid' });
    let picked = false;
    const bucketSel = h('select', { 'aria-label': 'Upload to' }, Object.entries(BUCKETS)
      .filter(([, b]) => !filter.visibility || (filter.visibility === 'public') === b.public)
      .map(([k, b]) => h('option', { value: k }, b.label)));
    const fileIn = h('input', { type: 'file', 'aria-label': 'Upload a new file' });
    const prog = h('progress', { max: 1, value: 0, hidden: true });
    const m = modal('Choose a file', h('div', {},
      h('div', { class: 'row', style: { marginBottom: '14px' } }, bucketSel, fileIn, prog), grid), { wide: true });
    fileIn.onchange = async () => {
      if (!fileIn.files[0]) return;
      prog.hidden = false;
      try { const a = await uploadFile(fileIn.files[0], bucketSel.value, (p) => (prog.value = p)); picked = true; m.close(); resolve(a); }
      catch (e) { fail(e, 'upload'); prog.hidden = true; }
    };
    m.el.addEventListener('close', () => { if (!picked) resolve(null); });
    if (!data.length) grid.append(h('p', { class: 'empty' }, 'No matching files yet. Upload one above.'));
    for (const a of data) {
      const pic = h('div', { class: 'pic' });
      const card = h('button', { type: 'button', class: 'media-card', onclick: () => { picked = true; m.close(); resolve(a); } }, pic,
        h('div', { class: 'cap' }, h('div', { class: 'title' }, a.display_name || a.original_filename), h('div', { class: 'lbl' }, `${a.visibility} · ${bytes(a.size_bytes)}`)));
      grid.append(card);
      thumbFor(a).then((t) => { pic.replaceWith(Object.assign(t, { className: 'pic' })); });
    }
  });
}

// ------------------------------------------------------------------ fields
function fieldInput(def, value, onChange) {
  const id = 'f_' + def.k + '_' + Math.random().toString(36).slice(2, 7);
  let input, extra = null;
  const t = def.type || 'text';
  if (t === 'bool') {
    input = h('input', { type: 'checkbox', id, checked: !!value, onchange: () => onChange(input.checked) });
    return h('label', { class: 'check', for: id }, input, h('span', {}, def.label), def.help ? h('span', { class: 'mute' }, ' · ' + def.help) : null);
  }
  if (t === 'select') {
    input = h('select', { id, onchange: () => onChange(input.value === '' && def.nullable ? null : input.value) },
      def.nullable ? h('option', { value: '' }, '—') : null,
      def.options.map(([v, l]) => h('option', { value: v, selected: String(value ?? '') === String(v) ? true : null }, l)));
  } else if (t === 'textarea' || t === 'math' || t === 'longmath') {
    input = h('textarea', { id, class: t === 'longmath' ? 'tall' : '', oninput: () => { onChange(input.value); if (extra) { const p = mathPreview(input.value); extra.replaceWith(p); extra = p; } } }, value ?? '');
    if (t !== 'textarea') extra = mathPreview(value);
  } else if (t === 'json') {
    input = h('textarea', { id, class: 'tall', onchange: () => {
      try { onChange(JSON.parse(input.value || (def.array ? '[]' : '{}'))); input.setCustomValidity(''); }
      catch { input.setCustomValidity('Not valid JSON'); input.reportValidity(); }
    } }, JSON.stringify(value ?? (def.array ? [] : {}), null, 2));
  } else if (t === 'number') {
    input = h('input', { id, type: 'number', step: def.step || 'any', value: value ?? '', oninput: () => onChange(input.value === '' ? null : Number(input.value)) });
  } else if (t === 'date') {
    input = h('input', { id, type: 'date', value: value ?? '', onchange: () => onChange(input.value || null) });
  } else {
    input = h('input', { id, type: t === 'url' ? 'url' : 'text', value: value ?? '', spellcheck: t === 'slug' ? 'false' : null,
      oninput: () => {
        let v = input.value;
        if (t === 'slug') { v = slugify(v); }
        if (t === 'url' && v && !isSafeUrl(v)) input.setCustomValidity('Use https://… or a site path starting with /');
        else input.setCustomValidity('');
        onChange(v);
      } });
  }
  if (def.readonly) input.setAttribute('disabled', '');
  return h('label', { class: 'f', for: id }, h('span', {}, def.label), input, extra, def.help ? h('span', { class: 'help' }, def.help) : null);
}

export function assetField(def, value, onChange) {
  const box = h('div', { class: 'item' });
  const render = async (id) => {
    clear(box);
    let a = null;
    if (id) ({ data: a } = await sb.from('media_assets').select('*').eq('id', id).maybeSingle());
    box.append(await thumbFor(a),
      h('div', { class: 'grow' }, h('div', { class: 'title' }, a ? (a.display_name || a.original_filename) : 'None'),
        a ? h('div', { class: 'lbl' }, `${a.visibility} · ${bytes(a.size_bytes)}${a.width ? ` · ${a.width}×${a.height}` : ''}`) : null),
      h('button', { class: 'btn sm', type: 'button', onclick: async () => {
        const x = await pickAsset({ types: def.assetTypes, visibility: def.visibility });
        if (x) { onChange(x.id); render(x.id); }
      } }, a ? 'Change' : 'Choose'),
      a ? h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { onChange(null); render(null); } }, 'Remove') : null);
  };
  render(value);
  return h('div', { class: 'f' }, h('span', { class: 'lbl' }, def.label), box, def.help ? h('span', { class: 'help' }, def.help) : null);
}

export function renderFields(defs, row, set) {
  return defs.map((d) => {
    if (Array.isArray(d)) return h('div', { class: d.length === 3 ? 'grid3' : 'grid2' }, d.map((x) => renderOne(x, row, set)));
    return renderOne(d, row, set);
  });
}
function renderOne(d, row, set) {
  if (d.type === 'heading') return h('h3', { style: { margin: '10px 0 12px' } }, d.label);
  if (d.type === 'note') return h('p', { class: d.warn ? 'warnbox' : 'mute' }, d.label);
  if (d.type === 'asset') return assetField(d, row[d.k], (v) => set(d.k, v));
  return fieldInput(d, row[d.k], (v) => set(d.k, v));
}

// ------------------------------------------------------------------ record editor
// opts: { table, type, id, title(row), tabs: [{ id, label, render(ctx) }], publish: true, afterSave }
export async function recordEditor(root, opts) {
  const { data: row0, error } = await sb.from(opts.table).select('*').eq('id', opts.id).maybeSingle();
  if (error) return fail(error);
  if (!row0) { root.append(h('p', { class: 'empty' }, 'This record does not exist (it may have been deleted).')); return; }
  let row = row0, dirty = {}, saving = false, lastSaved = row.updated_at;
  const status = h('span', { class: 'lbl' }, 'Saved ' + ago(lastSaved));
  const statePh = h('span');
  const titleEl = h('h1', {}, opts.title(row));
  const tabsEl = h('div', { class: 'tabs', role: 'tablist' });
  const body = h('div');
  let current = opts.tabs[0].id;

  const set = (k, v) => { row[k] = v; dirty[k] = v; status.textContent = 'Unsaved changes'; autosave(); };
  const unload = (e) => { if (Object.keys(dirty).length) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', unload);
  const recover = `draft:${opts.table}:${opts.id}`;

  async function save({ revision = false, summary = '' } = {}) {
    if (saving) return false;
    const changes = { ...dirty };
    if (!Object.keys(changes).length && !revision) return true;
    saving = true;
    try {
      if (Object.keys(changes).length) {
        localStorage.setItem(recover, JSON.stringify({ at: Date.now(), version: row.version, changes }));
        const { data, error } = await sb.from(opts.table).update(changes).eq('id', opts.id).eq('version', row.version).select('*').maybeSingle();
        if (error) throw error;
        if (!data) { saving = false; return conflict(changes); }
        row = data; dirty = {}; lastSaved = data.updated_at;
        localStorage.removeItem(recover);
      }
      if (revision && opts.type) {
        const { error: re } = await sb.rpc('save_revision', { p_type: opts.type, p_id: /^[0-9a-f-]{36}$/.test(String(opts.id)) ? opts.id : null, p_summary: summary });
        if (re) throw re;
      }
      status.textContent = 'Saved ' + ago(lastSaved);
      titleEl.textContent = opts.title(row);
      paintState();
      opts.afterSave?.(row);
      return true;
    } catch (e) {
      status.textContent = 'Not saved';
      fail(e, opts.table);
      return false;
    } finally { saving = false; }
  }
  const autosave = debounce(() => save(), 2500);
  async function conflict(mine) {
    const { data: theirs } = await sb.from(opts.table).select('*').eq('id', opts.id).single();
    const ok = await confirmBox('This record changed somewhere else',
      `It was edited at ${fmtDate(theirs.updated_at)} in another window or device. Keep your version (overwrite theirs), or cancel to load theirs?`,
      { ok: 'Keep mine' });
    if (ok) {
      const { data, error } = await sb.from(opts.table).update(mine).eq('id', opts.id).select('*').single();
      if (error) { fail(error); return false; }
      row = data; dirty = {};
    } else { row = theirs; dirty = {}; }
    localStorage.removeItem(recover);
    lastSaved = row.updated_at; status.textContent = 'Saved ' + ago(lastSaved);
    showTab(current); paintState();
    return true;
  }

  // draft recovery after a crash / closed tab
  try {
    const rec = JSON.parse(localStorage.getItem(recover) || 'null');
    if (rec && rec.version === row.version) {
      if (await confirmBox('Recover unsaved changes?', `Changes from ${ago(rec.at)} were not saved. Restore them into the form?`, { ok: 'Restore' })) {
        Object.assign(row, rec.changes); Object.assign(dirty, rec.changes); status.textContent = 'Unsaved changes';
      } else localStorage.removeItem(recover);
    }
  } catch { /* ignore */ }

  function paintState() {
    clear(statePh);
    if (row.publication_state) statePh.append(statePill(row.publication_state));
    if (row.published_at) statePh.append(' ', h('span', { class: 'lbl' }, 'first published ' + fmtDate(row.published_at, false)));
  }
  const ctx = { get row() { return row; }, set, save, id: opts.id, reload: async () => {
    const { data } = await sb.from(opts.table).select('*').eq('id', opts.id).single(); row = data; dirty = {}; paintState(); showTab(current);
  }, fields: (defs) => renderFields(defs, row, set) };

  function showTab(id) {
    current = id;
    clear(tabsEl);
    for (const t of opts.tabs) {
      tabsEl.append(h('button', { type: 'button', role: 'tab', 'aria-selected': t.id === id ? 'true' : 'false', onclick: () => showTab(t.id) }, t.label));
    }
    clear(body);
    const t = opts.tabs.find((x) => x.id === id);
    Promise.resolve(t.render(ctx)).then((nodes) => body.append(...[].concat(nodes || [])));
  }

  const actions = h('div', { class: 'row' });
  if (opts.publish) actions.append(...publishControls(opts, ctx, save, paintState));
  if (opts.extraActions) actions.append(...opts.extraActions(ctx, save));
  actions.append(h('button', { class: 'btn', type: 'button', onclick: () => historyModal(opts.type, opts.id, ctx.reload) }, 'History'));

  root.append(
    h('div', { class: 'ed-head' }, h('div', {}, h('p', { class: 'lbl' }, opts.kicker || opts.type), titleEl, h('div', { class: 'meta' }, statePh)), actions),
    tabsEl, body,
    h('div', { class: 'savebar' }, status, h('div', { class: 'row' },
      h('button', { class: 'btn', type: 'button', onclick: async () => {
        const s = await promptBox('Save a version', 'What changed? (optional)', { value: '' });
        if (s !== null && await save({ revision: true, summary: s })) toast('Version saved', 'ok');
      } }, 'Save version'),
      h('button', { class: 'btn primary', type: 'button', onclick: async () => { if (await save({ revision: true })) toast('Saved', 'ok'); } }, 'Save'))));
  paintState();
  showTab(current);
  const keys = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save({ revision: true }).then((ok) => ok && toast('Saved', 'ok')); } };
  document.addEventListener('keydown', keys);
  root._cleanup = () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('keydown', keys); if (Object.keys(dirty).length) save(); };
  return ctx;
}

function publishControls(opts, ctx, save, paint) {
  const type = opts.type;
  const doPublish = async (visibility) => {
    if (!(await save())) return;
    let override = null;
    if (type === 'refutation') {
      const r = ctx.row;
      if (['not_recorded', 'not_contacted', 'contact_prepared'].includes(r.author_contact_status)) {
        override = await promptBox('Author not recorded as notified',
          'Your policy is to notify the author before publishing. To publish anyway, write the reason for this exception (it is kept in the audit log).',
          { multiline: true });
        if (!override) return;
      }
    }
    if (!(await confirmBox(visibility === 'unlisted' ? 'Publish as unlisted?' : 'Publish?',
      visibility === 'unlisted' ? 'Anyone with the link can open it, but it will not be listed, featured or in the sitemap. Unlisted is not private.'
        : 'The current saved version becomes the public version. Live pages update within about a minute.', { ok: 'Publish' }))) return;
    const { error } = await sb.rpc('publish', { p_type: type, p_id: ctx.id, p_visibility: visibility, p_override_note: override });
    if (error) return fail(error, 'publish');
    toast('Published', 'ok'); ctx.reload();
  };
  const btns = [
    h('button', { class: 'btn', type: 'button', onclick: async () => { await save(); preview(type, ctx.id, ctx.row); } }, 'Preview'),
    h('button', { class: 'btn primary', type: 'button', onclick: () => doPublish('published') }, 'Publish'),
  ];
  if (type === 'project') btns.push(h('button', { class: 'btn', type: 'button', onclick: () => doPublish('unlisted') }, 'Publish unlisted'));
  btns.push(h('div', { class: 'menu' }, (() => {
    const pop = h('div', { class: 'pop', hidden: true });
    const b = h('button', { class: 'btn', type: 'button', 'aria-haspopup': 'true', onclick: () => (pop.hidden = !pop.hidden) }, 'More ▾');
    const act = (label, fn) => h('button', { type: 'button', onclick: async () => { pop.hidden = true; await fn(); } }, label);
    pop.append(
      act('Unpublish (back to draft)', async () => {
        if (!(await confirmBox('Unpublish?', 'The public page and listing are removed within about a minute. Copies that others already downloaded cannot be recalled.', { ok: 'Unpublish', danger: true }))) return;
        const { error } = await sb.rpc('unpublish', { p_type: type, p_id: ctx.id, p_state: 'draft' }); if (error) return fail(error); toast('Unpublished', 'ok'); ctx.reload();
      }),
      act('Make private', async () => {
        const { error } = await sb.rpc('unpublish', { p_type: type, p_id: ctx.id, p_state: 'private' }); if (error) return fail(error); toast('Now private', 'ok'); ctx.reload();
      }),
      act('Archive', async () => {
        if (!(await confirmBox('Archive?', 'It leaves the public site and is kept privately with its history.', { ok: 'Archive', danger: true }))) return;
        const { error } = await sb.rpc('unpublish', { p_type: type, p_id: ctx.id, p_state: 'archived' }); if (error) return fail(error); toast('Archived', 'ok'); ctx.reload();
      }),
      type === 'project' ? act('Duplicate', async () => {
        const { data, error } = await sb.rpc('duplicate_project', { p_id: ctx.id }); if (error) return fail(error);
        toast('Duplicated as a draft', 'ok'); history.pushState({}, '', '/admin/projects/' + data); dispatchEvent(new PopStateEvent('popstate'));
      }) : null);
    return [b, pop];
  })()));
  return btns;
}

// Opens the real public page with the draft injected (owner session required to load it).
export function preview(type, id, row) {
  const path = type === 'project' ? '/' + (row.slug || 'project') : type === 'paper' ? '/research' : type === 'refutation' ? '/refutations' : '/';
  const u = `${path}?preview=${type}:${id}${type === 'project' ? '' : '#' + (row.slug || '')}`;
  window.open(u, '_blank', 'noopener');
}

export async function historyModal(type, id, reload) {
  const { data, error } = await sb.from('content_revisions').select('id, revision_number, action, summary, created_at, new_state')
    .eq('content_type', type).eq('content_id', /^[0-9a-f-]{36}$/.test(String(id)) ? id : '00000000-0000-0000-0000-000000000000').order('revision_number', { ascending: false }).limit(100);
  if (error) return fail(error);
  const list = h('div', { class: 'list' });
  if (!data.length) list.append(h('p', { class: 'empty' }, 'No saved versions yet. "Save" or "Publish" creates one.'));
  const m = modal('Version history', list, { wide: true });
  for (const r of data) {
    const detail = h('pre', { class: 'mono', hidden: true, style: { whiteSpace: 'pre-wrap', maxHeight: '300px', overflow: 'auto' } },
      JSON.stringify(Object.fromEntries(Object.entries(r.new_state).filter(([k]) => !['id', 'created_at', 'updated_at', 'version'].includes(k))), null, 1));
    list.append(h('div', { class: 'item', style: { display: 'block' } },
      h('div', { class: 'row between' },
        h('div', {}, h('b', {}, `#${r.revision_number} · ${r.action}`), ' ', h('span', { class: 'mute' }, fmtDate(r.created_at)), r.summary ? h('div', { class: 'mute' }, r.summary) : null),
        h('div', { class: 'row' },
          h('button', { class: 'btn sm', type: 'button', onclick: () => (detail.hidden = !detail.hidden) }, 'View'),
          h('button', { class: 'btn sm', type: 'button', onclick: async () => {
            if (!(await confirmBox('Restore this version?', 'The editable draft is replaced by this version (your current draft is saved as a version first). The public page does not change until you publish.', { ok: 'Restore' }))) return;
            const { error } = await sb.rpc('restore_revision', { p_revision: r.id });
            if (error) return fail(error);
            toast('Restored. Publish to make it live.', 'ok'); m.close(); reload?.();
          } }, 'Restore'))), detail));
  }
}

// ------------------------------------------------------------------ child lists (metrics, links, comments…)
// def: { table, fk, fkValue, reorder, fields, title(row), defaults, label, note }
export async function childList(def) {
  const wrap = h('div', { class: 'panel' });
  const list = h('div', { class: 'list' });
  const load = async () => {
    let q = sb.from(def.table).select('*').eq(def.fk, def.fkValue);
    q = def.reorder ? q.order('position').order('created_at') : q.order(def.orderBy || 'created_at', { ascending: !!def.asc });
    const { data, error } = await q;
    if (error) return fail(error);
    clear(list);
    if (!data.length) list.append(h('p', { class: 'empty' }, def.empty || 'Nothing here yet.'));
    data.forEach((r, i) => list.append(childRow(r, i, data)));
  };
  const childRow = (r, i, all) => {
    const form = h('div', { hidden: true, style: { padding: '12px 0 0', width: '100%' } });
    const titleEl = h('div', { class: 'title' }, def.title(r));
    const saveRow = debounce(async (k, v) => {
      const { error } = await sb.from(def.table).update({ [k]: v }).eq('id', r.id);
      if (error) fail(error); else { titleEl.textContent = def.title(r); def.onChange?.(); }
    }, 900);
    const set = (k, v) => { r[k] = v; saveRow(k, v); };
    const move = async (dir) => {
      const ids = all.map((x) => x.id); const j = i + dir; if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      const { error } = await sb.rpc('reorder', { p_type: def.reorder, p_ids: ids }); if (error) return fail(error); load();
    };
    const item = h('div', { class: 'item', style: { flexWrap: 'wrap' }, draggable: def.reorder ? 'true' : null, dataset: { id: r.id } },
      def.reorder ? h('span', { class: 'handle', 'aria-hidden': 'true' }, '⋮⋮') : null,
      h('div', { class: 'grow' }, titleEl, def.sub ? h('div', { class: 'lbl' }, def.sub(r)) : null),
      def.reorder ? h('button', { class: 'btn sm ghost', type: 'button', 'aria-label': 'Move up', onclick: () => move(-1) }, '↑') : null,
      def.reorder ? h('button', { class: 'btn sm ghost', type: 'button', 'aria-label': 'Move down', onclick: () => move(1) }, '↓') : null,
      h('button', { class: 'btn sm', type: 'button', onclick: () => { form.hidden = !form.hidden; if (!form.hidden && !form.firstChild) form.append(...renderFields(def.fields, r, set)); } }, 'Edit'),
      h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
        if (!(await confirmBox('Remove this item?', def.title(r) || 'This item will be removed.', { ok: 'Remove', danger: true }))) return;
        const { error } = await sb.from(def.table).delete().eq('id', r.id); if (error) return fail(error); def.onChange?.(); load();
      } }, 'Remove'),
      form);
    if (def.reorder) dragWire(item, list, async (ids) => { const { error } = await sb.rpc('reorder', { p_type: def.reorder, p_ids: ids }); if (error) fail(error); load(); });
    return item;
  };
  wrap.append(h('div', { class: 'row between', style: { marginBottom: '12px' } }, h('h3', {}, def.label),
    def.noAdd ? (def.addButton || null) : h('button', { class: 'btn sm', type: 'button', onclick: async () => {
      const { count } = await sb.from(def.table).select('id', { count: 'exact', head: true }).eq(def.fk, def.fkValue);
      const row = { [def.fk]: def.fkValue, ...(typeof def.defaults === 'function' ? def.defaults() : def.defaults || {}) };
      if (def.reorder) row.position = count || 0;
      const { error } = await sb.from(def.table).insert(row); if (error) return fail(error); def.onChange?.(); await load();
      const last = list.lastElementChild; last?.querySelector('button.btn.sm:not(.ghost):not(.danger)')?.click();
    } }, '+ Add')), def.note ? h('p', { class: 'mute' }, def.note) : null, list);
  await load();
  return wrap;
}

// HTML5 drag-and-drop on a list of .item[data-id]; calls done(ids) with the new order.
export function dragWire(item, list, done) {
  item.addEventListener('dragstart', (e) => { item.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', item.dataset.id); });
  item.addEventListener('dragend', () => item.classList.remove('dragging'));
  item.addEventListener('dragover', (e) => { e.preventDefault(); item.classList.add('drop'); });
  item.addEventListener('dragleave', () => item.classList.remove('drop'));
  item.addEventListener('drop', (e) => {
    e.preventDefault(); item.classList.remove('drop');
    const dragged = list.querySelector('.item.dragging');
    if (!dragged || dragged === item) return;
    const r = item.getBoundingClientRect();
    item.parentNode.insertBefore(dragged, e.clientY > r.top + r.height / 2 ? item.nextSibling : item);
    done([...list.querySelectorAll(':scope > .item[data-id]')].map((x) => x.dataset.id));
  });
}

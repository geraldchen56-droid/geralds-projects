// Shared helpers for the workspace. All DOM is built with h(), which sets text
// with textContent, so nothing typed into the dashboard can inject HTML.

export let sb = null;
export let CONFIG = null;

export async function initClient() {
  const r = await fetch('/api/public/config', { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error('Could not load configuration (' + r.status + ')');
  CONFIG = await r.json();
  sb = window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
  });
  return sb;
}

// ------------------------------------------------------------------ DOM
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export function clear(el) { while (el.firstChild) el.firstChild.remove(); return el; }

// "I like *maths*" -> text with <em>, safely
export function emText(t) {
  const frag = document.createDocumentFragment();
  String(t ?? '').split(/(\*[^*]+\*)/).forEach((part) => {
    if (/^\*[^*]+\*$/.test(part)) frag.append(h('em', {}, part.slice(1, -1)));
    else if (part) frag.append(document.createTextNode(part));
  });
  return frag;
}

// Render $...$ / $$...$$ with KaTeX (trust: false, no HTML macros); text elsewhere stays text.
export function mathPreview(text) {
  const wrap = h('div', { class: 'math-preview' });
  const s = String(text ?? '');
  if (!/\$/.test(s) || !window.katex) return wrap;
  const re = /(\$\$[^$]+\$\$|\$[^$\n]+\$)/g;
  let last = 0, m;
  while ((m = re.exec(s))) {
    wrap.append(document.createTextNode(s.slice(last, m.index)));
    const display = m[0].startsWith('$$');
    const tex = m[0].slice(display ? 2 : 1, display ? -2 : -1);
    const span = h('span');
    try { window.katex.render(tex, span, { displayMode: display, throwOnError: false, trust: false, strict: 'ignore', maxSize: 50, maxExpand: 500 }); }
    catch { span.textContent = m[0]; }
    wrap.append(span);
    last = m.index + m[0].length;
  }
  wrap.append(document.createTextNode(s.slice(last)));
  return wrap;
}

// ------------------------------------------------------------------ feedback
export function toast(msg, kind = '') {
  const t = h('div', { class: 'toast ' + kind, role: kind === 'err' ? 'alert' : 'status' }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), kind === 'err' ? 9000 : 4000);
}
export function errMsg(e) {
  const m = e?.message || e?.error_description || String(e);
  if (/JWT|session/i.test(m)) return 'Your session ended. Sign in again.';
  if (/Not authorised|permission denied|row-level security/i.test(m)) return 'This account is not allowed to do that.';
  return m.replace(/^.*?ERROR:\s*/, '');
}
export function fail(e, where) {
  toast(errMsg(e), 'err');
  logEvent('error', where || 'dashboard', errMsg(e));
}
export async function logEvent(level, source, message) {
  try { await sb.from('system_events').insert({ level, source: String(source).slice(0, 80), message: String(message).slice(0, 1900) }); } catch { /* never throw from logging */ }
}

export function modal(title, body, { wide = false, actions = [] } = {}) {
  const d = h('dialog', { class: wide ? 'wide' : '' });
  const close = () => { d.close(); d.remove(); };
  d.append(h('div', { class: 'row between', style: { marginBottom: '14px' } }, h('h2', {}, title),
    h('button', { class: 'btn ghost sm', type: 'button', onclick: close, 'aria-label': 'Close' }, 'Close')), body,
    actions.length ? h('div', { class: 'row end', style: { marginTop: '18px' } }, actions) : null);
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return { el: d, close };
}
export function confirmBox(title, text, { danger = false, ok = 'Confirm', requireText = null } = {}) {
  return new Promise((resolve) => {
    const input = requireText ? h('input', { type: 'text', placeholder: requireText, 'aria-label': 'Type to confirm' }) : null;
    const body = h('div', {}, h('p', {}, text), input ? h('label', { class: 'f' }, h('span', {}, `Type "${requireText}" to confirm`), input) : null);
    let done = false;
    const m = modal(title, body, { actions: [
      h('button', { class: 'btn', type: 'button', onclick: () => { done = true; m.close(); resolve(false); } }, 'Cancel'),
      h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), type: 'button', onclick: () => {
        if (input && input.value.trim() !== requireText) { input.focus(); return; }
        done = true; m.close(); resolve(true);
      } }, ok)] });
    m.el.addEventListener('close', () => { if (!done) resolve(false); });
  });
}
export function promptBox(title, label, { value = '', multiline = false, help = '' } = {}) {
  return new Promise((resolve) => {
    const input = multiline ? h('textarea', {}, value) : h('input', { type: 'text', value });
    let done = false;
    const m = modal(title, h('label', { class: 'f' }, h('span', {}, label), input, help ? h('span', { class: 'help' }, help) : null), { actions: [
      h('button', { class: 'btn', type: 'button', onclick: () => { done = true; m.close(); resolve(null); } }, 'Cancel'),
      h('button', { class: 'btn primary', type: 'button', onclick: () => { done = true; const v = input.value; m.close(); resolve(v); } }, 'OK')] });
    m.el.addEventListener('close', () => { if (!done) resolve(null); });
    input.focus();
  });
}

// ------------------------------------------------------------------ formatting
const TZ = 'Asia/Shanghai';
export function fmtDate(v, withTime = true) {
  if (!v) return '—';
  const d = new Date(v);
  if (isNaN(d)) return String(v);
  return new Intl.DateTimeFormat('en-GB', withTime
    ? { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}
export function ago(v) {
  if (!v) return 'never';
  const s = (Date.now() - new Date(v)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return fmtDate(v, false);
}
export function bytes(n) {
  if (n == null) return '—';
  const u = ['B', 'KB', 'MB', 'GB']; let i = 0; n = Number(n);
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (i ? n.toFixed(1) : n) + ' ' + u[i];
}
export const STATE_LABEL = { draft: 'Draft', private: 'Private', unlisted: 'Unlisted', published: 'Published', archived: 'Archived' };
export function statePill(s) { return h('span', { class: 'pill ' + s }, STATE_LABEL[s] || s); }
export function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export async function sha256Hex(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export function download(name, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function isSafeUrl(u) {
  if (!u) return true;
  if (/^\/(?!\/)[A-Za-z0-9._~!$&()*+,;=:@%/#?-]*$/.test(u)) return true;
  try { const x = new URL(u); return x.protocol === 'https:' && !/[\s<>"'`]/.test(u); } catch { return false; }
}

// Public URL for a media asset, or a short-lived signed URL for a private one.
export async function assetUrl(a, seconds = 120) {
  if (!a) return null;
  if (a.storage_bucket === 'static') return a.object_path;
  if (a.visibility === 'public') return '/m/' + a.storage_bucket + '/' + a.object_path;
  const { data, error } = await sb.storage.from(a.storage_bucket).createSignedUrl(a.object_path, seconds);
  if (error) throw error;
  return data.signedUrl;
}

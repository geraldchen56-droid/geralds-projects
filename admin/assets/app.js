// Workspace entry: sign-in, owner check, MFA, shell, router, search.
import { sb, initClient, h, $, clear, toast, fail, errMsg, logEvent, modal, ago, debounce } from './lib.js';
import * as V from './views.js';
import * as R from './views-research.js';
import * as M from './views-media.js';

const app = $('#app');
let viewRoot = null;
let stats = null;

// ------------------------------------------------------------------ routing
const ROUTES = [
  [/^\/admin\/?$/, V.overview], [/^\/admin\/dashboard$/, V.overview],
  [/^\/admin\/projects$/, V.projects], [/^\/admin\/projects\/([0-9a-f-]{36})$/, V.projectEditor],
  [/^\/admin\/research$/, R.research], [/^\/admin\/research\/([0-9a-f-]{36})$/, R.paperEditor],
  [/^\/admin\/submissions$/, R.submissions], [/^\/admin\/submissions\/([0-9a-f-]{36})$/, R.submissionEditor],
  [/^\/admin\/refutations$/, R.refutations], [/^\/admin\/refutations\/([0-9a-f-]{36})$/, R.refutationEditor],
  [/^\/admin\/explainers$/, V.explainers], [/^\/admin\/explainers\/([0-9a-f-]{36})$/, V.explainerEditor],
  [/^\/admin\/media$/, M.media], [/^\/admin\/analytics$/, V.analytics], [/^\/admin\/settings$/, M.settings],
  [/^\/admin\/activity$/, V.activity], [/^\/admin\/backups$/, M.backups],
];
const NAV = [
  ['/admin/dashboard', 'Overview'], ['/admin/research', 'Research'], ['/admin/submissions', 'Journal submissions'],
  ['/admin/refutations', 'Refutations'], ['/admin/projects', 'Projects'], ['/admin/explainers', 'Explainers'],
  ['/admin/media', 'Media'], ['/admin/analytics', 'Analytics'], ['/admin/settings', 'Website settings'],
  ['/admin/activity', 'Activity history'], ['/admin/backups', 'Backups'],
];

export function go(path) {
  if (location.pathname + location.search !== path) history.pushState({}, '', path);
  route();
}
window.addEventListener('popstate', () => route());
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="/admin"]');
  if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  document.body.classList.remove('nav-open');
  go(a.getAttribute('href'));
});

async function route() {
  if (!$('.shell')) return;
  const path = location.pathname.replace(/\/+$/, '') || '/admin';
  if (path === '/admin/login') { history.replaceState({}, '', '/admin/dashboard'); return route(); }
  try { viewRoot?._cleanup?.(); } catch { /* ignore */ }
  const main = clear($('.main'));
  viewRoot = h('div');
  main.append(viewRoot);
  for (const a of document.querySelectorAll('.side a.nav')) {
    a.setAttribute('aria-current', path.startsWith(a.getAttribute('href')) || (path === '/admin' && a.getAttribute('href') === '/admin/dashboard') ? 'page' : 'false');
  }
  const hit = ROUTES.find(([re]) => re.test(path));
  if (!hit) { viewRoot.append(h('div', { class: 'empty' }, 'This page does not exist. ', h('a', { href: '/admin/dashboard' }, 'Go to the overview'))); return; }
  const params = path.match(hit[0]).slice(1);
  document.title = (NAV.find(([p]) => path.startsWith(p))?.[1] || 'Overview') + ' — Workspace';
  try { await hit[1](viewRoot, ...params, new URLSearchParams(location.search)); }
  catch (e) { fail(e, 'view ' + path); viewRoot.append(h('p', { class: 'warnbox' }, 'This page could not load: ' + errMsg(e))); }
  main.focus?.();
  window.scrollTo(0, 0);
}

// ------------------------------------------------------------------ auth
async function boot() {
  try { await initClient(); }
  catch (e) { clear(app).append(h('div', { class: 'login' }, h('div', { class: 'card' }, h('h1', {}, 'Workspace unavailable'), h('p', {}, errMsg(e))))); return; }
  const url = new URL(location.href);
  const authErr = url.searchParams.get('error_description') || new URLSearchParams(url.hash.slice(1)).get('error_description');
  sb.auth.onAuthStateChange((evt) => { if (evt === 'SIGNED_OUT') showLogin(); });
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return showLogin(authErr);
  await afterSignIn();
}

async function afterSignIn() {
  // Second factor first: is_owner() is false until an enrolled owner reaches aal2.
  const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal && aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') return showMfa();
  const { data: owner, error } = await sb.rpc('is_owner');
  if (error) return showLogin(errMsg(error));
  if (!owner) {
    const { data: u } = await sb.auth.getUser();
    logEvent('warn', 'auth', 'Sign-in refused for a non-owner account');
    await sb.auth.signOut({ scope: 'local' });
    return showLogin(`The account ${u?.user?.email || ''} does not have access to this workspace. You were signed out.`);
  }
  await sb.rpc('record_login');
  if (location.search.includes('code=')) history.replaceState({}, '', location.pathname);
  showShell();
}

function showLogin(message) {
  const msg = h('p', { class: message ? 'warnbox' : 'mute', role: message ? 'alert' : null }, message || 'Private. Only the site owner can sign in.');
  const email = h('input', { type: 'email', autocomplete: 'email', required: true, placeholder: 'you@example.com', 'aria-label': 'Email address' });
  const sent = h('p', { class: 'okbox', hidden: true });
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button'); btn.disabled = true;
    // shouldCreateUser: false — sign-in links never create new accounts.
    const { error } = await sb.auth.signInWithOtp({ email: email.value.trim(), options: { shouldCreateUser: false, emailRedirectTo: location.origin + '/admin' } });
    btn.disabled = false;
    if (error && !/signups not allowed|not found/i.test(error.message)) { msg.className = 'warnbox'; msg.textContent = errMsg(error); return; }
    // Same answer for every address, so the form does not reveal which accounts exist.
    sent.hidden = false; sent.textContent = 'If this address can sign in, a sign-in link is on its way. Open it on this device. The link works once and expires soon.';
  } }, h('label', { class: 'f' }, h('span', {}, 'Email'), email), h('button', { class: 'btn big', type: 'submit' }, 'Email me a sign-in link'));
  clear(app).append(h('main', { class: 'login' }, h('div', { class: 'card' },
    h('p', { class: 'lbl' }, 'Gerald Chen · Workspace'), h('h1', {}, 'Sign in'), msg,
    h('button', { class: 'btn big primary', type: 'button', onclick: async () => {
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + '/admin' } });
      if (error) { msg.className = 'warnbox'; msg.textContent = /provider is not enabled|Unsupported provider/i.test(error.message) ? 'Google sign-in is not set up yet. Use the email link below.' : errMsg(error); }
    } }, 'Continue with Google'),
    h('div', { class: 'or' }, 'or'), form, sent,
    h('p', { class: 'lbl', style: { marginTop: '20px' } }, h('a', { href: '/' }, '← Back to the public site')))));
  email.focus();
}

async function showMfa() {
  const { data, error } = await sb.auth.mfa.listFactors();
  if (error) return showLogin(errMsg(error));
  const factor = (data.totp || []).find((f) => f.status === 'verified');
  if (!factor) return showLogin('Two-step verification is required but no verified factor was found.');
  const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxlength: 6, required: true, 'aria-label': 'Six-digit code' });
  const msg = h('p', { class: 'mute' }, 'Type the 6-digit code from your authenticator app.');
  clear(app).append(h('main', { class: 'login' }, h('div', { class: 'card' }, h('p', { class: 'lbl' }, 'Two-step verification'), h('h1', {}, 'Enter code'), msg,
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.value.trim() });
      if (error) { msg.className = 'warnbox'; msg.textContent = 'That code did not work. Try the next code.'; code.select(); return; }
      afterSignIn();
    } }, h('label', { class: 'f' }, h('span', {}, 'Code'), code), h('button', { class: 'btn big primary', type: 'submit' }, 'Verify')),
    h('button', { class: 'btn ghost', type: 'button', onclick: () => sb.auth.signOut() }, 'Sign out'))));
  code.focus();
}

// ------------------------------------------------------------------ shell
function showShell() {
  const notif = h('span');
  const search = searchBox();
  const shell = h('div', { class: 'shell' },
    h('nav', { class: 'side', 'aria-label': 'Workspace' },
      h('a', { class: 'brand', href: '/admin/dashboard' }, 'Gerald ', h('em', {}, 'Chen')),
      NAV.map(([href, label]) => h('a', { class: 'nav', href }, h('span', {}, label))),
      h('div', { class: 'grow' }),
      h('a', { class: 'nav', href: '/', target: '_blank', rel: 'noopener' }, h('span', {}, 'View public site ↗'))),
    h('div', {},
      h('header', { class: 'top' },
        h('button', { class: 'btn menu-toggle', type: 'button', 'aria-label': 'Open menu', onclick: () => document.body.classList.toggle('nav-open') }, '☰'),
        search,
        quickCreate(),
        h('a', { class: 'btn hide-sm', href: '/', target: '_blank', rel: 'noopener' }, 'View site'),
        notif,
        accountMenu()),
      h('main', { class: 'main', id: 'main', tabindex: '-1' })));
  clear(app).append(shell);
  shell.querySelector('.side').addEventListener('click', (e) => { if (e.target === e.currentTarget) document.body.classList.remove('nav-open'); });
  refreshNotifications(notif);
  setInterval(() => refreshNotifications(notif), 5 * 60 * 1000);
  route();
}

async function refreshNotifications(slot) {
  const { data, error } = await sb.rpc('dashboard_stats');
  if (error) return;
  stats = data;
  const items = [
    ...(data.deadlines || []).map((d) => `Revision deadline ${d.due}: ${d.paper} (${d.journal || 'journal'})`),
    ...(data.warnings || []),
    ...(data.broken_links ? [`${data.broken_links} link(s) failed the last check`] : []),
    ...(data.recent_errors || []).filter((e) => e.level === 'error').slice(0, 3).map((e) => `Error in ${e.source}: ${e.message}`),
  ];
  const pop = h('div', { class: 'pop', hidden: true, style: { width: '340px' } },
    items.length ? items.map((t) => h('div', { style: { padding: '8px 10px', borderBottom: '1px solid var(--line)' } }, t)) : h('div', { style: { padding: '10px' }, class: 'mute' }, 'Nothing needs attention.'));
  clear(slot).append(h('div', { class: 'menu' },
    h('button', { class: 'btn', type: 'button', 'aria-label': `Notifications (${items.length})`, onclick: () => (pop.hidden = !pop.hidden) }, '🔔', items.length ? h('span', { class: 'badge' }, items.length) : null), pop));
}
export function currentStats() { return stats; }

function accountMenu() {
  const pop = h('div', { class: 'pop', hidden: true });
  sb.auth.getUser().then(({ data }) => pop.prepend(h('div', { class: 'lbl', style: { padding: '8px 10px' } }, data?.user?.email || '')));
  pop.append(
    h('a', { href: '/admin/settings#security' }, 'Security & two-step verification'),
    h('button', { type: 'button', onclick: () => sb.auth.signOut({ scope: 'local' }) }, 'Sign out'),
    h('button', { type: 'button', onclick: async () => {
      await sb.auth.signOut({ scope: 'global' }); toast('Signed out on every device');
    } }, 'Sign out everywhere'));
  return h('div', { class: 'menu' }, h('button', { class: 'btn', type: 'button', 'aria-haspopup': 'true', onclick: () => (pop.hidden = !pop.hidden) }, 'Account ▾'), pop);
}

function quickCreate() {
  const pop = h('div', { class: 'pop', hidden: true });
  const act = (label, fn) => h('button', { type: 'button', onclick: async () => { pop.hidden = true; try { await fn(); } catch (e) { fail(e); } } }, label);
  pop.append(
    act('New project', V.createProject), act('New research paper', R.createPaper), act('New refutation', R.createRefutation),
    act('New journal submission', R.createSubmission), act('New explainer', V.createExplainer), act('Upload media', () => go('/admin/media?upload=1')));
  return h('div', { class: 'menu' }, h('button', { class: 'btn primary', type: 'button', 'aria-haspopup': 'true', onclick: () => (pop.hidden = !pop.hidden) }, '+ New'), pop);
}
document.addEventListener('click', (e) => {
  for (const p of document.querySelectorAll('.menu .pop:not([hidden])')) if (!p.parentNode.contains(e.target)) p.hidden = true;
});

// ------------------------------------------------------------------ search / command palette (Ctrl+K)
const HREF = { project: (r) => '/admin/projects/' + r.id, paper: (r) => '/admin/research/' + r.id, refutation: (r) => '/admin/refutations/' + r.id,
  submission: (r) => '/admin/submissions/' + r.id, journal: () => '/admin/submissions#journals', area: () => '/admin/refutations#areas',
  media: (r) => '/admin/media?id=' + r.id, document: () => '/admin/research' };
const COMMANDS = [
  ['New project', () => V.createProject()], ['New research paper', () => R.createPaper()], ['New refutation', () => R.createRefutation()],
  ['Upload media', () => go('/admin/media?upload=1')], ['Export a backup', () => go('/admin/backups')], ['Website settings', () => go('/admin/settings')],
  ['Activity history', () => go('/admin/activity')],
];
function searchBox() {
  const input = h('input', { type: 'search', placeholder: 'Search everything…  (Ctrl K)', 'aria-label': 'Search', autocomplete: 'off' });
  const res = h('div', { class: 'results', hidden: true, role: 'listbox' });
  let sel = -1;
  const paint = (rows) => {
    clear(res); sel = -1;
    if (!rows.length) { res.append(h('div', { class: 'mute', style: { padding: '10px 12px' } }, 'No results')); res.hidden = false; return; }
    for (const r of rows) res.append(r);
    res.hidden = false;
  };
  const commands = () => paint(COMMANDS.map(([label, fn]) => h('button', { type: 'button', onclick: () => { res.hidden = true; fn(); } }, h('span', {}, label), h('span', { class: 'lbl' }, 'command'))));
  const run = debounce(async () => {
    const q = input.value.trim();
    if (!q) return commands();
    const cmd = COMMANDS.filter(([l]) => l.toLowerCase().includes(q.toLowerCase()))
      .map(([label, fn]) => h('button', { type: 'button', onclick: () => { res.hidden = true; fn(); } }, h('span', {}, label), h('span', { class: 'lbl' }, 'command')));
    const { data, error } = await sb.rpc('admin_search', { q });
    if (error) return fail(error, 'search');
    paint([...data.map((r) => h('a', { href: HREF[r.kind]?.(r) || '/admin', onclick: () => { res.hidden = true; input.value = ''; } },
      h('span', {}, r.title || '(untitled)', r.detail ? h('span', { class: 'mute' }, ' · ' + r.detail) : null), h('span', { class: 'lbl' }, r.kind))), ...cmd]);
  }, 220);
  input.addEventListener('input', run);
  input.addEventListener('focus', () => { if (!input.value) commands(); });
  input.addEventListener('blur', () => setTimeout(() => (res.hidden = true), 200));
  input.addEventListener('keydown', (e) => {
    const items = [...res.children].filter((x) => x.matches('a,button'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach((x, i) => x.classList.toggle('on', i === sel));
    } else if (e.key === 'Enter' && items[sel >= 0 ? sel : 0]) { e.preventDefault(); items[sel >= 0 ? sel : 0].click(); input.blur(); }
    else if (e.key === 'Escape') { res.hidden = true; input.blur(); }
  });
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.focus(); input.select(); } });
  return h('div', { class: 'search' }, input, res);
}

window.addEventListener('error', (e) => logEvent('error', 'browser', `${e.message} @ ${e.filename}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => logEvent('error', 'browser', String(e.reason?.message || e.reason)));
boot();

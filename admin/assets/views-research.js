// Research papers, journal submissions, refutations.
import { sb, h, clear, toast, fail, modal, confirmBox, promptBox, fmtDate, ago, statePill, slugify, debounce, mathPreview, assetUrl } from './lib.js';
import { recordEditor, childList, dragWire, pickAsset, makePublicCopy } from './editor.js';
import { go } from './app.js';
import { pageHead } from './views.js';

const ACADEMIC = ['idea', 'researching', 'working_paper', 'draft_complete', 'ready_to_submit', 'submitted', 'under_review', 'revisions_requested',
  'revised_resubmitted', 'conditionally_accepted', 'accepted', 'published', 'rejected', 'withdrawn', 'archived'].map((x) => [x, x.replace(/_/g, ' ')]);
const SCOPE = [['unclassified', 'Not classified yet'], ['full_conjecture_false', 'The full conjecture is false'], ['special_case_false', 'A special case is false'],
  ['printed_threshold_incorrect', 'A printed threshold is incorrect'], ['numerical_table_error', 'Error in a numerical table'], ['missing_hypothesis', 'A hypothesis is missing'],
  ['typographical', 'Typographical error'], ['unresolved_suspected', 'Suspected, not resolved']];
const VERIF = [['not_recorded', 'Not recorded'], ['unverified', 'Unverified'], ['in_progress', 'In progress'], ['computationally_verified', 'Computationally verified'],
  ['mathematically_verified', 'Mathematically verified'], ['independently_verified', 'Independently verified'], ['disputed', 'Disputed']];
const CONTACT = [['not_recorded', 'Not recorded'], ['not_contacted', 'Not contacted'], ['contact_prepared', 'Contact prepared'], ['contacted', 'Contacted'],
  ['awaiting_response', 'Awaiting response'], ['response_received', 'Response received'], ['correction_acknowledged', 'Correction acknowledged'],
  ['disagreement', 'Disagreement'], ['further_investigation', 'Further investigation']];
const PRIVATE = { visibility: 'private' };
const opt = (arr) => arr.map((x) => [x, x.replace(/_/g, ' ')]);

// ------------------------------------------------------------------ papers
export async function createPaper() {
  const title = await promptBox('New research paper', 'Working title'); if (!title) return;
  const { data, error } = await sb.from('research_papers').insert({ title, slug: slugify(title), academic_status: 'idea', position: 999 }).select('id').single();
  if (error) return fail(error);
  toast('Private draft created', 'ok'); go('/admin/research/' + data.id);
}

export async function research(root) {
  root.append(pageHead('Research', 'Papers', h('button', { class: 'btn primary', type: 'button', onclick: createPaper }, '+ New paper')));
  const { data, error } = await sb.from('research_papers').select('id, title, slug, year, academic_status, publication_state, featured, target_venue, pdf_published_at, updated_at').order('position');
  if (error) return fail(error);
  const list = h('div', { class: 'list' });
  for (const p of data) {
    const it = h('div', { class: 'item', draggable: 'true', dataset: { id: p.id } }, h('span', { class: 'handle' }, '⋮⋮'),
      h('div', { class: 'grow' }, h('a', { class: 'title', href: '/admin/research/' + p.id, style: { display: 'block' } }, p.title),
        h('div', { class: 'lbl' }, `${p.academic_status.replace(/_/g, ' ')} · ${p.target_venue || 'no venue'} · ${p.pdf_published_at ? 'PDF public' : 'PDF not public'} · edited ${ago(p.updated_at)}`)),
      statePill(p.publication_state));
    dragWire(it, list, async (ids) => { const { error } = await sb.rpc('reorder', { p_type: 'paper', p_ids: ids }); if (error) fail(error); else toast('Order saved', 'ok'); });
    list.append(it);
  }
  if (!data.length) list.append(h('p', { class: 'empty' }, 'No papers yet.'));
  root.append(h('p', { class: 'mute' }, 'Academic status (for example "under review") and website visibility are separate. A paper can be under review and still private.'), list);
}

export async function paperEditor(root, id) {
  await recordEditor(root, {
    table: 'research_papers', type: 'paper', id, kicker: 'Research paper', publish: true, title: (r) => r.title,
    tabs: [
      { id: 'main', label: 'Paper', render: (c) => c.fields([
        [{ k: 'title', label: 'Title' }, { k: 'short_title', label: 'Short title' }],
        [{ k: 'slug', label: 'Slug', type: 'slug', help: 'Used as #anchor on /research' }, { k: 'year', label: 'Year' }, { k: 'publication_date', label: 'Publication date', type: 'date', help: 'Only if really published' }],
        [{ k: 'research_field', label: 'Field' }, { k: 'research_subfield', label: 'Subfield' }],
        { k: 'author_display_text', label: 'Authors (as shown)' },
        { k: 'abstract', label: 'Abstract', type: 'math', help: 'Use $…$ for maths. The preview below shows how it renders.' },
        { type: 'heading', label: 'Status' },
        [{ k: 'academic_status', label: 'Academic status (private)', type: 'select', options: ACADEMIC }, { k: 'status_display', label: 'Status text on the website', help: 'Example: Working paper. Empty = from academic status.' }],
        [{ k: 'target_venue', label: 'Target venue' }, { k: 'published_venue', label: 'Published in' }],
        [{ k: 'doi', label: 'DOI', help: '10.xxxx/… only when assigned' }, { k: 'featured', label: 'Featured', type: 'bool' }],
        { k: 'citation', label: 'Citation text', type: 'textarea' },
        [{ k: 'public_explainer_url', label: 'Explainer URL', type: 'url' }, { k: 'repository_url', label: 'Code repository URL', type: 'url' }],
        [{ k: 'seo_title', label: 'SEO title' }, { k: 'seo_description', label: 'SEO description' }]]).concat(citationTools(c)) },
      { id: 'metrics', label: 'Metrics & links', render: async () => [
        await childList({ table: 'research_metrics', fk: 'paper_id', fkValue: id, reorder: 'metric', label: 'Headline numbers', title: (r) => `${r.display_value} — ${r.label || ''}`,
          defaults: { display_value: '0', label: 'New metric' }, note: 'Shown on /research after you publish the paper.',
          fields: [[{ k: 'display_value', label: 'Value as shown' }, { k: 'unit', label: 'Unit' }], { k: 'label', label: 'Label' }, { k: 'description', label: 'Description', type: 'textarea' }, { k: 'is_visible', label: 'Visible', type: 'bool' }] }),
        await childList({ table: 'research_links', fk: 'paper_id', fkValue: id, reorder: 'paper_link', label: 'Links', title: (r) => r.label, sub: (r) => r.url,
          defaults: { label: 'New link', url: 'https://example.com' },
          fields: [[{ k: 'label', label: 'Label' }, { k: 'url', label: 'URL', type: 'url' }],
            [{ k: 'link_type', label: 'Type', type: 'select', options: opt(['explainer', 'code', 'reproducibility', 'article', 'doi', 'arxiv', 'journal', 'supplementary', 'dataset', 'presentation', 'custom']) }, { k: 'is_visible', label: 'Visible', type: 'bool' }]] })] },
      { id: 'pdf', label: 'Manuscripts & PDF', render: async (c) => [await publicPdfPanel(c),
        await childList({ table: 'research_manuscripts', fk: 'paper_id', fkValue: id, label: 'Manuscript versions (private)', title: (r) => r.version_label, sub: (r) => fmtDate(r.uploaded_at, false),
          defaults: () => ({ version_label: 'v' + new Date().toISOString().slice(0, 10) }), orderBy: 'uploaded_at',
          fields: [[{ k: 'version_label', label: 'Version' }, { k: 'word_count', label: 'Words', type: 'number' }, { k: 'page_count', label: 'Pages', type: 'number' }],
            { k: 'pdf_asset_id', label: 'PDF', type: 'asset', assetTypes: ['pdf'], ...PRIVATE }, { k: 'source_asset_id', label: 'Source (TeX/zip)', type: 'asset', ...PRIVATE },
            { k: 'change_notes', label: 'What changed', type: 'textarea' }] })] },
      { id: 'subs', label: 'Submissions', render: async () => [await paperSubmissions(id),
        await childList({ table: 'reviewer_comments', fk: 'paper_id', fkValue: id, reorder: 'comment', label: 'Reviewer comments', title: (r) => `${r.reviewer_label || 'Reviewer'}: ${r.comment.slice(0, 80)}`, sub: (r) => r.status,
          defaults: { comment: 'New comment', reviewer_label: 'Reviewer 1' },
          fields: [[{ k: 'reviewer_label', label: 'Reviewer' }, { k: 'status', label: 'Status', type: 'select', options: opt(['unresolved', 'in_progress', 'addressed', 'verified']) }],
            { k: 'comment', label: 'Comment', type: 'math' }, { k: 'response', label: 'My response', type: 'math' }] })] },
      { id: 'repro', label: 'Experiments & data', render: async () => [
        await childList({ table: 'research_experiments', fk: 'paper_id', fkValue: id, label: 'Experiments', title: (r) => r.name, sub: (r) => `${r.verification_status}${r.git_commit_sha ? ' · ' + r.git_commit_sha.slice(0, 7) : ''}`,
          defaults: { name: 'New experiment' },
          fields: [[{ k: 'name', label: 'Name' }, { k: 'verification_status', label: 'Status', type: 'select', options: opt(['unverified', 'reproduced', 'failed', 'partial']) }],
            [{ k: 'git_commit_sha', label: 'Git commit' }, { k: 'random_seed', label: 'Random seed' }],
            [{ k: 'dataset_version', label: 'Dataset version' }, { k: 'dataset_checksum', label: 'Dataset checksum' }],
            { k: 'command', label: 'Command', type: 'textarea' }, { k: 'parameters', label: 'Parameters (JSON)', type: 'json' }, { k: 'reproduction_notes', label: 'Reproduction notes', type: 'textarea' }] }),
        await childList({ table: 'research_datasets', fk: 'paper_id', fkValue: id, label: 'Datasets', title: (r) => r.name, sub: (r) => r.dataset_version || '',
          defaults: { name: 'New dataset' },
          fields: [[{ k: 'name', label: 'Name' }, { k: 'dataset_version', label: 'Version' }], [{ k: 'checksum', label: 'Checksum' }, { k: 'license', label: 'Licence' }],
            { k: 'source_url', label: 'Source URL', type: 'url' }, { k: 'asset_id', label: 'File', type: 'asset', ...PRIVATE }, { k: 'notes', label: 'Notes', type: 'textarea' }] }),
        await childList({ table: 'research_documents', fk: 'paper_id', fkValue: id, label: 'Documents (acceptance letters, certificates, responses)', title: (r) => r.title, sub: (r) => r.doc_type,
          defaults: { title: 'New document' },
          fields: [[{ k: 'title', label: 'Title' }, { k: 'doc_type', label: 'Type', type: 'select', options: opt(['acceptance', 'certificate', 'correspondence', 'reproducibility', 'supplementary', 'response_to_reviewers', 'other']) }],
            { k: 'asset_id', label: 'File', type: 'asset', ...PRIVATE }, { k: 'notes', label: 'Notes', type: 'textarea' }] }),
        await childList({ table: 'research_tasks', fk: 'paper_id', fkValue: id, reorder: 'task', label: 'Tasks', title: (r) => (r.done ? '✓ ' : '○ ') + r.title, sub: (r) => (r.due_on ? 'due ' + r.due_on : ''),
          defaults: { title: 'New task' }, fields: [[{ k: 'title', label: 'Task' }, { k: 'due_on', label: 'Due', type: 'date' }], { k: 'done', label: 'Done', type: 'bool' }, { k: 'notes', label: 'Notes', type: 'textarea' }] })] },
    ],
  });
}

function citationTools(c) {
  const r = c.row;
  const key = (r.author_display_text || 'chen').split(/[ ,]/).filter(Boolean).pop()?.toLowerCase() + (r.year || '') + (r.slug || '').split('-')[0];
  const bib = () => {
    const f = [['title', r.title], ['author', r.author_display_text], ['year', r.year], ['journal', r.published_venue], ['doi', r.doi], ['url', r.slug ? `${location.origin}/research#${r.slug}` : '']]
      .filter(([, v]) => v).map(([k, v]) => `  ${k} = {${v}}`).join(',\n');
    return `@${r.published_venue ? 'article' : 'misc'}{${key},\n${f}${r.published_venue ? '' : ',\n  note = {' + (r.status_display || 'Working paper') + '}'}\n}`;
  };
  return [h('div', { class: 'row' },
    h('button', { class: 'btn sm', type: 'button', onclick: () => navigator.clipboard.writeText(r.citation || `${r.author_display_text || 'Gerald Chen'}. ${r.title}. ${r.year || ''}.`).then(() => toast('Citation copied', 'ok')) }, 'Copy citation'),
    h('button', { class: 'btn sm', type: 'button', onclick: () => navigator.clipboard.writeText(bib()).then(() => toast('BibTeX copied (only filled fields)', 'ok')) }, 'Copy BibTeX'))];
}

async function publicPdfPanel(c) {
  const r = c.row;
  const panel = h('section', { class: 'panel' }, h('h3', {}, 'Public PDF'));
  let cur = null;
  if (r.public_pdf_asset_id) ({ data: cur } = await sb.from('media_assets').select('*').eq('id', r.public_pdf_asset_id).maybeSingle());
  panel.append(r.pdf_published_at && cur
    ? h('p', { class: 'okbox' }, `Public since ${fmtDate(r.pdf_published_at)}: ${cur.display_name || cur.original_filename}. `, h('a', { href: await assetUrl(cur), target: '_blank', rel: 'noopener' }, 'Open'))
    : h('p', { class: 'mute' }, 'No PDF is public for this paper.'));
  panel.append(h('p', { class: 'warnbox' }, 'Many journals refuse papers that were posted publicly before or during review. Check the journal\'s policy on preprints before you make a manuscript public. Once public, others can download and keep copies.'));
  panel.append(h('div', { class: 'row' },
    h('button', { class: 'btn', type: 'button', onclick: async () => {
      let a = await pickAsset({ types: ['pdf'] });
      if (!a) return;
      if (a.storage_bucket !== 'public-documents') {
        if (!(await confirmBox('Make a public copy?', `"${a.display_name || a.original_filename}" is private. A copy goes into the public documents bucket; the private file stays private.`, { ok: 'Continue' }))) return;
      }
      if (!(await confirmBox('Publish this PDF?', 'I have checked that making this manuscript public does not breach the prior-dissemination policy of any journal where it is or will be under review.', { ok: 'Publish PDF', danger: true, requireText: 'PUBLISH PDF' }))) return;
      try {
        if (a.storage_bucket !== 'public-documents') a = await makePublicCopy(a, 'public-documents');
        const { error } = await sb.rpc('set_paper_pdf', { p_paper: c.id, p_asset: a.id, p_confirm: true });
        if (error) throw error;
        toast('PDF is public. If the paper is published, the link shows within a minute.', 'ok'); c.reload();
      } catch (e) { fail(e, 'set_paper_pdf'); }
    } }, r.pdf_published_at ? 'Replace public PDF' : 'Publish a PDF…'),
    r.pdf_published_at ? h('button', { class: 'btn danger', type: 'button', onclick: async () => {
      if (!(await confirmBox('Remove the public PDF link?', 'The link leaves the website within a minute. The file stays in the media library (delete it there if you want). Copies already downloaded cannot be recalled.', { danger: true, ok: 'Remove link' }))) return;
      const { error } = await sb.rpc('set_paper_pdf', { p_paper: c.id, p_asset: null, p_confirm: false }); if (error) return fail(error); toast('Removed', 'ok'); c.reload();
    } }, 'Remove public PDF') : null));
  return panel;
}

async function paperSubmissions(paperId) {
  const { data } = await sb.from('research_submissions').select('id, journal_name, review_status, submitted_on, revision_deadline').eq('paper_id', paperId).order('submitted_on', { ascending: false, nullsFirst: true });
  return h('section', { class: 'panel' }, h('div', { class: 'row between' }, h('h3', {}, 'Journal submissions'),
    h('button', { class: 'btn sm', type: 'button', onclick: () => createSubmission(paperId) }, '+ New submission')),
  h('div', { class: 'list' }, (data || []).map((s) => h('a', { class: 'item', href: '/admin/submissions/' + s.id, style: { textDecoration: 'none' } },
    h('div', { class: 'grow' }, h('div', { class: 'title' }, s.journal_name || 'Journal not set'), h('div', { class: 'lbl' }, `submitted ${s.submitted_on || '—'}${s.revision_deadline ? ' · revision due ' + s.revision_deadline : ''}`)),
    h('span', { class: 'pill' }, s.review_status.replace(/_/g, ' ')))), !(data || []).length ? h('p', { class: 'mute' }, 'No submissions recorded.') : null));
}

// ------------------------------------------------------------------ submissions & journals
export async function createSubmission(paperId) {
  if (!paperId) {
    const { data: papers } = await sb.from('research_papers').select('id, title').order('position');
    if (!papers.length) return toast('Create a paper first', 'err');
    const sel = h('select', {}, papers.map((p) => h('option', { value: p.id }, p.title)));
    paperId = await new Promise((res) => { let done = false; const m = modal('New submission', h('label', { class: 'f' }, h('span', {}, 'Paper'), sel), { actions: [
      h('button', { class: 'btn primary', type: 'button', onclick: () => { done = true; m.close(); res(sel.value); } }, 'Create')] }); m.el.addEventListener('close', () => !done && res(null)); });
    if (!paperId) return;
  }
  const { data, error } = await sb.from('research_submissions').insert({ paper_id: paperId, review_status: 'ready_to_submit' }).select('id').single();
  if (error) return fail(error);
  go('/admin/submissions/' + data.id);
}

export async function submissions(root) {
  root.append(pageHead('Journal submissions', 'Private', h('button', { class: 'btn primary', type: 'button', onclick: () => createSubmission() }, '+ New submission')));
  root.append(h('p', { class: 'mute' }, 'Everything on this page is private. Nothing here is sent to journals; record what you did yourself.'));
  const { data, error } = await sb.from('research_submissions').select('*, research_papers(title)').order('submitted_on', { ascending: false, nullsFirst: true });
  if (error) return fail(error);
  root.append(h('section', { class: 'panel' }, h('div', { style: { overflowX: 'auto' } }, h('table', { class: 't' },
    h('thead', {}, h('tr', {}, ['Paper', 'Journal', 'Status', 'Submitted', 'Deadline', 'Decision'].map((x) => h('th', {}, x)))),
    h('tbody', {}, data.map((s) => h('tr', {}, h('td', {}, h('a', { href: '/admin/submissions/' + s.id }, s.research_papers?.title || '—')), h('td', {}, s.journal_name || '—'),
      h('td', {}, h('span', { class: 'pill' + (s.review_status === 'revisions_requested' ? ' warn' : '') }, s.review_status.replace(/_/g, ' '))),
      h('td', {}, s.submitted_on || '—'), h('td', {}, s.revision_deadline || '—'), h('td', {}, s.decision_date || '—')))))),
  !data.length ? h('p', { class: 'empty' }, 'No submissions recorded yet.') : null));
  root.append(await journalsPanel());
}

async function journalsPanel() {
  const panel = h('section', { class: 'panel', id: 'journals' });
  const load = async () => {
    const { data } = await sb.from('journals').select('*').order('name');
    clear(panel).append(h('div', { class: 'row between' }, h('h3', {}, 'Journals'), h('button', { class: 'btn sm', type: 'button', onclick: async () => {
      const name = await promptBox('Add journal', 'Journal name'); if (!name) return;
      const { error } = await sb.from('journals').insert({ name }); if (error) return fail(error); load();
    } }, '+ Add journal')),
    h('div', { class: 'list' }, data.map((j) => {
      const form = h('div', { hidden: true, style: { width: '100%' } });
      const save = debounce(async (k, v) => { const { error } = await sb.from('journals').update({ [k]: v }).eq('id', j.id); if (error) fail(error); }, 800);
      return h('div', { class: 'item', style: { flexWrap: 'wrap' } }, h('div', { class: 'grow' }, h('div', { class: 'title' }, j.name), h('div', { class: 'lbl' }, j.url || 'no URL')),
        h('button', { class: 'btn sm', type: 'button', onclick: () => {
          form.hidden = !form.hidden;
          if (!form.firstChild) for (const [k, l] of [['name', 'Name'], ['url', 'Website'], ['submission_portal', 'Submission portal'], ['notes', 'Notes']]) {
            const i = h(k === 'notes' ? 'textarea' : 'input', { type: 'text', value: j[k] || '', oninput: (e) => save(k, e.target.value) }, k === 'notes' ? j[k] || '' : null);
            form.append(h('label', { class: 'f' }, h('span', {}, l), i));
          }
        } }, 'Edit'), form);
    })));
  };
  await load();
  return panel;
}

export async function submissionEditor(root, id) {
  const [{ data: papers }, { data: journals }] = await Promise.all([sb.from('research_papers').select('id, title').order('position'), sb.from('journals').select('id, name, url, submission_portal').order('name')]);
  const ctx = await recordEditor(root, {
    table: 'research_submissions', type: 'submission', id, kicker: 'Journal submission (private)', title: (r) => r.journal_name || 'New submission',
    tabs: [
      { id: 'main', label: 'Submission', render: (c) => [
        ...c.fields([
          [{ k: 'paper_id', label: 'Paper', type: 'select', options: papers.map((p) => [p.id, p.title]) },
            { k: 'journal_id', label: 'Journal (from list)', type: 'select', nullable: true, options: journals.map((j) => [j.id, j.name]), help: 'Choosing one fills the name and links below when empty' }],
          [{ k: 'journal_name', label: 'Journal name' }, { k: 'journal_url', label: 'Journal URL', type: 'url' }],
          [{ k: 'submission_portal', label: 'Portal URL', type: 'url' }, { k: 'submission_identifier', label: 'Manuscript ID' }, { k: 'submission_type', label: 'Type', help: 'Article, note…' }],
          [{ k: 'submitted_on', label: 'Submitted on', type: 'date' }, { k: 'processing_estimate', label: 'Expected processing time' }],
          [{ k: 'fee_amount', label: 'Fee', type: 'number', step: '0.01' }, { k: 'fee_currency', label: 'Currency (ISO, e.g. USD)' }],
          { type: 'heading', label: 'Status and decision' },
          [{ k: 'review_status', label: 'Status', type: 'select', options: ACADEMIC }, { k: 'revision_deadline', label: 'Revision deadline', type: 'date' }, { k: 'decision_date', label: 'Decision date', type: 'date' }],
          [{ k: 'published_url', label: 'Published URL', type: 'url' }, { k: 'doi', label: 'DOI' }],
          { k: 'certificate_asset_id', label: 'Certificate or acceptance letter', type: 'asset', ...PRIVATE },
          { k: 'notes', label: 'Notes', type: 'textarea' }]),
        h('button', { class: 'btn', type: 'button', onclick: async () => {
          const r = c.row;
          if (!(await confirmBox('Copy status to the paper?', `Set the paper's private academic status to "${r.review_status.replace(/_/g, ' ')}". The public status text changes only if you edit it and publish.`, { ok: 'Copy' }))) return;
          const { error } = await sb.from('research_papers').update({ academic_status: r.review_status }).eq('id', r.paper_id); if (error) return fail(error); toast('Paper status updated', 'ok');
        } }, 'Copy this status to the paper')] },
      { id: 'corr', label: 'Correspondence', render: async () => [await childList({ table: 'submission_correspondence', fk: 'submission_id', fkValue: id, label: 'Correspondence log', orderBy: 'occurred_on',
        title: (r) => `${r.occurred_on || '—'} · ${r.direction} · ${r.subject || ''}`, defaults: () => ({ occurred_on: new Date().toISOString().slice(0, 10) }),
        fields: [[{ k: 'occurred_on', label: 'Date', type: 'date' }, { k: 'direction', label: 'Direction', type: 'select', options: [['outgoing', 'I sent'], ['incoming', 'I received']] }],
          { k: 'subject', label: 'Subject' }, { k: 'summary', label: 'Summary', type: 'textarea' }, { k: 'attachment_asset_id', label: 'Attachment', type: 'asset', ...PRIVATE }] })] },
    ],
    afterSave: async (r) => {
      if (r.journal_id && !r.journal_name) {
        const j = journals.find((x) => x.id === r.journal_id);
        if (j) { ctx?.set('journal_name', j.name); if (!r.journal_url && j.url) ctx?.set('journal_url', j.url); if (!r.submission_portal && j.submission_portal) ctx?.set('submission_portal', j.submission_portal); ctx?.reload(); }
      }
    },
  });
}

// ------------------------------------------------------------------ refutations
export async function createRefutation() {
  const title = await promptBox('New refutation', 'Title'); if (!title) return;
  const { data, error } = await sb.from('refutations').insert({ title, slug: slugify(title), position: 0 }).select('id').single();
  if (error) return fail(error);
  toast('Private draft created', 'ok'); go('/admin/refutations/' + data.id);
}

export async function refutations(root) {
  root.append(pageHead('Refutations', 'Counterexamples', h('button', { class: 'btn', type: 'button', onclick: areasModal }, 'Areas'),
    h('button', { class: 'btn', type: 'button', onclick: importModal }, 'Import…'), h('button', { class: 'btn primary', type: 'button', onclick: createRefutation }, '+ New refutation')));
  const [{ data, error }, { data: areas }] = await Promise.all([
    sb.from('refutations').select('id, title, slug, publication_state, verification_status, author_contact_status, scope_of_refutation, area_id, featured, display_date, source_reference, updated_at').order('position'),
    sb.from('mathematical_areas').select('id, name').order('position')]);
  if (error) return fail(error);
  const areaName = Object.fromEntries(areas.map((a) => [a.id, a.name]));
  const fState = h('select', { 'aria-label': 'Visibility' }, h('option', { value: '' }, 'All visibility'), ['draft', 'private', 'unlisted', 'published', 'archived'].map((s) => h('option', { value: s }, s)));
  const fVer = h('select', { 'aria-label': 'Verification' }, h('option', { value: '' }, 'All verification'), VERIF.map(([v, l]) => h('option', { value: v }, l)));
  const fArea = h('select', { 'aria-label': 'Area' }, h('option', { value: '' }, 'All areas'), areas.map((a) => h('option', { value: a.id }, a.name)));
  const fText = h('input', { type: 'search', placeholder: 'Filter by title or source', 'aria-label': 'Filter' });
  const list = h('div', { class: 'list' });
  const paint = () => {
    clear(list);
    const t = fText.value.toLowerCase();
    const rows = data.filter((r) => (!fState.value || r.publication_state === fState.value) && (!fVer.value || r.verification_status === fVer.value)
      && (!fArea.value || r.area_id === fArea.value) && (!t || (r.title + ' ' + (r.source_reference || '')).toLowerCase().includes(t)));
    const filtered = rows.length !== data.length;
    for (const r of rows) {
      const it = h('div', { class: 'item', draggable: filtered ? null : 'true', dataset: { id: r.id } }, filtered ? null : h('span', { class: 'handle' }, '⋮⋮'),
        h('div', { class: 'grow' }, h('a', { class: 'title', href: '/admin/refutations/' + r.id, style: { display: 'block' } }, r.title),
          h('div', { class: 'lbl' }, `${areaName[r.area_id] || 'no area'} · ${r.display_date || ''} · verification: ${r.verification_status.replace(/_/g, ' ')} · author: ${r.author_contact_status.replace(/_/g, ' ')}`)),
        r.scope_of_refutation === 'unclassified' ? h('span', { class: 'pill warn' }, 'scope?') : null, statePill(r.publication_state));
      if (!filtered) dragWire(it, list, async (ids) => { const { error } = await sb.rpc('reorder', { p_type: 'refutation', p_ids: ids }); if (error) fail(error); else toast('Order saved', 'ok'); });
      list.append(it);
    }
    if (!rows.length) list.append(h('p', { class: 'empty' }, 'No refutations match.'));
  };
  for (const x of [fState, fVer, fArea]) x.onchange = paint;
  fText.oninput = debounce(paint, 150);
  root.append(h('div', { class: 'row', style: { marginBottom: '12px' } }, fText, fState, fVer, fArea),
    h('p', { class: 'mute' }, `${data.length} in total, ${data.filter((r) => r.publication_state === 'published').length} public. Clear the filters to drag and reorder.`), list);
  paint();
}

const CHECKS = [['source_recorded', 'The original source (paper, page, number) is recorded'], ['statement_recorded', 'The exact statement of the conjecture is recorded'],
  ['counterexample_recorded', 'The counterexample or witness is recorded'], ['scope_identified', 'The scope is identified (what exactly is false)'],
  ['verification_reviewed', 'I reviewed the verification records'], ['author_contact_recorded', 'Author contact is recorded (or I will give an override reason)'],
  ['pdf_selected', 'The public PDF is chosen (or no PDF on purpose)'], ['description_reviewed', 'I re-read the public description']];

export async function refutationEditor(root, id) {
  const { data: areas } = await sb.from('mathematical_areas').select('id, name').order('position');
  await recordEditor(root, {
    table: 'refutations', type: 'refutation', id, kicker: 'Refutation', publish: true, title: (r) => r.title,
    tabs: [
      { id: 'conj', label: 'Conjecture & source', render: (c) => c.fields([
        [{ k: 'title', label: 'Title' }, { k: 'slug', label: 'Slug', type: 'slug', help: 'Used as #anchor on /refutations' }],
        [{ k: 'conjecture_name', label: 'Conjecture (as shown)' }, { k: 'conjecture_number', label: 'Number in the source' }],
        { k: 'conjecture_statement', label: 'Exact statement', type: 'math' },
        [{ k: 'source_title', label: 'Source title' }, { k: 'source_authors', label: 'Source authors' }],
        { k: 'source_reference', label: 'Reference (journal, volume, arXiv…)' },
        [{ k: 'source_url', label: 'Source URL', type: 'url' }, { k: 'arxiv_id', label: 'arXiv id' }, { k: 'doi', label: 'DOI' }],
        [{ k: 'area_id', label: 'Area', type: 'select', nullable: true, options: areas.map((a) => [a.id, a.name]) }, { k: 'subfield', label: 'Subfield' }, { k: 'featured', label: 'Featured', type: 'bool' }]]) },
      { id: 'cx', label: 'Counterexample', render: (c) => c.fields([
        { k: 'witness', label: 'Witness (one line, shown on the card)', type: 'math' },
        { k: 'summary', label: 'Summary (public)', type: 'math' },
        { k: 'counterexample', label: 'Counterexample in full', type: 'longmath' },
        { k: 'proof', label: 'Proof / argument', type: 'longmath' },
        [{ k: 'scope_of_refutation', label: 'Scope', type: 'select', options: SCOPE }, { k: 'display_date', label: 'Date as shown' }],
        [{ k: 'date_discovered', label: 'Discovered on', type: 'date' }, { k: 'written_on', label: 'Written on', type: 'date' }],
        { k: 'correction_notice', label: 'Correction notice (public, if you corrected this note)', type: 'textarea' }]) },
      { id: 'verif', label: 'Verification', render: async (c) => [
        ...c.fields([{ type: 'note', label: 'Record only checks that really happened. Nothing here is filled in automatically.', warn: true },
          { k: 'verification_status', label: 'Overall verification status', type: 'select', options: VERIF }]),
        await childList({ table: 'refutation_verifications', fk: 'refutation_id', fkValue: id, label: 'Verification records', title: (r) => `${r.verification_method} · ${r.status}`, sub: (r) => r.verified_at ? fmtDate(r.verified_at) : '',
          defaults: { verification_method: 'computational' },
          fields: [[{ k: 'verification_method', label: 'Method', type: 'select', options: opt(['mathematical', 'computational', 'manual', 'independent']) },
            { k: 'status', label: 'Result', type: 'select', options: opt(['pending', 'passed', 'failed', 'inconclusive']) }, { k: 'verified_by', label: 'Checked by' }],
          [{ k: 'exact_arithmetic_used', label: 'Exact arithmetic used', type: 'bool' }, { k: 'independent_check', label: 'Independent check', type: 'bool' }],
          [{ k: 'repository_url', label: 'Code repository', type: 'url' }, { k: 'git_commit_sha', label: 'Git commit' }],
          { k: 'reproduction_command', label: 'Command to reproduce', type: 'textarea' }, { k: 'exact_values', label: 'Exact values', type: 'math' },
          { k: 'verification_code_asset_id', label: 'Code file', type: 'asset', ...PRIVATE }, { k: 'verification_output_asset_id', label: 'Output file', type: 'asset', ...PRIVATE },
          { k: 'verification_notes', label: 'Notes', type: 'textarea' }] })] },
      { id: 'contact', label: 'Author contact', render: async (c) => [
        ...c.fields([{ type: 'note', label: 'This workspace never contacts anyone. Record contact that you made yourself.', warn: true },
          { k: 'author_contact_status', label: 'Overall contact status', type: 'select', options: CONTACT }]),
        c.row.owner_override_note ? h('p', { class: 'warnbox' }, 'Publish override on record: ' + c.row.owner_override_note) : null,
        await childList({ table: 'refutation_correspondence', fk: 'refutation_id', fkValue: id, label: 'Contact log (private)', title: (r) => `${r.author_name || 'Author'} · ${r.status.replace(/_/g, ' ')}`, sub: (r) => r.contacted_on || '',
          defaults: { status: 'contact_prepared' },
          fields: [[{ k: 'author_name', label: 'Author' }, { k: 'author_email', label: 'Email' }],
            [{ k: 'contacted_on', label: 'Contacted on', type: 'date' }, { k: 'method', label: 'Method' }, { k: 'status', label: 'Status', type: 'select', options: CONTACT }],
            { k: 'subject', label: 'Subject' }, { k: 'notes', label: 'What I sent', type: 'textarea' },
            [{ k: 'reply_on', label: 'Reply on', type: 'date' }], { k: 'reply_summary', label: 'Reply summary', type: 'textarea' }] })] },
      { id: 'pdf', label: 'PDF', render: async (c) => [
        ...c.fields([{ k: 'working_pdf_asset_id', label: 'Working PDF (private)', type: 'asset', assetTypes: ['pdf'] },
          { k: 'public_pdf_asset_id', label: 'Public PDF (shown on the website after you publish)', type: 'asset', assetTypes: ['pdf'], visibility: 'public' }]),
        h('button', { class: 'btn', type: 'button', onclick: async () => {
          const r = c.row; if (!r.working_pdf_asset_id) return toast('Choose a working PDF first', 'err');
          const { data: a } = await sb.from('media_assets').select('*').eq('id', r.working_pdf_asset_id).single();
          if (a.visibility === 'public') { c.set('public_pdf_asset_id', a.id); return c.reload(); }
          if (!(await confirmBox('Make a public copy of the working PDF?', 'A copy goes into the public documents bucket and is set as the public PDF. It becomes downloadable only when you publish this refutation.', { ok: 'Copy' }))) return;
          try { const p = await makePublicCopy(a, 'public-documents'); c.set('public_pdf_asset_id', p.id); await c.save(); c.reload(); toast('Public copy ready', 'ok'); } catch (e) { fail(e); }
        } }, 'Use the working PDF as the public PDF')] },
      { id: 'check', label: 'Publish checklist', render: (c) => {
        const cl = { ...(c.row.publish_checklist || {}) };
        return [h('p', { class: 'mute' }, 'Publishing needs every box ticked, a recorded source and counterexample, and a scope other than "not classified".'),
          ...CHECKS.map(([k, l]) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!cl[k], onchange: (e) => { cl[k] = e.target.checked; c.set('publish_checklist', { ...cl }); } }), h('span', {}, l)))];
      } },
      { id: 'preview', label: 'Preview', render: (c) => [h('div', { class: 'panel' }, h('p', { class: 'lbl' }, c.row.conjecture_name || ''), h('h2', {}, c.row.title),
        h('p', { class: 'mute' }, c.row.source_reference || ''), h('p', {}, h('b', {}, 'Witness: ')), mathPreview(c.row.witness || ''), mathPreview(c.row.summary || ''),
        h('p', { class: 'mute' }, 'Math renders where you wrote $…$. Text without $ shows as plain text.'))] },
    ],
  });
}

function areasModal() {
  const list = h('div', { class: 'list' });
  modal('Mathematical areas', h('div', {}, list, h('button', { class: 'btn', type: 'button', style: { marginTop: '12px' }, onclick: async () => {
    const name = await promptBox('New area', 'Name'); if (!name) return;
    const { count } = await sb.from('mathematical_areas').select('id', { count: 'exact', head: true });
    const { error } = await sb.from('mathematical_areas').insert({ name, slug: slugify(name), position: count || 0 }); if (error) return fail(error); load();
  } }, '+ Add area')), { wide: true });
  const load = async () => {
    const { data } = await sb.from('mathematical_areas').select('*').order('position');
    clear(list);
    for (const a of data) {
      const it = h('div', { class: 'item', draggable: 'true', dataset: { id: a.id } }, h('span', { class: 'handle' }, '⋮⋮'),
        h('input', { type: 'text', value: a.name, 'aria-label': 'Name', onchange: async (e) => { const { error } = await sb.from('mathematical_areas').update({ name: e.target.value }).eq('id', a.id); if (error) fail(error); else toast('Saved. Republish the refutations in this area to update their pages.', 'ok'); } }),
        h('label', { class: 'check', style: { margin: 0 } }, h('input', { type: 'checkbox', checked: a.is_visible, onchange: async (e) => { const { error } = await sb.from('mathematical_areas').update({ is_visible: e.target.checked }).eq('id', a.id); if (error) fail(error); } }), 'visible'));
      dragWire(it, list, async (ids) => { const { error } = await sb.rpc('reorder', { p_type: 'area', p_ids: ids }); if (error) fail(error); });
      list.append(it);
    }
  };
  load();
}

// Structured import: JSON in the old research.json shape (or an array of refutation fields). Creates private drafts only.
function importModal() {
  const ta = h('textarea', { class: 'tall', placeholder: '[{"slug": "...", "title": "...", "conjecture": "...", "source": "...", "ref": "...", "url": "...", "area": "...", "witness": "...", "date": "...", "summary": "..."}]' });
  const out = h('div');
  let parsed = [];
  const m = modal('Import refutations', h('div', {}, h('p', { class: 'mute' }, 'Paste JSON: an array of refutations, or an object with a "refutations" array (the old research.json format). Imports become private drafts. Existing slugs are skipped. Nothing is published.'),
    ta, h('div', { class: 'row', style: { margin: '12px 0' } }, h('button', { class: 'btn', type: 'button', onclick: async () => {
      try {
        const j = JSON.parse(ta.value); const arr = Array.isArray(j) ? j : j.refutations;
        if (!Array.isArray(arr)) throw new Error('No array of refutations found');
        const { data: areas } = await sb.from('mathematical_areas').select('id, name');
        const { data: existing } = await sb.from('refutations').select('slug');
        const have = new Set(existing.map((x) => x.slug));
        parsed = arr.map((x) => ({
          slug: slugify(x.slug || x.title), title: String(x.title || '').trim(), conjecture_name: x.conjecture || x.conjecture_name || '',
          source_title: x.source || x.source_title || '', source_reference: x.ref || x.source_reference || '', source_url: x.url || x.source_url || '',
          area_id: areas.find((a) => a.name.toLowerCase() === String(x.area || '').toLowerCase())?.id || null, witness: x.witness || '', summary: x.summary || '',
          display_date: x.date || x.display_date || '', written_on: /^\d{4}-\d{2}-\d{2}$/.test(x.date || '') ? x.date : null,
          conjecture_statement: x.conjecture_statement || '', counterexample: x.counterexample || '', proof: x.proof || '',
          _skip: !x.title ? 'no title' : have.has(slugify(x.slug || x.title)) ? 'slug exists' : null, _area: x.area || '',
        }));
        clear(out).append(h('table', { class: 't' }, h('thead', {}, h('tr', {}, ['Title', 'Slug', 'Area', 'Result'].map((x) => h('th', {}, x)))),
          h('tbody', {}, parsed.map((p) => h('tr', {}, h('td', {}, p.title), h('td', {}, p.slug), h('td', {}, p.area_id ? p._area : (p._area ? p._area + ' (not found: left empty)' : '—')), h('td', {}, p._skip || 'will import'))))));
      } catch (e) { clear(out).append(h('p', { class: 'warnbox' }, 'Cannot read this JSON: ' + e.message)); parsed = []; }
    } }, 'Preview'), h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      const rows = parsed.filter((p) => !p._skip).map(({ _skip, _area, ...r }) => ({ ...r, position: 999 }));
      if (!rows.length) return toast('Nothing to import. Preview first.', 'err');
      const { error } = await sb.from('refutations').insert(rows);
      if (error) return fail(error, 'import');
      toast(`Imported ${rows.length} private draft(s)`, 'ok'); m.close(); go('/admin/refutations');
    } }, 'Import as drafts')), out), { wide: true });
}

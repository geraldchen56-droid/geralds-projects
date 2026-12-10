#!/usr/bin/env python3
"""Build the content-migration bundle from the original repository files.

Reads projects.json, research.json, media/sources.json, index.html and the
files in media/, covers/ and papers/notes/ exactly as committed, and writes
supabase/seed/content-bundle.json. Nothing is rewritten or recalculated: text
is copied verbatim; files get a SHA-256, a size and (images/videos) dimensions.

Usage:  python3 scripts/migrate-content/build_bundle.py <repo-root> <source-sha>
The edge function supabase/functions/migrate-content imports the bundle.
"""
import hashlib, html, json, os, re, subprocess, sys

root, source_sha = sys.argv[1], sys.argv[2]
P = lambda *a: os.path.join(root, *a)

def git_show(path):
    # read the file as it is at the source commit, not the working tree
    return subprocess.run(['git', '-C', root, 'show', f'{source_sha}:{path}'], check=True, capture_output=True).stdout

def load(path):
    return json.loads(git_show(path).decode('utf-8'))

projects_json = load('projects.json')
research_json = load('research.json')
sources = load('media/sources.json')
index_html = git_show('index.html').decode('utf-8')

def text_of(fragment):
    """HTML fragment -> plain text, keeping <em> as *x* (the site's only inline style)."""
    s = re.sub(r'<em>(.*?)</em>', r'*\1*', fragment, flags=re.S)
    s = re.sub(r'<[^>]+>', '', s)
    return html.unescape(re.sub(r'\s+', ' ', s)).strip()

def grab(pattern, label):
    m = re.search(pattern, index_html, flags=re.S)
    if not m:
        raise SystemExit(f'Could not find {label} in index.html')
    return text_of(m.group(1))

def file_info(path, kind):
    data = git_show(path)
    info = {'object_path': '/' + path, 'size_bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest(),
            'original_filename': os.path.basename(path)}
    tmp = '/tmp/_bundle_probe' + os.path.splitext(path)[1]
    with open(tmp, 'wb') as f:
        f.write(data)
    if kind == 'image':
        from PIL import Image
        with Image.open(tmp) as im:
            info['width'], info['height'] = im.size
    elif kind == 'video':
        out = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                              'stream=width,height:format=duration', '-of', 'json', tmp],
                             check=True, capture_output=True, text=True).stdout
        j = json.loads(out)
        st = j['streams'][0]
        info['width'], info['height'] = st['width'], st['height']
        info['duration_seconds'] = round(float(j['format']['duration']), 3)
    return info

report = {'source_sha': source_sha, 'missing_files': [], 'warnings': []}

# ---------------------------------------------------------------- projects
categories = []
slug_pos = {}
for ci, s in enumerate(projects_json['sections']):
    categories.append({'slug': s['id'], 'name': s['title'], 'description': s.get('note', ''), 'position': ci})
    for pi, slug in enumerate(s['projects']):
        slug_pos[slug] = (s['id'], pi)

assets = []
projects = []
unplaced = 0
for idx, p in enumerate(projects_json['projects']):
    slug = p['slug']
    cat, pos = slug_pos.get(slug, (None, 1000 + idx))
    if cat is None:
        unplaced += 1
    media = {}
    for key, path, kind, mime in (('poster', f'media/{slug}.jpg', 'image', 'image/jpeg'),
                                  ('video', f'media/{slug}.mp4', 'video', 'video/mp4'),
                                  ('wide', f'covers/{slug}-wide.jpg', 'image', 'image/jpeg')):
        try:
            info = file_info(path, kind)
        except subprocess.CalledProcessError:
            report['missing_files'].append(path)
            continue
        a = dict(info, storage_bucket='static', asset_type=kind, mime_type=mime, visibility='public',
                 display_name={'poster': f'{p["name"]} poster', 'video': f'{p["name"]} cover clip',
                               'wide': f'{p["name"]} wide screenshot'}[key],
                 alt_text='' if key != 'wide' else f'{p["name"]} at full width')
        if key == 'video' and slug in sources:
            a.update(credit='Mixkit', source_url=sources[slug], license='Mixkit free stock video licence')
        assets.append(a)
        media[key] = a['object_path']
    projects.append({
        'slug': slug, 'name': p['name'], 'display_title': p.get('title', ''), 'project_kind': p.get('kind', ''),
        'year': p.get('year', ''), 'live_url': p.get('url', ''), 'github_url': p.get('code', ''),
        'why_i_built_it': p.get('why', ''), 'what_it_does': p.get('what', ''),
        'development_status': 'in_progress' if p.get('status') == 'In progress' else 'unspecified',
        'status_label': '' if p.get('status') in (None, '', 'In progress') else p['status'],
        'featured': bool(p.get('featured')), 'category': cat, 'position': pos,
        # README: "hidden": true keeps the page working by direct link -> unlisted
        'publication_state': 'unlisted' if p.get('hidden') else 'published',
        'video_credit': 'Mixkit' if slug in sources else '',
        'media': media})

# ---------------------------------------------------------------- research
papers = []
explainers = []
for i, p in enumerate(research_json['papers']):
    links = []
    for k, (label, url) in enumerate(p.get('links', [])):
        lt = 'explainer' if 'explainer' in label.lower() else 'code' if label.lower() == 'code' else 'custom'
        links.append({'label': label, 'url': url, 'link_type': lt, 'position': k})
    status = p.get('status', '')
    papers.append({
        'slug': p['slug'], 'title': p['title'], 'short_title': p.get('short', ''), 'abstract': p.get('abstract', ''),
        'research_field': p.get('field', ''), 'year': p.get('year', ''),
        # only an exact label match is mapped; nothing is inferred from venue names
        'academic_status': 'working_paper' if status == 'Working paper' else 'idea',
        'status_display': status, 'target_venue': p.get('venue', ''), 'featured': bool(p.get('featured')),
        'position': i, 'public_explainer_url': p.get('explainer', ''),
        'repository_url': next((l['url'] for l in links if l['link_type'] == 'code'), ''),
        'pdf': p.get('pdf', ''),
        'publication_state': 'published',
        'metrics': [{'display_value': n[0], 'label': n[1], 'position': k} for k, n in enumerate(p.get('numbers', []))],
        'links': links})
    if status not in ('Working paper',):
        report['warnings'].append(f'Paper {p["slug"]}: status "{status}" stored as display text; academic_status needs review')
    if p.get('pdf'):
        report['warnings'].append(f'Paper {p["slug"]} has a public PDF path {p["pdf"]}; register it manually')
    ex = p.get('explainer')
    if ex:
        external = ex.startswith('http')
        explainers.append({'slug': p['slug'] + '-explainer', 'title': 'Interactive explainer: ' + p.get('short', p['title']),
                           'url': ex, 'is_external': external,
                           'static_directory': '' if external else ex.strip('/'),
                           'paper': p['slug'], 'project': 'root-t' if 'root-t.vercel.app' in ex else None,
                           'position': len(explainers)})

areas = []
seen = {}
refutations = []
for i, r in enumerate(research_json['refutations']):
    if r['area'] not in seen:
        seen[r['area']] = len(areas)
        areas.append({'slug': re.sub(r'[^a-z0-9]+', '-', r['area'].lower()).strip('-'), 'name': r['area'], 'position': len(areas)})
    hidden = bool(r.get('hidden'))
    pdf_path = r.get('pdf', '').lstrip('/')
    pdf = None
    if pdf_path:
        try:
            info = file_info(pdf_path, 'pdf')
            pdf = dict(info, asset_type='pdf', mime_type='application/pdf',
                       display_name=r['title'] + ' (note PDF)')
            if hidden:
                # a hidden note's PDF goes to private storage, never the public site
                pdf.update(storage_bucket='private-drafts', visibility='private', repo_path=pdf_path)
            else:
                pdf.update(storage_bucket='static', visibility='public')
        except subprocess.CalledProcessError:
            report['missing_files'].append(pdf_path)
    m = re.search(r'arXiv:\s*([0-9]{4}\.[0-9]{4,5}(v[0-9]+)?)', r.get('ref', '') + ' ' + r.get('url', ''))
    if not m:
        m = re.search(r'arxiv\.org/abs/([0-9]{4}\.[0-9]{4,5}(v[0-9]+)?)', r.get('url', ''))
    refutations.append({
        'slug': r['slug'], 'title': r['title'], 'conjecture_name': r.get('conjecture', ''),
        'source_title': r.get('source', ''), 'source_reference': r.get('ref', ''), 'source_url': r.get('url', ''),
        'arxiv_id': m.group(1) if m else '', 'area': r['area'], 'witness': r.get('witness', ''),
        'written_on': r.get('date') or None, 'summary': r.get('summary', ''), 'featured': bool(r.get('featured')),
        'position': i, 'publication_state': 'draft' if hidden else 'published', 'pdf': pdf})

# ---------------------------------------------------------------- site & profile (verbatim from index.html)
title = grab(r'<title>(.*?)</title>', 'title')
desc = html.unescape(re.search(r'<meta name="description" content="(.*?)">', index_html).group(1))
headline = grab(r'<section class="intro-top">.*?<h1[^>]*>(.*?)</h1>', 'headline')
intro_label = grab(r'<section class="intro-top">\s*<p[^>]*>(.*?)</p>', 'intro label')
about_lead = grab(r'<p class="lead rv">(.*?)</p>', 'about lead')
cols = re.search(r'<div class="cols rv"[^>]*>(.*?)</section>', index_html, flags=re.S).group(1)
paras = [text_of(x) for x in re.findall(r'<p[^>]*>(.*?)</p>', cols, flags=re.S)]
if len(paras) != 4:
    raise SystemExit(f'Expected 4 about paragraphs, found {len(paras)}')
ps = grab(r'<p class="ps">(.*?)</p>', 'footer PS')
copyright_ = grab(r'<div class="bot lbl"><span>(.*?)</span>', 'copyright')

settings = {
    'site_title': title, 'meta_description': desc, 'home_headline': headline, 'home_intro_label': intro_label,
    'home_layout': projects_json['settings'].get('homeLayout', 'sections'),
    'cards_per_row': projects_json['settings'].get('cardsPerRow', 4),
    'outline': projects_json['settings'].get('outline', True),
    'show_kind': projects_json['settings'].get('showKind', True),
    'featured_papers_count': sum(1 for p in research_json['papers'] if p.get('featured')),
    'featured_refutations_count': 5,      # site.js shows the first 5 visible notes on the home page
    'social_description': desc,
    'nav_links': [{'label': 'Research', 'url': '/research'}, {'label': 'Refutations', 'url': '/refutations'},
                  {'label': 'Projects', 'url': '/projects'}, {'label': 'About', 'url': '/#about'},
                  {'label': 'GitHub ↗', 'url': 'https://github.com/geraldchen56-droid', 'external': True}]}
profile = {
    'display_name': 'Gerald Chen', 'subtitle': 'IB Diploma student', 'location_label': 'Shanghai',
    'timezone': 'Asia/Shanghai', 'short_intro': about_lead, 'biography': '\n\n'.join(paras[0:2]),
    'ai_disclosure': paras[2], 'privacy_note': paras[3],
    'contact_email': re.search(r'mailto:([^"]+)"', index_html).group(1),
    'github_url': 'https://github.com/geraldchen56-droid', 'footer_text': ps, 'copyright_text': copyright_}

redirects = []
vercel = json.loads(git_show('vercel.json'))
for r in vercel.get('redirects', []):
    redirects.append({'old_path': r['source'], 'destination_path': r['destination'],
                      'redirect_type': 308 if r.get('permanent') else 307})

journals = sorted({re.sub(r'^Prepared for (the )?', '', p['venue']).strip() for p in research_json['papers'] if p.get('venue')})

expected = {'categories': len(projects_json['sections']), 'projects': len(projects_json['projects']),
            'papers': len(research_json['papers']), 'refutations': len(research_json['refutations']),
            'refutations_hidden': sum(1 for r in research_json['refutations'] if r.get('hidden')),
            'metrics': sum(len(p.get('numbers', [])) for p in research_json['papers']),
            'paper_links': sum(len(p.get('links', [])) for p in research_json['papers']),
            'areas': len(areas), 'explainers': len(explainers), 'redirects': len(redirects),
            'static_assets': sum(1 for a in assets) + sum(1 for r in refutations if r['pdf'] and r['pdf']['storage_bucket'] == 'static'),
            'private_pdfs': sum(1 for r in refutations if r['pdf'] and r['pdf']['storage_bucket'] != 'static')}
report['unplaced_projects'] = unplaced

bundle = {'source_sha': source_sha, 'expected': expected, 'report': report, 'categories': categories,
          'projects': projects, 'assets': assets, 'papers': papers, 'areas': areas, 'refutations': refutations,
          'explainers': explainers, 'redirects': redirects, 'journals': journals, 'settings': settings, 'profile': profile}
os.makedirs(P('supabase', 'seed'), exist_ok=True)
with open(P('supabase', 'seed', 'content-bundle.json'), 'w', encoding='utf-8') as f:
    json.dump(bundle, f, ensure_ascii=False, indent=1)
print(json.dumps({'expected': expected, 'report': report}, ensure_ascii=False, indent=1))

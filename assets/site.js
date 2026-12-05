/* Gerald Chen — shared behaviour for every page.
   Data: /projects.json (projects) and /research.json (papers + refutations). */
(function () {
  var root = document.documentElement;
  var body = document.body;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var canHover = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var UTM = 'utm_source=geralds-projects';

  function withUtm(u) {
    if (!/^https?:/.test(u)) return u;
    var h = '', i = u.indexOf('#');
    if (i > -1) { h = u.slice(i); u = u.slice(0, i); }
    return u + (u.indexOf('?') > -1 ? '&' : '?') + UTM + h;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hostOf(u) { try { return new URL(u).host; } catch (e) { return u; } }
  function $(id) { return document.getElementById(id); }
  function ext(u) { return /^https?:/.test(u); }
  function fmtDate(s) {
    var m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var p = String(s || '').split('-');
    return p.length === 3 ? parseInt(p[2], 10) + ' ' + m[parseInt(p[1], 10) - 1] + ' ' + p[0] : s;
  }

  /* ---------- theme ---------- */
  var meta = document.querySelector('meta[name="theme-color"]');
  function paintTheme() {
    var light = root.getAttribute('data-theme') === 'light';
    var b = $('theme');
    if (b) {
      b.setAttribute('aria-pressed', light ? 'true' : 'false');
      b.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
    }
    if (meta) meta.setAttribute('content', light ? '#EDE6D6' : '#0F0E0A');
  }
  if ($('theme')) $('theme').addEventListener('click', function () {
    var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('gp-theme', next); } catch (e) {}
    paintTheme();
  });
  paintTheme();

  /* ---------- mobile menu ---------- */
  var mb = document.querySelector('.menu-btn');
  if (mb) mb.addEventListener('click', function () {
    var open = body.classList.toggle('menu-open');
    mb.setAttribute('aria-expanded', open ? 'true' : 'false');
    mb.textContent = open ? 'Close' : 'Menu';
  });

  /* ---------- Shanghai clock ---------- */
  var clock = $('clock');
  function tick() {
    if (!clock) return;
    var parts = {};
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false })
        .formatToParts(new Date()).forEach(function (p) { parts[p.type] = p.value; });
    } catch (e) {
      var d = new Date(Date.now() + 8 * 3600e3);
      parts.hour = pad(d.getUTCHours()); parts.minute = pad(d.getUTCMinutes());
    }
    clock.innerHTML = esc(parts.hour) + '<span class="sep">:</span>' + esc(parts.minute);
  }
  tick(); setInterval(tick, 15000);

  /* ---------- cursor ---------- */
  var cur = null, cx = -100, cy = -100, tx = -100, ty = -100;
  if (canHover && !reduce) {
    cur = document.createElement('div');
    cur.className = 'cursor'; cur.setAttribute('aria-hidden', 'true');
    cur.innerHTML = '<i></i><span></span>';
    body.appendChild(cur);
    window.addEventListener('pointermove', function (e) { tx = e.clientX; ty = e.clientY; }, { passive: true });
    (function loop() {
      cx += (tx - cx) * 0.22; cy += (ty - cy) * 0.22;
      cur.style.transform = 'translate(' + cx + 'px,' + cy + 'px)';
      requestAnimationFrame(loop);
    })();
    document.addEventListener('pointerover', function (e) {
      var a = e.target.closest && e.target.closest('a, button, [data-cursor]');
      cur.classList.toggle('big', !!a);
      cur.querySelector('span').textContent = a ? (a.getAttribute('data-cursor') || '') : '';
    });
  }

  /* ---------- reveal on scroll ---------- */
  var io = ('IntersectionObserver' in window) ? new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -8% 0px' }) : null;
  function watch(scope) {
    Array.prototype.forEach.call((scope || document).querySelectorAll('.rv:not(.in)'), function (el) {
      if (io && !reduce) io.observe(el); else el.classList.add('in');
    });
  }

  /* ---------- project media (poster + clip on hover) ---------- */
  function mediaHtml(p, loading, autoplay, cls) {
    return '<figure class="media' + (cls ? ' ' + cls : '') + '">' +
      '<img src="/media/' + esc(p.slug) + '.jpg" alt="" width="864" height="1080" loading="' + loading + '" draggable="false">' +
      (reduce ? '' : '<video muted loop playsinline preload="' + (autoplay ? 'auto' : 'none') + '" poster="/media/' + esc(p.slug) + '.jpg" aria-hidden="true"' + (autoplay ? ' autoplay' : '') + '><source src="/media/' + esc(p.slug) + '.mp4" type="video/mp4"></video>') +
      '</figure>';
  }
  function play(fig) {
    var v = fig && fig.querySelector('video'); if (!v) return;
    var pr = v.play();
    if (pr && pr.then) pr.then(function () { fig.classList.add('playing'); }).catch(function () {});
    else fig.classList.add('playing');
  }
  function stop(fig) {
    var v = fig && fig.querySelector('video'); if (!v) return;
    fig.classList.remove('playing'); v.pause();
  }
  function wireHover(scope) {
    if (reduce) return;
    var cards = scope.querySelectorAll('.card');
    if (canHover) {
      Array.prototype.forEach.call(cards, function (c) {
        var fig = c.querySelector('.media');
        c.addEventListener('pointerenter', function () { play(fig); });
        c.addEventListener('pointerleave', function () { stop(fig); });
      });
    } else if ('IntersectionObserver' in window) {
      var vio = new IntersectionObserver(function (es) {
        es.forEach(function (e) { var f = e.target.querySelector('.media'); if (e.isIntersecting && e.intersectionRatio > .6) play(f); else stop(f); });
      }, { threshold: [0, .6, 1] });
      Array.prototype.forEach.call(cards, function (c) { vio.observe(c); });
    }
  }

  /* ---------- accordion rows ---------- */
  function wireRows(scope) {
    Array.prototype.forEach.call(scope.querySelectorAll('.row-item'), function (it) {
      var b = it.querySelector('.row-btn');
      b.addEventListener('click', function () {
        var open = it.classList.toggle('open');
        b.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    });
    if (location.hash) {
      var t = document.getElementById(location.hash.slice(1));
      if (t && t.classList.contains('row-item')) {
        t.classList.add('open'); t.querySelector('.row-btn').setAttribute('aria-expanded', 'true');
        setTimeout(function () { t.scrollIntoView({ block: 'center' }); }, 300);
      }
    }
  }

  /* ---------- renderers ---------- */
  function paperRow(p, i) {
    var acts = '';
    if (p.pdf) acts += '<a class="pill solid" href="' + esc(p.pdf) + '" target="_blank" rel="noopener" data-cursor="Read">Read PDF <span aria-hidden="true">↗</span></a>';
    (p.links || []).forEach(function (l, k) {
      acts += '<a class="pill' + (k === 0 && !p.pdf ? ' solid' : '') + '"' + (k === 0 ? ' data-cursor="Explore"' : '') + ' href="' + esc(withUtm(l[1])) + '"' + (ext(l[1]) ? ' target="_blank" rel="noopener"' : '') + '>' + esc(l[0]) + ' <span aria-hidden="true">' + (ext(l[1]) ? '↗' : '→') + '</span></a>';
    });
    return '<article class="row-item rv" id="' + esc(p.slug) + '" style="--d:' + (i % 4) + '">' +
      '<button class="row-btn" type="button" aria-expanded="false" aria-controls="b-' + esc(p.slug) + '" data-cursor="Open">' +
        '<span class="n lbl">' + pad(i + 1) + '</span>' +
        '<span class="t">' + esc(p.title) + '</span>' +
        '<span class="m lbl">' + esc(p.field) + '</span>' +
        '<span class="w">' + esc(p.status) + ' · ' + esc(p.year) + '</span>' +
        '<span class="x" aria-hidden="true"></span>' +
      '</button>' +
      '<div class="row-body" id="b-' + esc(p.slug) + '"><div><div class="row-inner">' +
        '<p class="abs">' + esc(p.abstract) + '</p>' +
        '<div class="side">' +
          (p.numbers && p.numbers.length ? '<div class="figs">' + p.numbers.map(function (n) { return '<div><b>' + esc(n[0]) + '</b><span>' + esc(n[1]) + '</span></div>'; }).join('') + '</div>' : '') +
          '<dl class="kv lbl"><dt>Status</dt><dd>' + esc(p.status) + '</dd><dt>Venue</dt><dd>' + esc(p.venue) + '</dd>' +
          (p.pdf ? '' : '<dt>Full text</dt><dd>On request while under review</dd>') + '</dl>' +
          (acts ? '<div class="acts">' + acts + '</div>' : '') +
        '</div>' +
      '</div></div></div>' +
    '</article>';
  }
  function refRow(r, i, total) {
    var acts = '';
    if (r.pdf) acts += '<a class="pill solid" href="' + esc(r.pdf) + '" target="_blank" rel="noopener" data-cursor="Read">Read the note (PDF) <span aria-hidden="true">↗</span></a>';
    if (r.url) acts += '<a class="pill" href="' + esc(r.url) + '" target="_blank" rel="noopener">Original source <span aria-hidden="true">↗</span></a>';
    return '<article class="row-item rv" id="' + esc(r.slug) + '" data-area="' + esc(r.area) + '" style="--d:' + (i % 4) + '">' +
      '<button class="row-btn" type="button" aria-expanded="false" aria-controls="b-' + esc(r.slug) + '" data-cursor="Open">' +
        '<span class="n lbl">' + pad(total - i) + '</span>' +
        '<span class="t">' + esc(r.title) + '</span>' +
        '<span class="m lbl">' + esc(r.area) + '<br>' + esc(fmtDate(r.date)) + '</span>' +
        '<span class="w">' + esc(r.witness) + '</span>' +
        '<span class="x" aria-hidden="true"></span>' +
      '</button>' +
      '<div class="row-body" id="b-' + esc(r.slug) + '"><div><div class="row-inner">' +
        '<p class="abs">' + esc(r.summary) + '</p>' +
        '<div class="side">' +
          '<dl class="kv lbl"><dt>Conjecture</dt><dd>' + esc(r.conjecture) + '</dd><dt>Source</dt><dd>' + esc(r.source) + (r.ref && r.source.indexOf(r.ref) < 0 ? ' (' + esc(r.ref) + ')' : '') + '</dd>' +
          '<dt>Counterexample</dt><dd class="acc">' + esc(r.witness) + '</dd><dt>Written</dt><dd>' + esc(fmtDate(r.date)) + '</dd></dl>' +
          '<div class="acts">' + acts + '</div>' +
        '</div>' +
      '</div></div></div>' +
    '</article>';
  }
  function cardHtml(p, i, showKind) {
    return '<a class="card rv' + (p.featured ? ' wide' : '') + '" style="--d:' + (i % 4) + '" href="/' + esc(p.slug) + '" data-cursor="View" aria-label="' + esc(p.name) + ', ' + esc(p.kind) + '">' +
      mediaHtml(p, i < 4 ? 'eager' : 'lazy', false) +
      '<div class="card-lbl lbl"><span>' + pad(i + 1) + '</span>' +
        (showKind !== false ? '<span class="kind">' + esc(p.kind) + '</span>' : '') +
        (p.status ? '<span class="tag">' + esc(p.status) + '</span>' : '') +
      '</div>' +
      '<span class="name">' + esc(p.name) + '</span>' +
    '</a>';
  }

  function groupsOf(D) {
    var all = D.projects || [], bySlug = {}, placed = {};
    all.forEach(function (p) { bySlug[p.slug] = p; });
    var groups = (D.sections || []).map(function (s) {
      var items = (s.projects || []).map(function (slug) { placed[slug] = true; return bySlug[slug]; }).filter(Boolean);
      return { id: s.id, title: s.title, note: s.note, items: items };
    });
    var rest = all.filter(function (p) { return !placed[p.slug]; });
    if (rest.length) groups.push({ id: 'more', title: 'More', note: '', items: rest });
    groups.forEach(function (g) { g.items = g.items.filter(function (p) { return !p.hidden; }); });
    return { groups: groups.filter(function (g) { return g.items.length; }), bySlug: bySlug };
  }

  function renderProjects(D, el, opts) {
    var G = groupsOf(D), S = D.settings || {}, n = 0;
    el.style.setProperty('--per', Math.max(2, Math.min(4, parseInt(S.cardsPerRow, 10) || 4)));
    el.innerHTML = G.groups.map(function (g) {
      return '<section class="group" id="' + esc(g.id) + '">' +
        '<header class="group-head rv"><span class="lbl mute">' + pad(g.items.length) + '</span><h3>' + esc(g.title) + '</h3>' +
        (g.note ? '<p class="note">' + esc(g.note) + '</p>' : '') + '</header>' +
        '<div class="cards">' + g.items.map(function (p) { return cardHtml(p, n++, S.showKind); }).join('') + '</div></section>';
    }).join('');
    wireHover(el); watch(el);
  }

  function renderCase(D, el) {
    var G = groupsOf(D), order = [];
    G.groups.forEach(function (g) { g.items.forEach(function (p) { order.push({ p: p, g: g }); }); });
    var slug = (new URLSearchParams(location.search).get('p') ||
      location.pathname.replace(/\/+$/, '').split('/').pop() || '').replace(/\.html$/, '').toLowerCase();
    var p = G.bySlug[slug];
    if (!p) {
      document.title = 'Not found — Gerald Chen';
      el.innerHTML = '<section class="missing grid"><h1>Nothing <em>here</em> yet.</h1><p>There is no page at this address. It may have been renamed.</p><a class="pill" href="/">Back to the home page</a></section>';
      return;
    }
    var pos = 0;
    for (var i = 0; i < order.length; i++) if (order[i].p.slug === slug) pos = i;
    var here = order[pos], nxt = order[(pos + 1) % order.length].p;
    document.title = p.name + ' — Gerald Chen';
    var desc = document.querySelector('meta[name="description"]'); if (desc) desc.setAttribute('content', p.what);
    var links = '<a class="pill solid" href="' + esc(withUtm(p.url)) + '" target="_blank" rel="noopener">Open ' + esc(p.name) + ' <span aria-hidden="true">↗</span></a>';
    if (p.code) links += '<a class="pill" href="' + esc(p.code) + '" target="_blank" rel="noopener">Code on GitHub <span aria-hidden="true">↗</span></a>';
    el.innerHTML =
      '<section class="case-top grid">' +
        '<div class="left">' +
          (here ? '<p class="lbl crumb rv"><a href="/projects#' + esc(here.g.id) + '">' + esc(here.g.title) + '</a><span>' + pad(here.g.items.indexOf(p) + 1) + ' / ' + pad(here.g.items.length) + '</span></p>' : '') +
          '<h1 class="case-title rv" id="ctitle">' + esc(p.title) + '</h1>' +
          '<div class="case-meta rv" style="--d:2">' +
            '<p class="lbl"><span>' + esc(p.kind) + '</span><span>' + esc(p.year) + (p.status ? ' · ' + esc(p.status) : '') + '</span></p>' +
            '<p class="lbl"><span>Live site</span><a href="' + esc(withUtm(p.url)) + '" target="_blank" rel="noopener">' + esc(hostOf(p.url)) + ' ↗</a></p>' +
          '</div>' +
        '</div>' +
        mediaHtml(p, 'eager', true, 'shot rv') +
      '</section>' +
      '<section class="case-what grid"><p class="rv">' + esc(p.what) + '</p></section>' +
      '<section class="case-why grid"><p class="lbl rv">Why I built it</p><p class="rv">' + esc(p.why) + '</p><div class="links rv">' + links + '</div></section>' +
      '<section class="case-wide rv"><div class="frame"><div class="bar" aria-hidden="true"><i></i><i></i><i></i><span>' + esc(hostOf(p.url)) + '</span></div>' +
        '<img src="/covers/' + esc(p.slug) + '-wide.jpg" alt="' + esc(p.name) + ' at full width" width="2200" height="1375" loading="lazy"></div>' +
        '<p class="lbl caption">The live site, as it looks today</p></section>' +
      '<section class="case-next grid"><p class="lbl">Next project</p><a class="next" href="/' + esc(nxt.slug) + '" data-cursor="Next">' +
        '<span class="n">' + esc(nxt.title) + '</span><figure><img src="/media/' + esc(nxt.slug) + '.jpg" alt="" loading="lazy"></figure></a></section>';
    var t = $('ctitle');
    var longest = p.title.split(/\s+/).reduce(function (a, w) { return Math.max(a, w.length); }, 0);
    function fit() {
      var w = t.parentNode.getBoundingClientRect().width;
      var size = Math.min(190, w / (longest * 0.44 + 0.3));
      t.style.setProperty('--tsize', Math.max(48, size) + 'px');
    }
    fit(); window.addEventListener('resize', fit);
    play(el.querySelector('.shot'));
    watch(el);
  }

  function marquee(el, R) {
    var items = (R.refutations || []).filter(function (r) { return !r.hidden; }).map(function (r) {
      return '<span>' + esc(r.witness) + '</span><span class="dot">✳</span>';
    }).join('');
    el.innerHTML = '<div class="track" aria-hidden="true">' + items + items + '</div>';
  }

  function filters(el, list, R) {
    var counts = {};
    R.forEach(function (r) { counts[r.area] = (counts[r.area] || 0) + 1; });
    var areas = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
    el.innerHTML = '<button class="lbl" type="button" aria-pressed="true" data-a="">All<sup>' + R.length + '</sup></button>' +
      areas.map(function (a) { return '<button class="lbl" type="button" aria-pressed="false" data-a="' + esc(a) + '">' + esc(a) + '<sup>' + counts[a] + '</sup></button>'; }).join('');
    el.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      Array.prototype.forEach.call(el.querySelectorAll('button'), function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      var a = b.getAttribute('data-a');
      Array.prototype.forEach.call(list.querySelectorAll('.row-item'), function (it) {
        it.style.display = !a || it.getAttribute('data-area') === a ? '' : 'none';
      });
    });
  }

  /* ---------- boot ---------- */
  function getJSON(u) { return fetch(u, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); }); }
  var needR = $('papers') || $('refs') || $('marquee') || $('stats');
  var needP = $('projects') || $('case') || $('stats');
  Promise.all([needR ? getJSON('/research.json') : null, needP ? getJSON('/projects.json') : null]).then(function (res) {
    var R = res[0], P = res[1];
    if (R) {
      var papers = R.papers || [], refs = (R.refutations || []).filter(function (r) { return !r.hidden; });
      var home = body.classList.contains('home');
      var pl = $('papers');
      if (pl) {
        var ps = home ? papers.filter(function (p) { return p.featured; }) : papers;
        pl.innerHTML = ps.map(paperRow).join(''); wireRows(pl);
      }
      var rl = $('refs');
      if (rl) {
        var rs = home ? refs.slice(0, 5) : refs;
        rl.innerHTML = rs.map(function (r, i) { return refRow(r, i, refs.length); }).join(''); wireRows(rl);
        if ($('filters')) filters($('filters'), rl, refs);
      }
      if ($('marquee')) marquee($('marquee'), R);
      Array.prototype.forEach.call(document.querySelectorAll('[data-count]'), function (el) {
        var k = el.getAttribute('data-count');
        if (k === 'papers') el.textContent = pad(papers.length);
        if (k === 'refutations') el.textContent = pad(refs.length);
      });
    }
    if (P) {
      if ($('projects')) renderProjects(P, $('projects'));
      if ($('case')) renderCase(P, $('case'));
      Array.prototype.forEach.call(document.querySelectorAll('[data-count="projects"]'), function (el) {
        el.textContent = pad((P.projects || []).filter(function (p) { return !p.hidden; }).length);
      });
    }
    watch();
  }).catch(function (e) {
    var where = $('papers') || $('refs') || $('projects') || $('case');
    if (where) where.innerHTML = '<p class="lbl load-err">This list could not load. If you just edited a .json file, check it for a missing comma or quote.</p>';
    if (window.console) console.error(e);
  });

  watch();

  /* fade between pages on this site */
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a');
    if (!a || reduce || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank') return;
    var href = a.getAttribute('href') || '';
    if (a.origin !== location.origin || href.charAt(0) === '#' || /\.pdf$/i.test(href)) return;
    if (a.pathname === location.pathname && a.hash) return;
    e.preventDefault();
    body.classList.add('leaving');
    setTimeout(function () { location.href = a.href; }, 260);
  });
  window.addEventListener('pageshow', function () { body.classList.remove('leaving'); });

  requestAnimationFrame(function () { requestAnimationFrame(function () { body.classList.add('ready'); }); });
})();

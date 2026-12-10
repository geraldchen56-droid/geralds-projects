// Public, read-only data layer for the portfolio (Vercel Function, Node runtime).
// Uses only the publishable key: every read goes through Row Level Security and
// sees nothing but published snapshots. No secret key exists in this project.
//
// Routes (see vercel.json rewrites):
//   /api/public/home | projects | projects/:slug | research | research/:slug
//   /api/public/refutations | refutations/:slug | settings | config
//   /:slug                -> server-rendered project page (meta tags, 404, redirects)
//   /sitemap.xml          -> sitemap of published content
//   /api/site?r=cron      -> daily keep-alive + health check (Vercel Cron)
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SUPABASE_URL = (process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
const KEY = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";
const SITE = (process.env.SITE_URL ?? "https://geralds-projects.vercel.app").replace(/\/$/, "");
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED = new Set(["admin", "api", "assets", "media", "papers", "explainers", "auth", "covers", "m", "research",
  "refutations", "projects", "project", "index", "404", "sitemap", "robots", "favicon", "_vercel", "static", "public",
  "login", "logout", "preview", "supabase", "storage", "well-known"]);

type Json = any;
type Row = { content_type: string; slug: string; visibility: string; position: number; featured: boolean; group_key: string | null; payload: Json; updated_at: string };

const PUBLIC_CACHE = "public, max-age=0, s-maxage=30, stale-while-revalidate=60";

function json(body: unknown, status = 200, cache = PUBLIC_CACHE) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache, "x-content-type-options": "nosniff" },
  });
}

async function rest(path: string, init?: RequestInit): Promise<Json> {
  if (!SUPABASE_URL || !KEY) throw new Error("Supabase is not configured");
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...init,
      signal: ctl.signal,
      headers: { apikey: KEY, authorization: `Bearer ${KEY}`, "content-type": "application/json", ...(init?.headers ?? {}) },
    });
    if (!r.ok) throw new Error(`upstream ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

// One query for all published snapshots (small site: bounded, ~50 rows).
async function published(types: string[]): Promise<Row[]> {
  return rest(`published_content?select=content_type,slug,visibility,position,featured,group_key,payload,updated_at` +
    `&content_type=in.(${types.join(",")})&visibility=eq.published&order=position.asc&limit=500`);
}
async function item(type: string, slug: string): Promise<{ visibility: string; payload: Json } | null> {
  return rest("rpc/get_public_item", { method: "POST", body: JSON.stringify({ p_type: type, p_slug: slug }) });
}
async function categories(): Promise<Json[]> {
  return rest("project_categories?select=slug,name,description,position&order=position.asc&limit=100");
}

function siteOf(rows: Row[]) {
  return rows.find((r) => r.content_type === "site")?.payload ?? { settings: {}, profile: {} };
}

// Same shape the original projects.json had, so assets/site.js renders unchanged.
function projectsShape(rows: Row[], cats: Json[], site: Json, extra?: Json) {
  const projects = rows.filter((r) => r.content_type === "project");
  const order = new Map(cats.map((c: Json, i: number) => [c.slug, i]));
  projects.sort((a, b) => ((order.get(a.group_key ?? "") ?? 1e6) - (order.get(b.group_key ?? "") ?? 1e6)) || a.position - b.position);
  const sections = cats.map((c: Json) => ({ id: c.slug, title: c.name, note: c.description,
    projects: projects.filter((p) => p.group_key === c.slug).map((p) => p.slug) }));
  const list = projects.map((p) => p.payload);
  if (extra && !list.some((p: Json) => p.slug === extra.slug)) list.push({ ...extra, hidden: true });
  const s = site.settings ?? {};
  return { settings: { homeLayout: s.homeLayout, outline: s.outline, cardsPerRow: s.cardsPerRow, showKind: s.showKind,
    showCategories: s.showCategories, featuredProjects: s.featuredProjects }, sections, projects: list };
}
function researchShape(rows: Row[]) {
  return {
    papers: rows.filter((r) => r.content_type === "paper").map((r) => r.payload),
    refutations: rows.filter((r) => r.content_type === "refutation").map((r) => r.payload),
    explainers: rows.filter((r) => r.content_type === "explainer").map((r) => r.payload),
  };
}

// ------------------------------------------------------------------ public API
async function api(path: string): Promise<Response> {
  const [head, slug, ...rest_] = path.split("/").filter(Boolean);
  if (rest_.length || (slug && !SLUG.test(slug))) return json({ error: "not_found" }, 404);
  switch (head) {
    case "config":
      // Public client configuration for the admin app. The publishable key is designed to be public.
      return json({ supabaseUrl: SUPABASE_URL, publishableKey: KEY, siteUrl: SITE }, 200, "public, max-age=300");
    case "settings": {
      const rows = await published(["site"]);
      return json(siteOf(rows));
    }
    case "home": {
      const [rows, cats] = await Promise.all([published(["site", "project", "paper", "refutation", "explainer"]), categories()]);
      const site = siteOf(rows);
      return json({ site, research: researchShape(rows), projects: projectsShape(rows, cats, site) });
    }
    case "projects": {
      const [rows, cats] = await Promise.all([published(["site", "project"]), categories()]);
      const site = siteOf(rows);
      if (!slug) return json({ site, ...projectsShape(rows, cats, site) });
      const one = await item("project", slug);
      if (!one) return json({ error: "not_found" }, 404);
      return json({ site, project: one.payload, unlisted: one.visibility === "unlisted",
        ...projectsShape(rows, cats, site, one.visibility === "unlisted" ? one.payload : undefined) });
    }
    case "research":
    case "refutations": {
      if (slug) {
        const one = await item(head === "research" ? "paper" : "refutation", slug);
        return one ? json({ item: one.payload }) : json({ error: "not_found" }, 404);
      }
      const rows = await published(["site", "paper", "refutation", "explainer"]);
      const r = researchShape(rows);
      return json(head === "research" ? { site: siteOf(rows), ...r } : { site: siteOf(rows), refutations: r.refutations });
    }
  }
  return json({ error: "not_found" }, 404);
}

// ------------------------------------------------------------------ server-rendered project pages
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
let tplCache: Record<string, string> = {};
function tpl(name: string) {
  return (tplCache[name] ??= readFileSync(join(process.cwd(), name), "utf8"));
}
function html(body: string, status: number, cache = PUBLIC_CACHE, extra: Record<string, string> = {}) {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": cache, ...extra } });
}
function notFound() {
  return html(tpl("404.html").replace("<head>", '<head>\n<meta name="robots" content="noindex">'), 404);
}
async function page(slug: string, preview = false): Promise<Response> {
  if (!SLUG.test(slug) || RESERVED.has(slug)) return notFound();
  const one = await item("project", slug);
  // Owner preview of a draft: serve the bare template; the browser loads the draft with the owner's own session.
  if (!one && preview) return html(tpl("project.html").replace("<head>", '<head>\n<meta name="robots" content="noindex">'), 200, "private, no-store", { "x-robots-tag": "noindex" });
  if (!one) {
    const r: Json[] = await rest(`redirects?select=destination_path,redirect_type&old_path=eq.${encodeURIComponent("/" + slug)}&enabled=eq.true&limit=1`);
    if (r.length) {
      const dest = r[0].destination_path as string;
      const safe = dest.startsWith("/") && !dest.startsWith("//") ? dest : /^https:\/\//.test(dest) ? dest : "/";
      return new Response(null, { status: r[0].redirect_type, headers: { location: safe, "cache-control": PUBLIC_CACHE } });
    }
    return notFound();
  }
  const p = one.payload;
  const title = `${p.seoTitle || p.name} — Gerald Chen`;
  const desc = p.seoDescription || p.what || "";
  const img = p.socialImage || p.poster;
  const canonical = `${SITE}/${p.slug}`;
  const meta = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}">`,
    `<link rel="canonical" href="${esc(canonical)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:url" content="${esc(canonical)}">`,
    img ? `<meta property="og:image" content="${esc(SITE + img)}">` : "",
    `<meta name="twitter:card" content="summary_large_image">`,
    one.visibility === "unlisted" ? `<meta name="robots" content="noindex">` : "",
    `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "CreativeWork",
      name: p.name, description: desc, url: canonical, author: { "@type": "Person", name: "Gerald Chen" },
      ...(p.url ? { sameAs: p.url } : {}) }).replace(/</g, "\\u003c")}</script>`,
  ].filter(Boolean).join("\n");
  const out = tpl("project.html")
    .replace(/<meta name="description"[^>]*>\s*/, "")
    .replace(/<meta property="og:(title|description|type)"[^>]*>\s*/g, "")
    .replace(/<title>[\s\S]*?<\/title>/, () => meta);
  return html(out, 200, PUBLIC_CACHE, one.visibility === "unlisted" ? { "x-robots-tag": "noindex" } : {});
}

// ------------------------------------------------------------------ sitemap
async function sitemap(): Promise<Response> {
  const rows = await published(["project", "paper", "refutation"]);
  const urls: [string, string][] = [["/", ""], ["/research", ""], ["/refutations", ""], ["/projects", ""]];
  const last = (t: string) => rows.filter((r) => r.content_type === t).map((r) => r.updated_at).sort().pop() ?? "";
  urls[1][1] = last("paper"); urls[2][1] = last("refutation"); urls[3][1] = last("project");
  for (const r of rows) if (r.content_type === "project") urls.push([`/${r.slug}`, r.updated_at]);
  for (const r of rows) if (r.content_type === "paper" && r.payload.explainer?.startsWith("/explainers/")) urls.push([r.payload.explainer, r.updated_at]);
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map(([u, d]) => `  <url><loc>${esc(SITE + u)}</loc>${d ? `<lastmod>${esc(d.slice(0, 10))}</lastmod>` : ""}</url>`).join("\n") + "\n</urlset>\n";
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, s-maxage=600" } });
}

// ------------------------------------------------------------------ cron: keep the free project awake + health
async function cron(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) return json({ error: "forbidden" }, 403, "no-store");
  const t0 = Date.now();
  const rows = await published(["site"]);
  return json({ ok: rows.length === 1, ms: Date.now() - t0 }, 200, "no-store");
}

export async function GET(request: Request): Promise<Response> {
  const u = new URL(request.url);
  const r = u.searchParams.get("r") ?? "";
  try {
    if (r === "public") return await api(u.searchParams.get("p") ?? "");
    if (r === "page") return await page(u.searchParams.get("slug") ?? "", u.searchParams.has("preview"));
    if (r === "sitemap") return await sitemap();
    if (r === "cron") return await cron(request);
    return json({ error: "not_found" }, 404);
  } catch (e) {
    console.error("site api error", r, (e as Error).message);
    return json({ error: "unavailable" }, 503, "no-store");
  }
}

// ------------------------------------------------------------------ owner link check (POST /api/site?r=linkcheck)
// Runs with the owner's own access token: Supabase decides (is_owner) and RLS applies.
// Only URLs already stored in the owner's published content are fetched; private and
// local addresses are refused so the function cannot be pointed at internal hosts.
function blockedHost(h: string) {
  h = h.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (/^(\d+\.){3}\d+$/.test(h)) {
    const [a, b] = h.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  return h.includes(":"); // IPv6 literals: refuse
}
async function checkOne(url: string): Promise<{ status: number | null; ok: boolean; error: string | null }> {
  const go = async (method: string) => {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
    try { return await fetch(url, { method, redirect: "follow", signal: ctl.signal, headers: { "user-agent": "portfolio-link-check/1.0" } }); }
    finally { clearTimeout(t); }
  };
  try {
    let r = await go("HEAD");
    if (r.status === 405 || r.status === 403 || r.status === 501) r = await go("GET");
    return { status: r.status, ok: r.status < 400, error: null };
  } catch (e) { return { status: null, ok: false, error: (e as Error).name === "AbortError" ? "timeout" : "network error" }; }
}
async function linkcheck(request: Request): Promise<Response> {
  const auth = request.headers.get("authorization") ?? "";
  if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth)) return json({ error: "Sign in first" }, 401, "no-store");
  const call = async (fn: string, body: unknown) => {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: KEY, authorization: auth, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw Object.assign(new Error(`${fn} ${r.status}`), { status: r.status });
    return r.json();
  };
  if ((await call("is_owner", {})) !== true) return json({ error: "Not allowed" }, 403, "no-store");
  const targets: { content_type: string; content_id: string; url: string }[] = await call("link_targets", {});
  const rows: Json[] = [];
  const queue = targets.slice(0, 200).map((t) => ({ ...t, abs: t.url.startsWith("/") && !t.url.startsWith("//") ? SITE + t.url : t.url }));
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      let u: URL | null = null;
      try { u = new URL(t.abs); } catch { /* invalid */ }
      const res = !u || u.protocol !== "https:" ? { status: null, ok: false, error: "not an https URL" }
        : blockedHost(u.hostname) ? { status: null, ok: false, error: "private address refused" } : await checkOne(u.href);
      rows.push({ content_type: t.content_type, content_id: t.content_id, url: t.url, ...res });
    }
  }));
  if (rows.length) await call("record_link_checks", { p_rows: rows });
  return json({ checked: rows.length, broken: rows.filter((r) => !r.ok).length }, 200, "no-store");
}

export async function POST(request: Request): Promise<Response> {
  const r = new URL(request.url).searchParams.get("r");
  try {
    if (r === "linkcheck") return await linkcheck(request);
    return json({ error: "not_found" }, 404, "no-store");
  } catch (e) {
    const st = (e as any).status;
    return json({ error: st === 401 ? "Your session ended. Sign in again." : "Link check failed" }, st === 401 ? 401 : 503, "no-store");
  }
}

// One-off, idempotent content migration and owner provisioning.
// Reads supabase/seed/content-bundle.json (built by scripts/migrate-content/build_bundle.py)
// from GitHub at a pinned commit, uploads hidden-note PDFs to private storage,
// inserts records that do not exist yet (matched by slug), and binds the owner
// account. Caller must present a one-time token whose SHA-256 is stored in
// public.migration_tokens (no API grants; only the service role can read it).
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const REPO = "geraldchen56-droid/geralds-projects";
const OWNER_EMAIL = "geraldchen56@gmail.com";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body, null, 1), { status, headers: { "content-type": "application/json" } });
}
async function sha256(buf: ArrayBuffer) {
  const h = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const presented = req.headers.get("x-migration-token") ?? "";
  if (presented.length < 32) return json({ error: "forbidden" }, 403);
  const digest = await sha256(new TextEncoder().encode(presented).buffer as ArrayBuffer);
  const { data: tok } = await db.from("migration_tokens").select("token_sha256, expires_at").eq("token_sha256", digest).maybeSingle();
  if (!tok || !safeEqual(tok.token_sha256, digest) || new Date(tok.expires_at) < new Date()) return json({ error: "forbidden" }, 403);
  const { bundle_sha, action } = await req.json();
  if (!/^[0-9a-f]{40}$/.test(bundle_sha ?? "")) return json({ error: "bundle_sha required" }, 400);
  const log: string[] = [];
  const errors: string[] = [];

  // ------------------------------------------------------------ owner provisioning
  if (action === "bootstrap-owner") {
    let userId: string | null = null;
    for (let page = 1; page < 20 && !userId; page++) {
      const { data, error } = await db.auth.admin.listUsers({ page, perPage: 100 });
      if (error) return json({ error: error.message }, 500);
      const u = data.users.find((x) => (x.email ?? "").toLowerCase() === OWNER_EMAIL);
      if (u) userId = u.id;
      if (data.users.length < 100) break;
    }
    if (!userId) {
      const { data, error } = await db.auth.admin.createUser({ email: OWNER_EMAIL, email_confirm: true });
      if (error) return json({ error: error.message }, 500);
      userId = data.user.id;
      log.push("created owner auth user");
    }
    const { error } = await db.from("admin_users").upsert({ user_id: userId, display_name: "Gerald Chen", enabled: true }, { onConflict: "user_id" });
    if (error) return json({ error: error.message }, 500);
    return json({ ok: true, owner_user_id: userId, log });
  }

  // ------------------------------------------------------------ content
  const raw = (sha: string, path: string) => `https://raw.githubusercontent.com/${REPO}/${sha}/${path}`;
  const res = await fetch(raw(bundle_sha, "supabase/seed/content-bundle.json"));
  if (!res.ok) return json({ error: `bundle fetch ${res.status}` }, 500);
  const B = await res.json();

  const one = async (table: string, col: string, val: string) => {
    const { data, error } = await db.from(table).select("id").eq(col, val).maybeSingle();
    if (error) throw new Error(`${table}: ${error.message}`);
    return data?.id as string | undefined;
  };
  const insertIfMissing = async (table: string, key: string, row: Record<string, unknown>) => {
    const existing = await one(table, key, row[key] as string);
    if (existing) return { id: existing, created: false };
    const { data, error } = await db.from(table).insert(row).select("id").single();
    if (error) throw new Error(`${table} ${row[key]}: ${error.message}`);
    return { id: data.id as string, created: true };
  };
  const counts: Record<string, number> = {};
  const bump = (k: string, created: boolean) => { if (created) counts[k] = (counts[k] ?? 0) + 1; };

  try {
    // static (repo-served) assets
    const assetId: Record<string, string> = {};
    for (const a of B.assets) {
      const { data: ex } = await db.from("media_assets").select("id").eq("storage_bucket", "static").eq("object_path", a.object_path).maybeSingle();
      if (ex) { assetId[a.object_path] = ex.id; continue; }
      const { data, error } = await db.from("media_assets").insert({
        storage_bucket: "static", object_path: a.object_path, original_filename: a.original_filename, display_name: a.display_name,
        asset_type: a.asset_type, mime_type: a.mime_type, size_bytes: a.size_bytes, width: a.width ?? null, height: a.height ?? null,
        duration_seconds: a.duration_seconds ?? null, sha256: a.sha256, alt_text: a.alt_text || null, credit: a.credit ?? null,
        source_url: a.source_url ?? null, license: a.license ?? null, visibility: "public",
      }).select("id").single();
      if (error) throw new Error(`asset ${a.object_path}: ${error.message}`);
      assetId[a.object_path] = data.id; bump("assets_static", true);
    }

    // settings + profile (singletons)
    const { data: s0 } = await db.from("site_settings").select("id").maybeSingle();
    if (!s0) { const { error } = await db.from("site_settings").insert(B.settings); if (error) throw new Error("settings: " + error.message); bump("site_settings", true); }
    const { data: p0 } = await db.from("public_profile").select("id").maybeSingle();
    if (!p0) { const { error } = await db.from("public_profile").insert(B.profile); if (error) throw new Error("profile: " + error.message); bump("public_profile", true); }

    // categories
    const catId: Record<string, string> = {};
    for (const c of B.categories) { const r = await insertIfMissing("project_categories", "slug", c); catId[c.slug] = r.id; bump("categories", r.created); }

    // projects
    const projectId: Record<string, string> = {};
    for (const p of B.projects) {
      const { media, category, ...rest } = p;
      const r = await insertIfMissing("projects", "slug", {
        ...rest, category_id: category ? catId[category] : null,
        cover_poster_asset_id: assetId[media.poster] ?? null, cover_video_asset_id: assetId[media.video] ?? null,
        wide_screenshot_asset_id: assetId[media.wide] ?? null,
      });
      projectId[p.slug] = r.id; bump("projects", r.created);
    }

    // journals
    for (const name of B.journals) { const r = await insertIfMissing("journals", "name", { name }); bump("journals", r.created); }

    // papers + metrics + links
    const paperId: Record<string, string> = {};
    for (const p of B.papers) {
      const { metrics, links, pdf, ...rest } = p;
      if (pdf) errors.push(`paper ${p.slug} had a pdf path (${pdf}); not linked automatically`);
      const r = await insertIfMissing("research_papers", "slug", rest);
      paperId[p.slug] = r.id; bump("papers", r.created);
      const { count: mc } = await db.from("research_metrics").select("id", { count: "exact", head: true }).eq("paper_id", r.id);
      if (!mc) {
        const { error } = await db.from("research_metrics").insert(metrics.map((m: object) => ({ ...m, paper_id: r.id })));
        if (error) throw new Error("metrics: " + error.message); counts.metrics = (counts.metrics ?? 0) + metrics.length;
      }
      const { count: lc } = await db.from("research_links").select("id", { count: "exact", head: true }).eq("paper_id", r.id);
      if (!lc && links.length) {
        const { error } = await db.from("research_links").insert(links.map((l: object) => ({ ...l, paper_id: r.id })));
        if (error) throw new Error("links: " + error.message); counts.paper_links = (counts.paper_links ?? 0) + links.length;
      }
    }

    // areas
    const areaId: Record<string, string> = {};
    for (const a of B.areas) { const r = await insertIfMissing("mathematical_areas", "slug", a); areaId[a.name] = r.id; bump("areas", r.created); }

    // refutations (+ PDFs; hidden ones uploaded to private storage)
    for (const r of B.refutations) {
      const { pdf, area, ...rest } = r;
      let pdfAsset: string | null = null;
      if (pdf && pdf.storage_bucket === "static") {
        const { data: ex } = await db.from("media_assets").select("id").eq("storage_bucket", "static").eq("object_path", pdf.object_path).maybeSingle();
        if (ex) pdfAsset = ex.id; else {
          const { data, error } = await db.from("media_assets").insert({
            storage_bucket: "static", object_path: pdf.object_path, original_filename: pdf.original_filename, display_name: pdf.display_name,
            asset_type: "pdf", mime_type: "application/pdf", size_bytes: pdf.size_bytes, sha256: pdf.sha256, visibility: "public",
          }).select("id").single();
          if (error) throw new Error("pdf asset: " + error.message); pdfAsset = data.id; bump("assets_static", true);
        }
      } else if (pdf) {
        const { data: ex } = await db.from("media_assets").select("id").eq("storage_bucket", pdf.storage_bucket).eq("sha256", pdf.sha256).maybeSingle();
        if (ex) pdfAsset = ex.id; else {
          const fr = await fetch(raw(B.source_sha, pdf.repo_path));
          if (!fr.ok) { errors.push(`fetch ${pdf.repo_path}: ${fr.status}`); }
          else {
            const buf = await fr.arrayBuffer();
            const sum = await sha256(buf);
            if (sum !== pdf.sha256) { errors.push(`checksum mismatch ${pdf.repo_path}`); }
            else {
              const folder = crypto.randomUUID();
              const path = `${folder}/${pdf.original_filename}`;
              const up = await db.storage.from(pdf.storage_bucket).upload(path, buf, { contentType: "application/pdf", upsert: false });
              if (up.error) errors.push(`upload ${pdf.repo_path}: ${up.error.message}`);
              else {
                const { data, error } = await db.from("media_assets").insert({
                  storage_bucket: pdf.storage_bucket, object_path: path, original_filename: pdf.original_filename,
                  display_name: pdf.display_name, asset_type: "pdf", mime_type: "application/pdf", size_bytes: buf.byteLength,
                  sha256: sum, visibility: "private",
                }).select("id").single();
                if (error) throw new Error("private pdf asset: " + error.message);
                pdfAsset = data.id; bump("assets_private_uploaded", true);
              }
            }
          }
        }
      }
      const hidden = rest.publication_state !== "published";
      const res2 = await insertIfMissing("refutations", "slug", {
        ...rest, area_id: areaId[area] ?? null,
        public_pdf_asset_id: hidden ? null : pdfAsset, working_pdf_asset_id: hidden ? pdfAsset : null,
      });
      bump(hidden ? "refutations_hidden" : "refutations_public", res2.created);
    }

    // explainers
    for (const e of B.explainers) {
      const { paper, project, ...rest } = e;
      const r = await insertIfMissing("explainers", "slug", {
        ...rest, paper_id: paper ? paperId[paper] : null, project_id: project ? projectId[project] : null, publication_state: "published",
      });
      bump("explainers", r.created);
    }

    // redirects
    for (const rd of B.redirects) { const r = await insertIfMissing("redirects", "old_path", rd); bump("redirects", r.created); }
  } catch (e) {
    errors.push(String(e));
    return json({ ok: false, created: counts, errors, log }, 500);
  }
  return json({ ok: errors.length === 0, created: counts, errors, expected: B.expected, log });
});

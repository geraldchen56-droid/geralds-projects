-- Storage buckets. Public buckets hold only intentionally public files;
-- everything else is private and reachable only by the owner (signed URLs).
-- SVG/HTML/JS are not accepted anywhere (no active content).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('public-media', 'public-media', true, 52428800,
     array['image/jpeg','image/png','image/webp','image/avif','video/mp4','video/webm']),
  ('public-documents', 'public-documents', true, 26214400, array['application/pdf']),
  ('private-research', 'private-research', false, 52428800,
     array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/x-tex',
           'text/plain','text/csv','application/json','application/zip','application/gzip','application/x-tar',
           'image/jpeg','image/png','image/webp']),
  ('private-correspondence', 'private-correspondence', false, 26214400,
     array['application/pdf','text/plain','message/rfc822','image/jpeg','image/png','image/webp']),
  ('private-certificates', 'private-certificates', false, 26214400,
     array['application/pdf','image/jpeg','image/png','image/webp']),
  ('private-drafts', 'private-drafts', false, 52428800,
     array['application/pdf','image/jpeg','image/png','image/webp','image/avif','video/mp4','video/webm',
           'text/plain','text/csv','application/json']),
  ('backups', 'backups', false, 52428800, array['application/json','application/gzip'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Owner may manage objects in these buckets; paths must start with a UUID folder.
create policy owner_objects on storage.objects for all to authenticated
  using (
    bucket_id in ('public-media','public-documents','private-research','private-correspondence','private-certificates','private-drafts','backups')
    and (select public.is_owner()))
  with check (
    bucket_id in ('public-media','public-documents','private-research','private-correspondence','private-certificates','private-drafts','backups')
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and lower(name) !~ '\.(svg|html?|js|mjs|xhtml|php)$'
    and (select public.is_owner()));
-- No policy for anon: public buckets serve files by URL only, and cannot be listed.

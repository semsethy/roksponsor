-- SUPABASE ONLY. Run after schema.sql, and only when you are ready to switch file access to the v2 tables.
--
-- This replaces the old read rule ("any signed-in user can read any file") that the code review flagged.
-- A file is readable by its owner (anything under their own <user id>/ folder) and by the two sides of the request it is attached to.
-- rs.can_read_file is SECURITY DEFINER, so Storage can call it without being given access to the tables.
--
-- WARNING: the v1 browser app does not register files in rs.files. Apply this only once uploads go through POST /files,
-- or the old app will lose access to files it uploaded for other people's requests.

grant usage on schema rs to authenticated;
grant execute on function rs.can_read_file(text) to authenticated;

drop policy if exists "files read" on storage.objects;
drop policy if exists "files read v2" on storage.objects;
create policy "files read v2" on storage.objects for select
  using (bucket_id = 'files' and rs.can_read_file(name));
-- the existing upload policy ("files upload": your own <user id>/ folder only) is already correct and stays.

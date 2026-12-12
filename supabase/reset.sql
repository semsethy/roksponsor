-- ONE-TIME CLEAN START: deletes every account, request, listing and activity entry,
-- and removes the old single-sponsor (Grab) tables. Run it once, then run schema.sql.
-- Uploaded files stay in Storage → files; delete them there if you want them gone too.

drop table if exists public.activity cascade;
drop table if exists public.requests cascade;
drop table if exists public.listings cascade;
drop table if exists public.sponsors cascade;
drop table if exists public.profiles cascade;
drop function if exists public.log_activity(text, text);
drop function if exists public.log_activity(uuid, text, text);
drop function if exists public.is_sponsor();
delete from auth.users;

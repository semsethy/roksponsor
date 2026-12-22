-- Platform data that used to be constants in public/js/data.js. Safe to run twice.

insert into rs.settings (key, value) values
  ('credits.per_application', '10'), ('credits.welcome', '30'),
  ('khr_per_usd', '4000'),
  ('ai.per_minute', '20'), ('ai.daily_usd_cap', '2.0')
on conflict (key) do nothing;

insert into rs.event_types (key, label, default_accepted, sort) values
  ('conference', 'Conference', true, 1), ('workshop', 'Workshop', true, 2), ('youth_programme', 'Youth programme', true, 3),
  ('festival', 'Festival', true, 4), ('concert', 'Concert', true, 5), ('exhibition', 'Exhibition', true, 6),
  ('sports_event', 'Sports event', true, 7), ('university_event', 'University event', true, 8),
  ('community_event', 'Community event', true, 9), ('political_event', 'Political event', false, 10)
on conflict (key) do nothing;

insert into rs.focus_areas (key, label, sort) values
  ('youth', 'Youth', 1), ('education', 'Education', 2), ('digital', 'Digital inclusion', 3), ('safety', 'Road safety', 4),
  ('women', 'Women in tech', 5), ('local', 'Local businesses', 6), ('health', 'Health', 7), ('environment', 'Environment', 8),
  ('culture', 'Arts and culture', 9), ('sport', 'Sport', 10)
on conflict (key) do nothing;

insert into rs.lookup_values (kind, key, sort) values
  ('audience', 'Students', 1), ('audience', 'Young professionals', 2), ('audience', 'Tourists', 3), ('audience', 'Families', 4), ('audience', 'Mixed', 5),
  ('age_band', 'Under 18', 1), ('age_band', '18–24', 2), ('age_band', '25–34', 3), ('age_band', '35–44', 4), ('age_band', '45+', 5)
on conflict (kind, key) do nothing;

insert into rs.plans (id, name, price_usd, max_active) values
  ('explorer', 'Explorer', 0, 1), ('starter', 'Starter', 39, 3), ('professional', 'Professional', 99, 10), ('enterprise', 'Enterprise', 249, null)
on conflict (id) do nothing;

insert into rs.benefit_groups (id, label, sort) values
  ('logo', 'Logo placement', 1), ('social', 'Social media', 2), ('booth', 'Booth and product', 3), ('mobility', 'Mobility on site', 4),
  ('invite', 'Special invitation', 5), ('rep', 'VIP representative', 6), ('ceremony', 'Certificate or gift ceremony', 7),
  ('video', 'Marketing video', 8), ('custom', 'Sponsor''s own', 99)
on conflict (id) do nothing;

insert into rs.benefits (group_id, key, label, qty_unit, phase) values
  ('logo', 'backdrop', 'Logo on the backdrop', null, 'during'), ('logo', 'xstand', 'X-stands', 'stands', 'during'),
  ('logo', 'ticket', 'Logo on tickets', null, 'before'), ('logo', 'certificate', 'Logo on certificates', null, 'after'),
  ('logo', 'merch', 'Logo on merchandise', null, 'during'), ('logo', 'booklet', 'Logo in the event booklet', null, 'before'),
  ('logo', 'slide', 'Logo on the master slide', null, 'during'), ('logo', 'email', 'Logo in the email to guests', null, 'before'),
  ('logo', 'website', 'Logo on the website', null, 'before'), ('logo', 'recap', 'Logo on the photo recap', null, 'after'),
  ('logo', 'feedback', 'Logo on the feedback form', null, 'after'), ('logo', 'videoend', 'Logo at the end of the event video', null, 'after'),
  ('social', 'announce', 'Announcement post', 'posts', 'before'), ('social', 'thanks', 'Appreciation post', null, 'after'),
  ('social', 'dedicated', 'Dedicated sponsor post', 'posts', 'before'), ('social', 'crosspost', 'Cross-post with the sponsor', null, 'before'),
  ('booth', 'booth', 'Booth at the venue', null, 'during'), ('booth', 'display', 'Product display', null, 'during'),
  ('booth', 'leaflets', 'Leaflet distribution', null, 'during'), ('booth', 'giftpack', 'Item in the guest gift pack', null, 'during'),
  ('mobility', 'pickup', 'Branded pickup and drop-off zone', null, 'during'), ('mobility', 'led', 'LED screen slot', null, 'during'),
  ('invite', 'vip', 'VIP seats', 'seats', 'during'), ('invite', 'tour', 'VIP delegation tour', null, 'during'),
  ('rep', 'speak', 'Speaking slot', null, 'during'), ('rep', 'speech', 'Thank-you speech to the sponsor', null, 'during'),
  ('rep', 'panel', 'Seat on a panel', null, 'during'),
  ('ceremony', 'ceremony', 'Certificate of appreciation on stage', null, 'during'), ('ceremony', 'prize', 'Sponsor presents a prize', null, 'during'),
  ('video', 'promovideo', 'Sponsor video, up to 3 minutes', null, 'during'), ('video', 'feature', 'Sponsor featured in the event video', null, 'after')
on conflict do nothing;

-- who may move a request from one status to another (ongoing, report and agreement have their own functions)
insert into rs.status_transitions (from_status, to_status, actor) values
  ('review', 'negotiating', 'sponsor'), ('review', 'approving', 'sponsor'), ('review', 'declined', 'sponsor'), ('review', 'declined', 'organizer'),
  ('negotiating', 'approving', 'sponsor'), ('negotiating', 'declined', 'sponsor'), ('negotiating', 'declined', 'organizer'),
  ('approving', 'negotiating', 'sponsor'), ('approving', 'declined', 'sponsor'), ('approving', 'declined', 'organizer'),
  ('agreement', 'declined', 'sponsor'), ('agreement', 'declined', 'organizer'),
  ('report', 'closed', 'sponsor')
on conflict do nothing;

-- the core form fields; each one is backed by a column on rs.requests (cash comes from the main tier's cash ask)
insert into rs.field_definitions (sponsor_id, key, label, type, options, required, is_core, sort)
select null, v.key, v.label, v.type, v.options, v.required, true, v.sort
from (values
  ('name', 'Event name', 'text', null::jsonb, true, 10),
  ('date_from', 'First day of the event', 'date', null, true, 20),
  ('date_to', 'Last day of the event', 'date', null, false, 25),
  ('venue', 'Venue', 'text', null, true, 30),
  ('guests', 'Expected guests', 'number', null, true, 40),
  ('last_year_guests', 'Guests at the last edition', 'number', null, false, 45),
  ('description', 'Description of the event', 'text', null, true, 50),
  ('cash', 'Cash asked for, in USD', 'number', null, false, 55),
  ('event_type', 'Type of event', 'choice', (select jsonb_agg(key order by sort) from rs.event_types where active), false, 60),
  ('audience', 'Main audience', 'choice', (select jsonb_agg(key order by sort) from rs.lookup_values where kind = 'audience'), false, 70),
  ('age_band', 'Main age group', 'choice', (select jsonb_agg(key order by sort) from rs.lookup_values where kind = 'age_band'), false, 75)
) as v(key, label, type, options, required, sort)
where not exists (select 1 from rs.field_definitions f where f.sponsor_id is null and f.key = v.key);

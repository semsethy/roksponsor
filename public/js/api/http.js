/* js/api/http.js: the data API on the RokSponsor backend (FastAPI). Same exports and return shapes as local.js (the
   reference), so screens don't change. Every read and write is a call to /api/v1/… (Vercel forwards /api to the
   backend), and the backend decides what each person may see and do.
   Sign-in: Supabase Auth on the live site (the browser keeps the session); in local development (DEV_AUTH) the backend
   signs demo accounts in itself. Files go to the org's own folder in Supabase Storage (or the backend's disk locally).
   Live updates: the browser polls /v1/changes every 15 seconds and when the tab comes back into view. */
import { PRICING, plan as planOf, DEMO } from "../config.js";
import { clone } from "../lib/util.js";
import { evaluate, requestTotal } from "../lib/fit.js";
import { tiersOf, mainTier, tierTotal } from "../lib/tiers.js";

let cfg = {};
let sb = null;              // Supabase client (sign-in and file uploads only)
let devToken = null;        // local development token
let me = null;              // { user, org }
let pendingTg = null;
let stamp = null, poller = null;
const listeners = new Set();
const emit = (info) => listeners.forEach((f) => { try { f(info); } catch (e) { console.error(e); } });
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

const fail = (message) => { const e = new Error(message); e.userMessage = message; throw e; };
const ms = (v) => (v ? Date.parse(v) : null);
const DEV_KEY = "rs.devToken";

/* ---------- start-up (called once by api/index.js with /api/config) ---------- */
export async function init(c) {
  cfg = c || {};
  if (cfg.devAuth) {
    try { devToken = localStorage.getItem(DEV_KEY); } catch { devToken = null; }
  } else {
    if (!window.supabase) await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "vendor/supabase.js"; s.onload = ok; s.onerror = no; document.head.append(s); });
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    sb.auth.onAuthStateChange(async (event) => {
      if (event === "SIGNED_OUT") { me = null; emit({ remote: true }); }
      if (event === "PASSWORD_RECOVERY") {   // they came back from the reset email
        const pw = prompt("Choose a new password (at least 8 characters)");
        if (pw && pw.length >= 8) { const { error } = await sb.auth.updateUser({ password: pw }); alert(error ? error.message : "Password changed. You're signed in."); }
      }
    });
  }
  await loadMe().catch(() => null);
  startPolling();
}

/* ---------- calling the backend ---------- */
export async function authToken() {
  if (cfg.devAuth) return devToken || "";
  const { data: { session } } = await sb.auth.getSession();
  return session?.access_token || "";
}
async function call(method, path, body, { quiet401 = false } = {}) {
  const token = await authToken();
  let r;
  try {
    r = await fetch("/api" + path, { method, headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined, cache: "no-store" });
  } catch { fail("RokSponsor can't reach the server. Check your connection and try again."); }
  const out = await r.json().catch(() => ({}));
  if (r.status === 401 && !quiet401) { me = null; fail(out.error || "Please sign in again."); }
  if (!r.ok) fail(out.error || "That didn't work. Try again.");
  return out;
}
const get = (p, o) => call("GET", p, undefined, o);
const post = (p, b = {}) => call("POST", p, b);

/* ---------- mapping rows ↔ the shapes screens use ---------- */
const orgFrom = (o) => o && ({
  id: o.id, kind: o.kind, name: o.name, short: o.short || o.name, mark: o.mark, color: o.color, kindLabel: o.kind_label || "", size: o.size || "",
  city: o.city || "", about: o.about || "", cover: o.cover || "", replyDays: o.reply_days, delivered: o.delivered || 0, policy: o.policy || null,
  team: o.team || [], demo: !!o.demo, createdAt: ms(o.created_at),
  contact: { name: o.contact_public?.name || "", role: o.contact_public?.role || "", telegram: o.org_contacts?.telegram || "", phone: o.org_contacts?.phone || "", email: o.org_contacts?.email || "" },
  desk: { status: o.desk_status || "none", groupName: o.desk_group_name || "", connectedAt: ms(o.desk_connected_at) },
});
const userFrom = (p, pendingToken = null) => ({
  id: p.id, email: p.email, role: p.role, name: p.name, orgId: p.org_id, currency: p.currency || "USD", demo: !!p.demo, createdAt: ms(p.created_at),
  telegram: { username: p.telegram_username || "", linked: !!p.telegram_linked, phone: p.phone || "", pendingToken },
});
const eventFrom = (e) => e && ({
  id: e.id, orgId: e.org_id, name: e.name, type: e.type || "", description: e.description || "", city: e.city || "", venue: e.venue || "",
  dateKind: e.date_kind || "one", start: e.start_date || "", end: e.end_date || "", guests: e.guests ?? "", guestsLast: e.guests_last ?? "",
  audience: e.audience || "", age: e.age || "", cover: e.cover || "", needs: e.needs || [], offers: e.offers || [], proposal: e.proposal || null,
  fields: e.fields || {}, extra: e.extra || [], photos: e.photos || [], listed: e.listed !== false, past: !!e.past, demo: !!e.demo,
  createdAt: ms(e.created_at), updatedAt: ms(e.updated_at), ...(e.org ? { org: orgFrom(e.org) } : {}),
});
const intOrNull = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Math.round(Number(v)));
const eventTo = (e) => ({
  name: String(e.name || "").trim(), type: e.type || null, description: e.description || null, city: e.city || null, venue: e.venue || null,
  date_kind: ["one", "range", "not_fixed"].includes(e.dateKind) ? e.dateKind : e.start ? (e.end && e.end !== e.start ? "range" : "one") : "not_fixed",
  start_date: e.start || null, end_date: e.end || e.start || null, guests: intOrNull(e.guests), guests_last: intOrNull(e.guestsLast),
  audience: e.audience || null, age: e.age || null, cover: e.cover || null, needs: e.needs || [], offers: e.offers || [], proposal: e.proposal || null,
  fields: e.fields || {}, extra: e.extra || [], photos: e.photos || [], listed: e.listed !== false,
});
const listingFrom = (l) => l && ({
  id: l.id, orgId: l.org_id, title: l.title || "", about: l.about || "", objective: l.objective || "", closes: l.closes_days ?? 30,
  published: !!l.published, publishedAt: ms(l.published_at), gives: l.gives || [], wants: l.wants || [], requirements: l.requirements || [],
  criteria: l.criteria || [], tiers: l.tiers || [], past: l.past || [], demo: !!l.demo, updatedAt: ms(l.updated_at), ...(l.org ? { org: orgFrom(l.org) } : {}),
});
const listingTo = (l) => ({
  title: String(l.title || ""), about: l.about || null, objective: l.objective || null, closes_days: Number(l.closes) || 30,
  gives: l.gives || [], wants: l.wants || [], requirements: l.requirements || [], criteria: l.criteria || [], tiers: l.tiers || [], past: l.past || [],
});
const histFrom = (h) => ({ from: h.from_status, to: h.to_status, followUp: h.from_status === h.to_status, at: ms(h.at), by: h.by_side, source: h.source, note: h.note || "" });
function requestFrom(r) {
  const event = eventFrom(r.event), sponsor = orgFrom(r.sponsor), organizer = orgFrom(r.organizer);
  const listing = r.listing ? { ...listingFrom(r.listing), org: sponsor } : null;
  const base = {
    id: r.id, eventId: r.event_id, listingId: r.listing_id, orgId: r.org_id, sponsorOrgId: r.sponsor_org_id, status: r.status,
    tiers: r.tiers || [], items: r.items || [], returns: r.returns || [], answers: r.answers || {}, note: r.note || "", currency: r.currency || "USD",
    telegram: r.contact?.telegram || "", phone: r.contact?.phone || "", files: r.files || [], paidFc: r.paid_fc || 0, refunded: !!r.refunded,
    talkMode: r.talk_mode || null, firstMessage: r.first_message || "", agreed: r.agreed || null, report: r.report || null, decline: r.decline || null,
    demo: !!r.demo, createdAt: ms(r.created_at), updatedAt: ms(r.updated_at), screening: r.screening || null,
    nudges: r.nudges || 0, lastNudgeAt: ms(r.last_nudge_at),
    history: (r.history || []).map(histFrom).sort((a, b) => a.at - b.at),
  };
  return { ...base, tiers: tiersOf(base), event, listing, sponsor, organizer, total: requestTotal(base),
    eval: event && listing ? evaluate(event, listing, base) : null,
    noReply: base.status === "sent" && Date.now() - base.createdAt > PRICING.credits.unopenedRefundDays * 864e5 };
}

/* ---------- session ---------- */
async function loadMe() {
  if (!(await authToken())) { me = null; return null; }
  try {
    const s = await get("/v1/me", { quiet401: true });
    me = { user: userFrom(s.profile, pendingTg), org: orgFrom(s.org) };
    if (me.user.telegram.linked) pendingTg = null;
  } catch { me = null; }
  return me;
}
async function need(role) {
  const m = me || (await loadMe());
  if (!m) fail("Please sign in again.");
  if (role && m.user.role !== role) fail("This page is for " + (role === "sponsor" ? "sponsors" : "organizers") + ".");
  return m;
}
export async function getSession() { const m = me || (await loadMe()); return m ? clone(m) : null; }
const after = async () => { me = null; stamp = null; await loadMe(); emit({}); return getSession(); };

export async function signIn(email, password) {
  if (cfg.devAuth) {
    const out = await post("/v1/auth/dev-sign-in", { email: String(email).trim(), password });
    devToken = out.access_token; try { localStorage.setItem(DEV_KEY, devToken); } catch { /* private mode */ }
    return after();
  }
  const { error } = await sb.auth.signInWithPassword({ email: String(email).trim(), password });
  if (error) fail(/invalid login/i.test(error.message) ? "That email and password don't match. Check them, or create an account." : /confirm/i.test(error.message) ? "Confirm your email first: we sent you a link." : error.message);
  return after();
}
export async function signUp({ role, orgName, name, email, password }) {
  if (!["organizer", "sponsor"].includes(role)) fail("Choose organizer or sponsor.");
  if (!String(orgName).trim()) fail(role === "sponsor" ? "Add your company name." : "Add your organization name.");
  if (!String(name).trim()) fail("Add your name.");
  if (!/^\S+@\S+\.\S+$/.test(String(email).trim())) fail("That email doesn't look right.");
  if (String(password).length < 8) fail("Use at least 8 characters for the password.");
  if (cfg.devAuth) fail("Local development uses the demo accounts. Sign-up works on the live site with Supabase.");
  const { data, error } = await sb.auth.signUp({ email: String(email).trim(), password, options: { data: { role, org_name: String(orgName).trim(), name: String(name).trim() }, emailRedirectTo: location.origin + "/#/signin" } });
  if (error) fail(/registered|exists/i.test(error.message) ? "There's already an account with that email. Sign in instead." : error.message);
  if (!data.session) fail("Check your email: we sent a link to confirm your account. Then sign in.");
  return after();
}
export async function resetPassword(email) {
  if (!/^\S+@\S+\.\S+$/.test(String(email || "").trim())) fail("Type your email above first, then press Forgot password.");
  if (cfg.devAuth) fail("Demo accounts use the password demo1234.");
  const { error } = await sb.auth.resetPasswordForEmail(String(email).trim(), { redirectTo: location.origin + "/#/signin" });
  if (error) fail(error.message);
  return true;
}
export async function signOut() {
  if (cfg.devAuth) { devToken = null; try { localStorage.removeItem(DEV_KEY); } catch { /* ignore */ } }
  else await sb.auth.signOut();
  me = null; pendingTg = null; stamp = null; emit({});
}

/* demo accounts exist only if the seed ran and settings.demo_accounts is on; they share the published demo password */
let demoList = null;
export async function listDemoAccounts() {
  try { demoList = await get("/v1/demo-accounts"); } catch { demoList = []; }
  return demoList.map((d) => ({ userId: d.demo_key, name: d.name, email: d.email, role: d.role, orgId: d.org_id, orgName: d.org_name, mark: d.mark, color: d.color }));
}
export async function signInDemo(userId) {
  if (!demoList) await listDemoAccounts();
  const d = (demoList || []).find((x) => x.demo_key === userId);
  if (!d) fail("Demo accounts aren't set up on this site.");
  if (!cfg.devAuth) await sb.auth.signOut();
  return signIn(d.email, DEMO.password);
}
export async function resetDemo() { fail("Reset isn't available here. Run the seed script again to restore the demo data."); }

/* ---------- profile, company, Telegram ---------- */
export async function getOrg(id) { return orgFrom(await get(`/v1/orgs/${encodeURIComponent(id)}`)); }
export async function updateMyProfile(patch) { await need(); await call("PATCH", "/v1/me", patch); return after(); }
export async function updateMyOrg(patch) { await need(); await call("PATCH", "/v1/org", patch); await after(); return clone(me.org); }
export async function createTelegramLink(purpose) {
  await need();
  const out = await post("/v1/telegram/link", { purpose: purpose === "desk" ? "desk" : "person" });
  if (purpose !== "desk") pendingTg = out.token;
  me = null; emit({});
  return { token: out.token, url: out.url };
}
export async function demoSimulateBot() { fail("Open the link in Telegram and press Start: this page updates when the bot has linked you."); }
export async function cancelDesk() { await need("sponsor"); await call("DELETE", "/v1/desk"); me = null; emit({}); }

/* files go to the org's own folder: the private `files` bucket in Supabase Storage (the backend reads them from there) */
export async function uploadFile(file, kind = "files") {
  const m = await need();
  if (cfg.devAuth) {
    const fd = new FormData(); fd.append("file", file, file.name || "file"); fd.append("kind", kind);
    const r = await fetch("/api/v1/files", { method: "POST", headers: { Authorization: `Bearer ${devToken}` }, body: fd });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) fail(out.error || "Couldn't upload the file.");
    return out;
  }
  const safe = String(file.name || "file").replace(/[^\w.\-]+/g, "-").slice(-80);
  const path = `${m.org.id}/${kind}/${Date.now()}-${safe}`;
  const { error } = await sb.storage.from("files").upload(path, file, { upsert: false, contentType: file.type || undefined });
  if (error) fail(error.message);
  return { path, name: file.name, size: file.size };
}

/* ---------- events ---------- */
export async function listMyEvents() {
  await need("organizer");
  return (await get("/v1/events/mine")).map((e) => ({ ...eventFrom(e), requestCount: (e.requests || []).length, statuses: (e.requests || []).map((r) => r.status) }))
    .sort((a, b) => (a.past ? 1 : 0) - (b.past ? 1 : 0) || String(a.start).localeCompare(String(b.start)));
}
export async function getEvent(id) { return eventFrom(await get(`/v1/events/${encodeURIComponent(id)}`)); }
export async function saveEvent(ev) {
  await need("organizer");
  if (!String(ev.name || "").trim()) fail("Add the event name.");
  const saved = eventFrom(await post("/v1/events", ev));
  emit({}); return saved;
}
export async function listOpenEvents() { return (await get("/v1/events/open")).map(eventFrom); }

/* ---------- listings ---------- */
export async function listPublishedListings() { return (await get("/v1/listings")).map(listingFrom); }
export async function getListing(id) { return listingFrom(await get(`/v1/listings/${encodeURIComponent(id)}`)); }
export async function getMyListing() { await need("sponsor"); return listingFrom(await get("/v1/listings/mine")); }
export async function saveMyListing(listing, { publish } = {}) {
  await need("sponsor");
  const crit = listing.criteria || [];
  if (crit.length && crit.reduce((s, c) => s + (Number(c.weight) || 0), 0) !== 100) fail("Scoring weights must add up to 100.");
  const saved = listingFrom(await call("PUT", "/v1/listings/mine", { listing, publish: publish == null ? null : !!publish }));
  emit({}); return saved;
}

/* ---------- requests ---------- */
export async function listMyRequests() { await need(); return (await get("/v1/requests")).map(requestFrom); }
export async function getRequest(id) { await need(); const r = await get(`/v1/requests/${encodeURIComponent(id)}`); return r ? requestFrom(r) : null; }
export async function findRequestFor(eventId, listingId) {
  await need("organizer");
  const r = await get(`/v1/requests/find?event=${encodeURIComponent(eventId)}&listing=${encodeURIComponent(listingId)}`);
  return r ? { id: r.id, status: r.status, eventId: r.event_id, listingId: r.listing_id } : null;
}

/* ---------- credits (organizers) ---------- */
export async function getWallet() {
  const m = await need();
  if (m.user.role !== "organizer") return null;
  const w = await get("/v1/wallet");
  return { fc: w.fc, ledger: w.ledger.map((l) => ({ at: ms(l.at), text: l.text, n: l.n, bal: l.balance })), perRequest: w.perRequest, requestsLeft: w.requestsLeft };
}
export async function buyPack(packId) { await need("organizer"); await post("/v1/wallet/buy", { packId }); emit({}); return getWallet(); }

/* ---------- plan, billing and budget (sponsors) ---------- */
const billingFrom = (b) => ({ plan: b.plan, next: b.next_plan, renews: b.renews_on, invoices: (b.invoices || []).map((i) => ({ at: ms(i.at), plan: i.plan, amount: Number(i.amount), status: i.status })),
  current: planOf(b.plan), upcoming: b.next_plan ? planOf(b.next_plan) : null, screened: b.screened || 0 });
export async function getBilling() { await need("sponsor"); return billingFrom(await get("/v1/billing")); }
export async function schedulePlan(planId) { await need("sponsor"); const b = billingFrom(await post("/v1/billing/plan", { planId })); emit({}); return b; }
const budgetFrom = (b) => ({ ...b, since: ms(b.since) });
export async function getBudget() { await need("sponsor"); return budgetFrom(await get("/v1/budget")); }
export async function setBudget(b) { await need("sponsor"); const out = budgetFrom(await call("PUT", "/v1/budget", b)); emit({}); return out; }

/* ---------- drafts ---------- */
const pair = (e, l) => `${encodeURIComponent(e)}/${encodeURIComponent(l)}`;
export async function getRequestDraft(eventId, listingId) {
  await need("organizer");
  const d = await get(`/v1/drafts/${pair(eventId, listingId)}`);
  return d ? { ...d.draft, eventId, listingId, savedAt: ms(d.updated_at) } : null;
}
export async function saveRequestDraft(eventId, listingId, draft, { manual = false } = {}) {
  await need("organizer");
  const savedAt = Date.now();
  const clean = { ...draft, eventId, listingId, savedAt, ...(manual ? { manualAt: savedAt } : {}) };
  await call("PUT", `/v1/drafts/${pair(eventId, listingId)}`, { draft: clean });
  if (manual) emit({});
  return clone({ ...draft, savedAt });
}
export async function listMyDrafts() {
  await need("organizer");
  return (await get("/v1/drafts")).filter((d) => d.event && d.listing).map((d) => ({ ...d.draft, eventId: d.event_id, listingId: d.listing_id, savedAt: ms(d.updated_at),
    event: eventFrom(d.event), listing: listingFrom(d.listing), total: tierTotal(mainTier(d.draft)) }));
}
export async function deleteDraft(eventId, listingId) { await need("organizer"); await call("DELETE", `/v1/drafts/${pair(eventId, listingId)}`); emit({}); return true; }

/* ---------- the request loop: every move is checked by the backend ---------- */
const act = async (id, action, body = {}) => { const r = requestFrom(await post(`/v1/requests/${encodeURIComponent(id)}/${action}`, body)); emit({}); return r; };
export async function sendRequest(eventId, listingId) {
  await need("organizer");
  const r = requestFrom(await post("/v1/requests", { eventId, listingId }));
  me = null; emit({}); return r;
}
export async function markOpened(id) { await need("sponsor"); return act(id, "open"); }
export async function startTalk(id, firstMessage) { await need("sponsor"); const out = await post(`/v1/requests/${encodeURIComponent(id)}/talk`, { firstMessage: firstMessage || "" }); emit({}); return out; }
export async function markAgreed(id, { tierId } = {}) { await need(); return act(id, "agree", { tierId: tierId || null }); }
export async function undoAgreed(id) { await need(); return act(id, "undo-agree"); }
export async function sendReport(id, report) {
  const m = await need("organizer");
  if (!String(report.summary || "").trim()) fail("Add a short summary before you send.");
  const proofs = [];
  for (const [i, p] of (report.proofs || []).entries()) {
    const { preview, ...rest } = p;
    if (preview && /^data:image\//.test(preview)) {
      try {
        const blob = await (await fetch(preview)).blob();
        const ext = (blob.type.split("/")[1] || "jpg").replace("jpeg", "jpg");
        const up = await uploadFile(new File([blob], `${id}-${i}.${ext}`, { type: blob.type }), "reports");
        rest.path = up.path;
      } catch (e) { console.warn("photo upload failed", e); }
    }
    proofs.push(rest);
  }
  void m;
  return act(id, "report", { report: { ...report, proofs } });
}
export async function declineRequest(id, text) { await need("sponsor"); return act(id, "decline", { text: String(text || "").trim() }); }
export async function withdrawRequest(id) { await need("organizer"); return act(id, "withdraw"); }

/* ---------- invites ---------- */
export async function inviteOrganizer(eventId) { await need("sponsor"); await post("/v1/invites", { eventId }); emit({}); return true; }
export async function listMyInvites() { await need(); return (await get("/v1/invites")).map((i) => ({ id: i.id, eventId: i.event_id, sponsorOrgId: i.sponsor_org_id, at: ms(i.at) })); }

/* ---------- notifications ---------- */
export async function listNotifications() {
  if (!(me || (await loadMe()))) return [];
  return (await get("/v1/notifications")).map((n) => ({ id: n.id, orgId: n.org_id, text: n.text, href: n.href, at: ms(n.at), read: n.read }));
}
export async function markNotificationsRead() { if (!(me || (await loadMe()))) return; await post("/v1/notifications/read"); emit({}); }

/* ---------- AI agents: suggestions (proactive matching) and approvals (follow-ups waiting for your OK) ---------- */
const suggestionFrom = (s) => ({ id: s.id, kind: s.kind, eventId: s.event_id, listingId: s.listing_id, score: s.score, band: s.band, similarity: s.similarity,
  reason: (s.reasons || [])[0] || "", status: s.status, createdAt: ms(s.created_at), event: eventFrom(s.event), listing: listingFrom(s.listing), organizer: orgFrom(s.organizer) });
export async function listSuggestions() { await need(); return (await get("/v1/suggestions")).map(suggestionFrom); }
export async function setSuggestionStatus(id, status) { await post(`/v1/suggestions/${encodeURIComponent(id)}`, { status }); emit({}); return true; }
const approvalFrom = (a) => ({ id: a.id, kind: a.kind, requestId: a.request_id, status: a.status, text: a.draft?.text || "", reason: a.draft?.reason || "",
  sponsor: a.draft?.sponsor || "", event: a.draft?.event || "", createdAt: ms(a.created_at) });
export async function listApprovals() { const m = await need(); if (m.user.role !== "organizer") return []; return (await get("/v1/approvals")).map(approvalFrom); }
export async function approveFollowUp(id, text) { await need("organizer"); await post(`/v1/approvals/${encodeURIComponent(id)}/approve`, { text }); emit({}); return true; }
export async function dismissFollowUp(id) { await need("organizer"); await post(`/v1/approvals/${encodeURIComponent(id)}/dismiss`); emit({}); return true; }

/* ---------- live updates: poll a cheap fingerprint and reload when it changes ---------- */
async function check() {
  if (!me || document.hidden) return;
  try {
    const out = await get("/v1/changes", { quiet401: true });
    if (stamp && out.stamp !== stamp) { me = null; emit({ remote: true }); }
    stamp = out.stamp;
  } catch { /* offline for a moment: try again next time */ }
}
function startPolling() {
  clearInterval(poller);
  poller = setInterval(check, 15000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  check();
}
export const _test = { orgFrom, eventFrom, eventTo, listingFrom, listingTo, requestFrom, userFrom };

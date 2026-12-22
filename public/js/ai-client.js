/* js/ai-client.js: the single door to AI. Every screen calls these methods, never a model directly.
   Order: 1) the backend (FastAPI + LangGraph) when AI.serviceUrl is set (the user's token in Authorization: Bearer),
          2) the backend's plain chat endpoint (/api/v1/ai/chat) for text drafts if the structured call failed,
          3) the built-in mock (ai-mock.js), so the demo always works.
   Each method resolves to { data, source: "service" | "vercel" | "mock" }. Shapes: docs/AI_CONTRACT.md. */
import * as mock from "./ai-mock.js";
import { AI } from "./config.js";
import * as api from "./api/index.js";

const cache = new Map();
export let lastSource = AI.serviceUrl ? "service" : "mock";

async function post(path, body) {
  const jwt = await api.authToken();
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 90000);
  const r = await fetch(AI.serviceUrl.replace(/\/$/, "") + path, { signal: ctl.signal,
    method: "POST",
    headers: { "content-type": "application/json", ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) },
    body: JSON.stringify(body),
  }).finally(() => clearTimeout(timer));
  if (!r.ok) { const e = await r.json().catch(() => ({})); throw Object.assign(new Error(e.error || `AI service ${r.status}`), { status: r.status }); }
  return r.json();
}
async function vercel(prompt) {
  const jwt = await api.authToken();
  const r = await fetch("/api/v1/ai/chat", { method: "POST", headers: { "content-type": "application/json", ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) }, body: JSON.stringify({ input: prompt, json: true }) });
  if (!r.ok) throw new Error(`/api/v1/ai/chat ${r.status}`);
  const { text } = await r.json();
  return JSON.parse(text);
}
async function run(name, { service, prompt, local, normalize = (x) => x, key }) {
  if (key && cache.has(key)) return cache.get(key);
  let out = null;
  if (AI.serviceUrl && service) {
    try { out = { data: normalize(await post(service.path, service.body)), source: "service" }; }
    catch (e) { console.warn(`[ai] ${name}: service failed, using the built-in fallback`, e); }
  }
  if (!out && AI.useVercelFallback && prompt) {
    try { out = { data: normalize(await vercel(prompt)), source: "vercel" }; }
    catch (e) { console.warn(`[ai] ${name}: chat fallback failed, using the built-in fallback`, e); }
  }
  if (!out) out = { data: normalize(await local()), source: "mock" };
  lastSource = out.source;
  if (key) cache.set(key, out);
  return out;
}
export const clearCache = (prefix) => { for (const k of [...cache.keys()]) if (!prefix || k.startsWith(prefix)) cache.delete(k); };

/* ---------- normalisers: screens can trust these shapes ---------- */
const str = (x) => (x == null ? "" : String(x));
const arr = (x) => (Array.isArray(x) ? x : []);
const normFields = (d) => ({
  status: d.status === "rejected" ? "rejected" : "valid", reason: str(d.reason), pages: d.pages || null, offers: arr(d.offers),
  fields: arr(d.fields).map((f) => ({ key: str(f.key), label: str(f.label), value: f.value ?? "", sourcePage: f.sourcePage ?? null, quote: str(f.quote), status: f.status === "missing" ? "missing" : "found" })),
  missing: arr(d.missing).map(str),
});
const normText = (d) => ({ text: str(d && d.text) });
const normRank = (d) => arr(d).map((x, i) => ({ id: str(x.id), score: x.score != null ? +x.score || 0 : 100 - i, band: ["Strong", "Good", "Partial"].includes(x.band) ? x.band : "Partial", meets: +x.meets || 0, total: +x.total || 0, reason: str(x.reason) }));

/* Files: with the AI service on, the file is uploaded to the org's private storage folder first and the service gets
   its path. Progress steps are shown from here while the service works (the mock reports its own). */
async function withUpload(input, kind, onStep) {
  if (!AI.serviceUrl || input.path || !input.file || !api.uploadFile) return input;
  onStep && onStep({ step: "check", label: "Checking the file" });
  try { const up = await api.uploadFile(input.file, kind); return up && up.path ? { ...input, path: up.path } : input; }
  catch (e) { console.warn("[ai] upload failed, reading the file in the browser instead", e); return input; }
}
function progress(onStep) {
  if (!onStep || !AI.serviceUrl) return () => {};
  const steps = [{ step: "read", label: "Reading the file", page: 1, pages: 3 }, { step: "read", label: "Reading the file", page: 2, pages: 3 }, { step: "read", label: "Reading the file", page: 3, pages: 3 }, { step: "fill", label: "Filling it in" }];
  let i = 0; onStep(steps[0]);
  const t = setInterval(() => { i = Math.min(i + 1, steps.length - 1); onStep(steps[i]); }, 1800);
  return () => { clearInterval(t); onStep({ step: "missing", label: "Checking what's missing" }); };
}

/* ---------- organizer ---------- */
export async function processProposal(input, { onStep } = {}) {
  input = await withUpload(input, "proposals", onStep);
  const done = input.path ? progress(onStep) : () => {};
  try {
    return await run("processProposal", {
      service: input.path ? { path: "/v1/proposals/process", body: { file_path: input.path } } : null,
      local: () => mock.processProposal(input.file, { onStep }), normalize: (d) => ({ ...normFields(d), path: input.path || null }),
    });
  } finally { done(); }
}
export const describeEvent = (text) => run("describeEvent", {
  service: { path: "/v1/events/describe", body: { text } },
  local: () => mock.describeEvent(text), normalize: normFields,
});
/* One intake, everything filled: the proposal (if any) and the organizer's own words together. The proposal wins
   where it has an answer; the description fills the gaps (marked "From your description"); needs and offers merge.
   Returns the processProposal shape plus { from, file }. The real service can do this in one call later. */
export async function fillEvent({ file = null, text = "" }, { onStep } = {}) {
  let prop = null, desc = null, rejected = null;
  if (file) { prop = (await processProposal({ file }, { onStep })).data; if (prop.status === "rejected") { rejected = prop.reason; prop = null; } }
  if (String(text).trim()) { desc = (await describeEvent(text)).data; if (desc.status === "rejected") { if (!prop) rejected = rejected || desc.reason; desc = null; } }
  if (!prop && !desc) return { data: { status: "rejected", reason: rejected || "Add a proposal or a few lines about your event." } };
  const byKey = new Map();
  for (const f of prop ? prop.fields : []) byKey.set(f.key, f);
  for (const f of desc ? desc.fields : []) {
    const have = byKey.get(f.key);
    if (f.key === "needs" && have && Array.isArray(have.value) && Array.isArray(f.value)) {
      const labels = new Set(have.value.map((n) => n.label.toLowerCase()));
      have.value = [...have.value, ...f.value.filter((n) => !labels.has(n.label.toLowerCase())).map((n) => ({ ...n, source: null }))];
      if (have.status === "missing" && have.value.length) { have.status = "found"; have.via = "description"; }
    } else if (!have || (have.status === "missing" && f.status === "found")) byKey.set(f.key, { ...f, via: prop ? "description" : null });
  }
  const offers = [...new Set([...(prop?.offers || []), ...(desc?.offers || [])])];
  return { data: { status: "valid", pages: prop?.pages || null, fields: [...byKey.values()], offers, from: prop ? "proposal" : "description", warning: file && !prop ? rejected : null } };
}
export const rewriteDescription = (text) => run("rewriteDescription", {
  service: { path: "/v1/events/rewrite-description", body: { text } },
  prompt: `Rewrite this event description for sponsors in 2–3 plain sentences, keeping every fact. Return JSON {"text": "..."}.\n\n${text}`,
  local: () => mock.rewriteDescription(text), normalize: normText,
});
export async function rankListings(eventId) {
  const ev = await api.getEvent(eventId), listings = await api.listPublishedListings();
  return run("rankListings", { key: `rank-l:${eventId}:${ev.updatedAt || ev.createdAt}:${listings.length}`,
    service: { path: "/v1/match/listings", body: { event_id: eventId } },
    local: () => mock.rankListings(ev, listings), normalize: normRank });
}
export async function suggestTiers(eventId, listingId) {
  const ev = await api.getEvent(eventId), listing = await api.getListing(listingId);
  return run("suggestTiers", { key: `tiers:${eventId}:${listingId}`,
    service: { path: "/v1/requests/suggest-tiers", body: { event_id: eventId, listing_id: listingId } },
    local: () => mock.suggestTiers(ev, listing),
    normalize: (d) => {
      const tiers = arr(d.tiers).slice(0, 3).map((t, i) => ({ id: str(t.id) || `t${i + 1}`, name: str(t.name) || `Tier ${i + 1}`, main: !!t.main,
        items: arr(t.items).map((x) => ({ giveId: x.giveId || null, label: str(x.label), qty: x.qty != null ? +x.qty : undefined, value: +x.value || 0, note: str(x.note), suggested: true })),
        returns: arr(t.returns).map((x) => ({ wantId: x.wantId || null, label: str(x.label), qty: +x.qty || 1, suggested: true })) }));
      if (tiers.length && !tiers.some((t) => t.main)) tiers[0].main = true;
      return { tiers, reason: str(d.reason) };
    } });
}
export async function draftNote(draft) {
  const event = await api.getEvent(draft.eventId), listing = await api.getListing(draft.listingId);
  return run("draftNote", {
    service: { path: "/v1/requests/draft-note", body: { event_id: draft.eventId, listing_id: draft.listingId, items: draft.items, returns: draft.returns } },
    prompt: `Write a 2-sentence note from the organizer of "${event.name}" to ${listing.org.name}, asking for: ${draft.items.map((i) => i.label).join(", ")}. Return JSON {"text": "..."}.`,
    local: () => mock.draftNote({ event, listing, items: draft.items, returns: draft.returns }), normalize: normText });
}
export async function draftReport({ requestId, guests, numbers, proofs }) {
  const r = await api.getRequest(requestId);
  return run("draftReport", {
    service: { path: "/v1/reports/draft", body: { request_id: requestId, guests, numbers, photos: proofs } },
    local: () => mock.draftReport({ event: r.event, sponsor: r.sponsor, guests, numbers, proofs }), normalize: normText });
}

/* ---------- sponsor ---------- */
export async function draftListingFromPolicy(input, { onStep, company } = {}) {
  input = await withUpload(input, "policies", onStep);
  const done = input.path ? progress(onStep) : () => {};
  try {
    return await run("draftListingFromPolicy", {
      service: input.path ? { path: "/v1/listings/draft-from-policy", body: { file_path: input.path } } : null,
      local: () => mock.draftListingFromPolicy(input.file, { onStep, company }),
      normalize: (d) => ({ status: d.status === "rejected" ? "rejected" : "valid", reason: str(d.reason), pages: d.pages || null, title: str(d.title), gives: arr(d.gives), wantsBack: arr(d.wantsBack), requirements: arr(d.requirements), tiers: arr(d.tiers), path: input.path || null }),
    });
  } finally { done(); }
}
export const interpretRequirement = (plainText) => run("interpretRequirement", {
  service: { path: "/v1/listings/interpret-requirement", body: { text: plainText } },
  local: () => mock.interpretRequirement(plainText),
  normalize: (d) => ({ label: str(d.label), type: ["yes_no", "number", "choice", "text"].includes(d.type) ? d.type : "text", options: d.options ? arr(d.options) : undefined, rule: d.rule || null }),
});
export const suggestCriteria = (objective) => run("suggestCriteria", {
  service: { path: "/v1/listings/suggest-criteria", body: { objective } },
  local: () => mock.suggestCriteria(objective),
  normalize: (d) => ({ criteria: arr(d.criteria).map((c) => ({ name: str(c.name), description: str(c.description), weight: Math.round(+c.weight || 0) })) }),
});
export async function rankEvents(listingId) {
  const listing = await api.getListing(listingId), events = await api.listOpenEvents();
  return run("rankEvents", { key: `rank-e:${listingId}:${listing.updatedAt}:${events.length}`,
    service: { path: "/v1/match/events", body: { listing_id: listingId } },
    local: () => mock.rankEvents(listing, events), normalize: normRank });
}
export async function scoreRequest(requestId) {
  const r = await api.getRequest(requestId);
  return run("scoreRequest", { key: `score:${requestId}:${r.listing.updatedAt}`,
    service: { path: "/v1/requests/score", body: { request_id: requestId } },
    local: () => mock.scoreRequest(r),
    normalize: (d) => ({ total: Math.max(0, Math.min(100, Math.round(+d.total || 0))), band: d.band || "Partial", criteria: arr(d.criteria), checks: arr(d.checks), recommendation: str(d.recommendation), summary: str(d.summary), questions: arr(d.questions), firstMessage: str(d.firstMessage) }) });
}
export async function draftDecline(requestId) {
  const r = await api.getRequest(requestId);
  return run("draftDecline", {
    service: { path: "/v1/requests/draft-decline", body: { request_id: requestId } },
    prompt: `Write a short, kind message from ${r.listing.org.name} declining a sponsorship request for "${r.event.name}". Return JSON {"text": "..."}.`,
    local: () => mock.draftDecline(r), normalize: normText });
}

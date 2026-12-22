/* Sp-listing: My listing. AI drafts it from the sponsorship policy: what they give, what they want back, requirements
   and suggested tiers. One page with four sections (About / Give / Want back / Requirements) and a section index;
   each section has its own "AI help" (describe a change or upload a file, AI redoes just that section, with undo).
   Requirements in plain words become data rows (interpretRequirement) that appear in the organizer's request form.
   Scoring criteria: AI suggests, weights must total 100, the sponsor adjusts and approves. */
import * as api from "../api/index.js";
import * as ai from "../ai-client.js";
import { esc, attr, money, int, num, uid, clone, addDays, fmtDay } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { aiTag, fromProposal, loading, infoNote, errorBox } from "../ui/components.js";
import { aiHelp, bindAiHelp } from "../ui/ai-help.js";
import { takeFile } from "../lib/pending.js";
import { toast } from "../ui/overlay.js";
import { CATEGORIES, CITIES, UPLOAD } from "../config.js";
import { samplePolicyFile } from "../lib/samples.js";
import { fileKind } from "../lib/file-reader.js";
import { givesLine, giveDetail } from "../lib/format.js";
import { evaluate } from "../lib/fit.js";

const STEPS = ["About", "What you give", "What you want back", "Requirements"];
const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));
let S = null; // { key, L, step, from, file, pendingReq, interpreting, criteriaBusy }

const policyTag = (src) => (src && !src.edited ? fromProposal(src.page, "policy") : "");
const matchFrom = (label) => String(label).toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3 && !["with", "your", "from", "event", "events"].includes(w)).join("|") || null;
const weightSum = () => (S.L.criteria || []).reduce((s, c) => s + num(c.weight), 0);

function blankListing(org) {
  return { title: "", about: "", objective: "", cities: ["Phnom Penh"], closes: 30, gives: [], wants: [], requirements: [], criteria: [], tiers: [], published: false, past: [] };
}
function fromDraft(org, d) {
  const L = blankListing(org);
  L.title = d.title;
  L.gives = d.gives.map((g) => ({ id: uid("g-"), category: g.category, label: g.label, detail: g.detail || "", unit: g.category === "promo" ? "codes" : g.category === "products" ? "items" : "", unitValue: g.unitValue || null, maxQty: g.maxQty || null, max: g.max || 0, value: g.category === "services" ? g.max || 0 : undefined, match: matchFrom(g.label), source: g.sourcePage ? { page: g.sourcePage } : null }));
  L.wants = d.wantsBack.map((w) => ({ id: uid("w-"), label: w.label, starred: !!w.starred, qty: /post/i.test(w.label), match: matchFrom(w.label), source: w.sourcePage ? { page: w.sourcePage } : null }));
  L.requirements = d.requirements.map((r) => toReq(r));
  const cityReq = L.requirements.find((r) => r.rule?.kind === "city");
  if (cityReq) L.cities = cityReq.rule.value;
  L.tiers = d.tiers.map((t) => ({ ...t, suggested: true }));
  return L;
}
function toReq(r) {
  const base = { id: uid("q-"), label: r.label, source: r.sourcePage ? { page: r.sourcePage } : null };
  if (r.rule) return { ...base, type: "rule", rule: r.rule };
  return { ...base, type: r.type, options: r.options, accept: r.type === "yes_no" ? ["yes"] : r.options };
}

/* ---------- the four steps ---------- */
function stepAbout() {
  const L = S.L;
  return `
    <div class="stack gap-6"><h2 class="h2">About your listing</h2><p class="muted">The first thing organizers read. Say what you give and who it's for, in one line.</p></div>
    <div class="field"><div class="field-head"><label class="field-label" for="l-title">Title</label>${S.from === "policy" && !S.edited?.title ? aiTag("Suggested") : ""}</div><input class="input" id="l-title" data-l="title" value="${attr(L.title)}" placeholder="e.g. Ride codes so your guests get there and home"></div>
    <div class="field"><label class="field-label" for="l-about">Description</label><textarea class="textarea" id="l-about" data-l="about" rows="4" placeholder="What you give, the limits, and the events you like to back.">${esc(L.about)}</textarea></div>
    <div class="field"><span class="field-label">Cities you back events in</span><div class="chips">${CITIES.filter((c) => c !== "Online").map((c) => `<button type="button" class="chip" data-city="${attr(c)}" aria-pressed="${L.cities.includes(c)}">${esc(c)}</button>`).join("")}</div></div>
    <div class="grid-2">
      <label class="mini-label">Accept requests for (days)<input class="input" data-l="closes" inputmode="numeric" value="${attr(L.closes)}"></label>
      <label class="mini-label">Budget period<input class="input" data-b="period" value="${attr(L.budget?.period || "")}" placeholder="e.g. Jan–Mar 2027"></label>
    </div>
    <div class="grid-2">
      <label class="mini-label">Budget in kind ($)<input class="input" data-b="inkind" inputmode="numeric" value="${attr(L.budget?.inkind ? money(L.budget.inkind) : "")}" placeholder="Private: only you see it"></label>
      <label class="mini-label">Budget in cash ($)<input class="input" data-b="cash" inputmode="numeric" value="${attr(L.budget?.cash ? money(L.budget.cash) : "")}" placeholder="Private: only you see it"></label>
    </div>
    <div class="field"><label class="field-label" for="l-obj">What you want from sponsoring</label><input class="input" id="l-obj" data-l="objective" value="${attr(L.objective)}" placeholder="e.g. Get students to try our app"><span class="field-sub">AI uses this to suggest how to score requests (step 4).</span></div>`;
}
function giveCard(g, i) {
  const f = (k, label, val, extra = "") => `<label class="mini-label">${label}<input class="input" data-g="${i}" data-k="${k}" value="${attr(val ?? "")}" ${extra}></label>`;
  let fields = "";
  if (g.category === "promo") fields = `<div class="grid-3">${f("detail", "Discount", g.detail, 'placeholder="30% off"')}${f("unitValue", "Up to (per code)", g.unitValue ? money(g.unitValue) : "", 'inputmode="decimal"')}${f("maxQty", "Most codes per event", g.maxQty ? int(g.maxQty) : "", 'inputmode="numeric"')}</div>`;
  if (g.category === "products") fields = `<div class="grid-3">${f("detail", "Note (optional)", g.detail)}${f("unitValue", "Value each", g.unitValue ? money(g.unitValue) : "", 'inputmode="decimal"')}${f("maxQty", "Most per event", g.maxQty ? int(g.maxQty) : "", 'inputmode="numeric"')}</div>`;
  if (g.category === "services" || g.category === "other") fields = `<div class="grid-2">${f("value", "About what it's worth", g.value ? money(g.value) : "", 'inputmode="numeric"')}${f("detail", "Notes (optional)", g.detail)}</div>`;
  if (g.category === "cash") fields = `<div class="grid-2">${f("max", "Most per event", g.max ? money(g.max) : "", 'inputmode="numeric"')}${f("detail", "What it's for (optional)", g.detail)}</div>`;
  return `<div class="ask-item">
    <div class="row between wrap gap-8"><span class="stack gap-6"><span class="tag">${CAT[g.category]}</span><span class="row gap-8 wrap"><input class="input input-title" data-g="${i}" data-k="label" value="${attr(g.label)}" aria-label="Name">${policyTag(g.source)}</span></span><button type="button" class="btn btn-ghost btn-sm" data-g-x="${i}">Remove</button></div>
    ${fields}
  </div>`;
}
function stepGive() {
  return `
    <div class="stack gap-6"><h2 class="h2">What you give</h2><p class="muted">Organizers can only ask for what's here, and never more than your limits.</p></div>
    ${S.L.gives.map(giveCard).join("") || `<p class="muted">Nothing yet. Add what you give:</p>`}
    <div class="row wrap gap-8"><span class="muted small">Add:</span>${CATEGORIES.map((c) => `<button type="button" class="btn btn-ghost btn-sm" data-add-give="${c.id}">+ ${c.label}</button>`).join("")}</div>`;
}
function stepWant() {
  const stars = S.L.wants.filter((w) => w.starred).length;
  return `
    <div class="stack gap-6"><h2 class="h2">What you want back</h2><p class="muted">Star up to 3 things you want most. Organizers see them first, and AI checks requests for them.</p></div>
    <div class="stack gap-8">${S.L.wants.map((w, i) => `<div class="want-row"><button type="button" class="star-btn ${w.starred ? "on" : ""}" data-star="${i}" aria-pressed="${!!w.starred}" aria-label="Want this most" ${!w.starred && stars >= 3 ? "disabled" : ""}>★</button><input class="input" data-w="${i}" value="${attr(w.label)}" aria-label="What you want back">${policyTag(w.source)}<button type="button" class="icon-btn" data-w-x="${i}" aria-label="Remove">${icon("x", 16)}</button></div>`).join("")}</div>
    <form class="row add-row" data-form="want"><input class="input" name="label" placeholder="e.g. Logo on the backdrop"><button type="submit" class="btn btn-ghost">+ Add</button></form>`;
}
const typeLabel = (r) => r.type === "rule" ? { city: "Rule · city", minGuests: "Rule · guests", notice: "Rule · notice", maxTotal: "Rule · total", need: "Rule · need", wantsMost: "Rule · wants" }[r.rule.kind] : { yes_no: "Yes / no question", number: "Number question", choice: "Choice question", text: "Short answer" }[r.type];
function reqRow(r, i) {
  let edit = "";
  if (r.type === "rule" && ["minGuests", "notice", "maxTotal"].includes(r.rule.kind)) edit = `<input class="input input-num" data-rv="${i}" inputmode="numeric" value="${attr(r.rule.kind === "maxTotal" ? money(r.rule.value) : r.rule.value)}" aria-label="Value">`;
  if (r.type === "choice" && r.options) edit = `<span class="muted xs">${esc(r.options.join(" · "))}</span>`;
  return `<div class="req-row"><span class="grow stack gap-4"><span class="row gap-8 wrap"><b>${esc(r.label)}</b>${policyTag(r.source)}</span><span class="row gap-8 wrap"><span class="tag">${typeLabel(r)}</span>${edit}</span></span><button type="button" class="icon-btn" data-r-x="${i}" aria-label="Remove">${icon("x", 16)}</button></div>`;
}
function stepReq() {
  const L = S.L, p = S.pendingReq, sum = weightSum();
  const preview = p ? (p.type === "yes_no" ? `<div class="chips"><span class="chip">Yes</span><span class="chip">No</span></div>` : p.type === "choice" ? `<div class="chips">${(p.options || []).map((o) => `<span class="chip">${esc(o)}</span>`).join("")}</div>` : p.type === "number" ? `<input class="input" disabled placeholder="A number">` : `<input class="input" disabled placeholder="Their answer">`) : "";
  return `
    <div class="stack gap-6"><h2 class="h2">Requirements</h2><p class="muted">Rules decide the checks on every request. Requests that miss one are marked and listed last, never rejected automatically.</p></div>
    <div class="stack gap-8">${L.requirements.map(reqRow).join("") || `<p class="muted">No requirements yet.</p>`}</div>
    <div class="req-add">
      <label class="field-label" for="req-text">Add a requirement in your own words</label>
      <form class="row add-row" data-form="req"><input class="input" id="req-text" name="text" placeholder="e.g. “At least 300 guests”, “Only Phnom Penh or Siem Reap”, “Is the event alcohol-free?”"><button type="submit" class="btn btn-ai" ${S.interpreting ? "disabled" : ""}>${S.interpreting ? '<span class="spinner ai"></span>Reading…' : `${icon("sparkle", 16)}Add`}</button></form>
      ${p ? `<div class="interp">
        <div class="row between wrap"><b>AI understood this as</b>${aiTag("Suggested")}</div>
        <label class="mini-label">Label<input class="input" id="p-label" value="${attr(p.label)}"></label>
        <span class="row gap-8 wrap"><span class="tag">${typeLabel(p.rule ? { type: "rule", rule: p.rule } : p)}</span>${p.rule ? `<span class="muted small">Checked automatically against the event's details.</span>` : `<span class="muted small">Organizers answer this in their request form:</span>`}</span>
        ${p.rule ? "" : preview}
        <div class="row gap-8"><button type="button" class="btn btn-dark btn-sm" data-action="req-save">Save requirement</button><button type="button" class="btn btn-ghost btn-sm" data-action="req-cancel">Cancel</button></div>
      </div>` : ""}
    </div>
    <div class="hr"></div>
    <div class="stack gap-6"><h2 class="h2">How AI scores requests</h2><p class="muted">Each request gets a score out of 100 from these, with the evidence quoted. Weights must add up to 100.</p></div>
    <div class="row add-row"><input class="input" id="crit-obj" value="${attr(L.objective)}" placeholder="What you want from sponsoring, e.g. get students to try our app"><button type="button" class="btn btn-ai" data-action="criteria" ${S.criteriaBusy ? "disabled" : ""}>${S.criteriaBusy ? '<span class="spinner ai"></span>Suggesting…' : `${icon("sparkle", 16)}Suggest criteria`}</button></div>
    ${(L.criteria || []).length ? `<div class="crit-list">${L.criteria.map((c, i) => `<div class="crit"><span class="grow stack gap-4"><input class="input input-title" data-c="${i}" data-ck="name" value="${attr(c.name)}" aria-label="Criterion">${c.suggested ? aiTag("Suggested") : ""}<input class="input input-sub" data-c="${i}" data-ck="description" value="${attr(c.description)}" aria-label="What it means" placeholder="What it means"></span><label class="weight"><input class="input input-num" data-c="${i}" data-ck="weight" inputmode="numeric" value="${attr(c.weight)}" aria-label="Weight">pts</label><button type="button" class="icon-btn" data-c-x="${i}" aria-label="Remove">${icon("x", 16)}</button></div>`).join("")}</div>
      <div class="row between wrap"><button type="button" class="btn btn-ghost btn-sm" data-action="crit-add">+ Add a criterion</button><span class="weight-total ${sum === 100 ? "ok" : "bad"}" id="wsum">${sum === 100 ? icon("check", 16) : icon("alert", 16)} Total ${sum} / 100</span></div>` : `<p class="muted small">No criteria yet. Requests still get the rule checks above.</p>`}`;
}

function view(ctx) {
  const L = S.L;
  const done = [L.title.trim(), L.gives.length, L.wants.length, L.requirements.length].map(Boolean);
  const SEC_HELP = [
    ["Change “About” with AI", "e.g. make the title about students and night rides"],
    ["Change what you give with AI", "e.g. we also give 200 free meal codes, up to $2 each"],
    ["Change what you want back with AI", "e.g. we mostly want a booth and social posts"],
    ["Change your requirements with AI", "e.g. only events in Phnom Penh with 300+ guests"],
  ];
  const body = [stepAbout, stepGive, stepWant, stepReq].map((f, i) => `<section class="panel step-card lst-sec" id="sec-${i}" aria-labelledby="sec-h-${i}">${f().replace('<div class="stack gap-6"><h2 class="h2">', `<div class="step-card-head"><span class="eyebrow grey">Section ${i + 1} of 4</span><h2 class="h2" id="sec-h-${i}">`)}${aiHelp("sec" + i, { title: SEC_HELP[i][0], hint: "Describe the change or upload a file.", placeholder: SEC_HELP[i][1] })}</section>`).join("");
  const sum = weightSum();
  const counts = ctx.reqCounts;
  return `
  <main class="page">
    <div class="page-head-row">
      <div class="page-head"><h1 class="h1">My listing</h1><p class="lead">What organizers see when they look for a sponsor. Changes go live when you publish.</p></div>
      <span class="live-pill ${L.published ? "on" : ""}"><span class="dot"></span>${L.published ? `Live · accepting requests until ${fmtDay(addDays(num(L.closes) || 30))}` : "Draft · hidden from organizers"}</span>
    </div>
    <nav class="step-tabs sec-index" aria-label="Jump to a section">${STEPS.map((s, i) => `<button type="button" data-sec="${i}"><span class="num ${done[i] ? "ok" : ""}">${done[i] ? "✓" : i + 1}</span>${s}</button>`).join("")}</nav>
    <div class="cols">
      <div class="col-main" id="lst">
        ${S.from === "policy" && S.file ? `<div class="ai-note">${icon("sparkle", 20)}<span><b>AI drafted your listing</b> from ${esc(S.file.name)}: ${L.gives.length} things you give, ${L.wants.length} things you want back and ${L.requirements.length} requirements. Check each section, then publish.</span><button type="button" class="btn btn-ghost btn-sm" data-action="replace">Replace file</button></div>` : ""}
        ${body}
        <section class="panel"><div class="form-error" hidden role="alert"></div>
        <div class="foot-actions"><span class="muted small">${done.filter(Boolean).length} of 4 sections filled</span><span class="row gap-8">${L.published ? "" : `<button type="button" class="btn btn-ghost" data-action="save-draft">Save draft</button>`}<button type="button" class="btn btn-dark" data-action="publish" ${sum && sum !== 100 ? "disabled" : ""}>${L.published ? "Publish changes" : "Publish listing"}</button></span></div></section>
      </div>
      <aside class="col-side sticky">
        <b>Organizers see</b>
        <div class="sp-card static">
          <span class="sp-banner">${ctx.org.cover ? `<img src="${esc(ctx.org.cover)}" alt="">` : ""}<span class="logo logo-md sp-logo" style="background:${esc(ctx.org.color)}">${esc(ctx.org.mark)}</span></span>
          <span class="sp-body"><span class="small"><b>${esc(ctx.org.name)}</b> · ${esc(ctx.org.kindLabel || "Sponsor")}</span><span class="sp-title">${esc(L.title || "Your title goes here")}</span><span class="muted small">${esc(givesLine(L) || "What you give shows here")}</span></span>
        </div>
        ${(L.tiers || []).length ? `<div class="panel panel-sm"><div class="row between"><b>Suggested tiers</b>${L.tiers.some((t) => t.suggested) ? aiTag("Suggested") : ""}</div><span class="muted small">Ready-made packages organizers can pick, built from what you give.</span>${L.tiers.map((t, i) => `<div class="tier"><span class="row between"><b>${esc(t.name)}</b><b>${money(t.total)}</b></span><span class="muted small">${esc(t.summary)}</span>${t.suggested ? `<span class="row gap-8"><button type="button" class="btn btn-ghost btn-sm" data-tier-ok="${i}">Keep</button><button type="button" class="btn btn-link btn-sm" data-tier-x="${i}">Remove</button></span>` : ""}</div>`).join("")}</div>` : ""}
        ${counts ? `<div class="panel panel-sm"><b>Your open requests</b><span class="row between small"><span>Meet your requirements</span><b>${counts.meet}</b></span><span class="row between small"><span>Miss a requirement</span><b>${counts.miss}</b></span></div>` : ""}
        <button type="button" class="btn btn-dark btn-lg btn-block" data-action="publish" ${sum && sum !== 100 ? "disabled" : ""}>${L.published ? "Publish changes" : "Publish listing"}</button>
        ${L.published ? `<button type="button" class="btn btn-link" data-action="unpublish" style="align-self:center">Hide my listing</button>` : `<button type="button" class="btn btn-ghost btn-block" data-action="save-draft">Save draft</button>`}
        <span class="muted xs">${sum && sum !== 100 ? "Scoring weights must add up to 100 before you publish. " : ""}Requests already sent keep the rules they were sent under.</span>
      </aside>
    </div>
  </main>`;
}

/* ---------- start: upload the policy ---------- */
function startView(org, busy) {
  return `
  <main class="page">
    <div class="page-head"><h1 class="h1">Set up your listing</h1><p class="lead">Organizers find you through your listing. You check everything before it goes live.</p></div>
    <section class="panel step-card">
      <div class="step-card-head"><h2 class="h2">How do you want to start?</h2><p class="muted">Pick one. AI drafts what you give, what you want back, your rules and two ready-made tiers.</p></div>
      <div id="policy-work">${busy || `
      <div class="choice-grid">
        <section class="choice rec" aria-labelledby="c-up">
          <span class="choice-flag">Fastest</span>
          <span class="choice-ic">${icon("upload", 22)}</span>
          <div class="stack gap-4"><h3 class="h4" id="c-up" style="margin:0">Upload your policy</h3><p class="muted small">Your sponsorship policy or guidelines. AI drafts the whole listing and shows the page each part came from.</p></div>
          <label class="drop drop-sm" id="drop"><span class="btn btn-dark btn-sm">Choose a file</span><span class="muted xs">or drop it here · ${UPLOAD.label}</span><input type="file" accept="${UPLOAD.accept}" class="sr-only" id="policy-file"></label>
          <button type="button" class="link-btn small" style="align-self:flex-start" data-action="sample">No file handy? Try a sample policy</button>
        </section>
        <section class="choice" aria-labelledby="c-ai">
          <span class="choice-ic ai">${icon("sparkle", 22)}</span>
          <div class="stack gap-4"><h3 class="h4" id="c-ai" style="margin:0">Describe it with AI</h3><p class="muted small">What you give, your limits, what you want back.</p></div>
          <textarea class="textarea" id="desc-policy" rows="4" aria-labelledby="c-ai" placeholder="e.g. We give ride codes, 30% off up to $1.50, at most 1,000 per event. We want our logo on tickets. Only Phnom Penh, 300+ guests."></textarea>
          <button type="button" class="btn btn-ai btn-sm" style="align-self:flex-start" data-action="describe">${icon("sparkle", 14)}Draft it with AI</button>
        </section>
        <section class="choice" aria-labelledby="c-me">
          <span class="choice-ic">${icon("file", 22)}</span>
          <div class="stack gap-4"><h3 class="h4" id="c-me" style="margin:0">Fill it in yourself</h3><p class="muted small">Start from an empty listing with four short sections.</p></div>
          ${S.replacing ? `<button type="button" class="btn btn-ghost btn-sm" style="align-self:flex-start;margin-top:auto" data-action="cancel-replace">Keep my current listing</button>` : `<button type="button" class="btn btn-ghost btn-sm" style="align-self:flex-start;margin-top:auto" data-action="blank">Start the listing →</button>`}
        </section>
      </div>`}</div>
      <p class="muted small">Nothing is shown to organizers until you press Publish.</p>
    </section>
  </main>`;
}

export default async function spListing({ session, keep, rerender }) {
  const org = session.org;
  const existing = await api.getMyListing();
  if (!keep || !S || S.key !== (existing?.id || "new") || S.orgId !== org.id) {
    S = existing ? { key: existing.id, L: clone(existing), step: 0, from: org.policy ? "policy" : "manual", file: org.policy, edited: { title: true } } : { key: "new", L: null, step: 0, from: null, edited: {} };
    if (existing) {
      delete S.L.org;
      const cr = (S.L.requirements || []).find((r) => r.rule?.kind === "city");
      S.L.cities = S.L.cities || (cr ? [...cr.rule.value] : [org.city || "Phnom Penh"]);
      S.L.about = S.L.about || ""; S.L.objective = S.L.objective || ""; S.L.criteria = S.L.criteria || []; S.L.tiers = S.L.tiers || [];
      S.L.wants = S.L.wants || []; S.L.gives = S.L.gives || []; S.L.requirements = S.L.requirements || [];
      if (S.L.closes == null) S.L.closes = 30;
    }
    S.orgId = org.id;
  }
  const reqs = await api.listMyRequests();
  const open = reqs.filter((r) => ["sent", "opened"].includes(r.status));
  const reqCounts = existing ? { meet: open.filter((r) => !r.eval.misses.filter((m) => !m.warn).length).length, miss: open.filter((r) => r.eval.misses.filter((m) => !m.warn).length).length } : null;
  const ctx = { org, reqCounts };

  return {
    title: "My listing",
    html: `<div id="lsx">${S.L ? view(ctx) : startView(org)}</div>`,
    mount(root) {
      const host = root.querySelector("#lsx");
      const KEYS = [["title", "about", "cities", "objective"], ["gives"], ["wants"], ["requirements"]];
      const bindHelp = () => { if (!S.L) return; for (let i = 0; i < 4; i++) bindAiHelp(host, "sec" + i, async ({ text, files }) => {
        const file = files[0] || new File([text], "Your notes.txt", { type: "text/plain" });
        const { data } = await ai.draftListingFromPolicy({ file }, { company: org.name });
        if (data.status === "rejected") throw Object.assign(new Error(data.reason), { userMessage: data.reason });
        const d = fromDraft(org, data), before = clone(S.L);
        let changed = 0;
        for (const k of KEYS[i]) { const v = d[k]; if (Array.isArray(v) ? v.length : v) { if (Array.isArray(v) && Array.isArray(S.L[k]) && !/^(cities)$/.test(k)) { const seen = new Set(S.L[k].map((x) => (x.label || "").toLowerCase())); const add = v.filter((x) => !seen.has((x.label || "").toLowerCase())); S.L[k] = [...S.L[k], ...add]; changed += add.length; } else { S.L[k] = v; changed++; } } }
        paint();
        if (!changed) return "AI didn't find anything new for this section. Try saying it differently.";
        toast(`AI updated “${STEPS[i]}”. Check it, then publish.`, { undo: () => { S.L = before; paint(); } });
        return "";
      }); };
      const paint = () => { const y = scrollY; host.innerHTML = S.L ? view(ctx) : startView(org, S.busyHtml); scrollTo(0, y); bindHelp(); };
      const err = (m) => { const e = host.querySelector(".form-error"); if (e) { e.hidden = !m; e.textContent = m || ""; } };

      async function draftFrom(file) {
        const steps = [["check", "Checking the file"], ["read", "Reading the pages"], ["fill", "Drafting your listing"], ["missing", "Checking what's missing"]];
        const show = (cur, label, pct) => { const idx = steps.findIndex((s) => s[0] === cur); S.busyHtml = `<div class="file-chip"><span class="file-ic">${fileKind(file.name) || "FILE"}</span><span class="grow stack gap-6"><span class="row between wrap"><b class="ellipsis">${esc(file.name)}</b><span class="ai-text small strong">${esc(label)}…</span></span><span class="meter ai"><span style="width:${pct}%"></span></span></span></div><ol class="proc-steps">${steps.map(([k, t], i) => `<li class="${i < idx ? "done" : i === idx ? "now" : ""}">${i < idx ? icon("check", 14) : i === idx ? '<span class="spinner ai"></span>' : '<span class="dot"></span>'}<span>${i === idx && k === "read" ? esc(label) : t}</span></li>`).join("")}</ol>`; host.querySelector("#policy-work").innerHTML = S.busyHtml; };
        show("check", "Checking the file", 6);
        const { data } = await ai.draftListingFromPolicy({ file }, { company: org.name, onStep: (s) => show(s.step, s.label, s.step === "check" ? 8 : s.step === "read" ? 10 + Math.round((s.page / s.pages) * 65) : s.step === "fill" ? 85 : 96) });
        S.busyHtml = null;
        if (data.status === "rejected") { host.querySelector("#policy-work").innerHTML = `<div class="reject" role="alert"><span class="state-ic err">${icon("alert", 22)}</span><div class="stack gap-6"><b>We couldn't draft a listing from this file</b><span class="muted">${esc(data.reason)}</span></div><div class="row wrap"><button type="button" class="btn btn-dark" data-action="retry">Try another file</button><button type="button" class="btn btn-ghost" data-action="blank">Fill it in myself</button></div></div>`; return; }
        const prev = S.L || S.replacing;
        S.L = prev ? { ...prev, ...fromDraft(org, data), id: prev.id, published: prev.published, past: prev.past, criteria: prev.criteria || [] } : fromDraft(org, data);
        S.replacing = null;
        S.from = "policy"; S.file = { name: file.name, pages: data.pages }; S.step = 0; S.edited = {};
        await api.updateMyOrg({ policy: { name: file.name, pages: data.pages, uploadedAt: Date.now() } });
        paint(); toast("AI drafted your listing. Check each step, then publish.");
      }
      const bindDrop = () => {
        const input = host.querySelector("#policy-file"), drop = host.querySelector("#drop");
        if (!input) return;
        input.addEventListener("change", () => input.files[0] && draftFrom(input.files[0]));
        ["dragover", "dragenter"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
        ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("over")));
        drop.addEventListener("drop", (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) draftFrom(e.dataTransfer.files[0]); });
      };
      bindDrop();
      bindHelp();
      const fromSignup = !S.L ? takeFile() : null;
      if (fromSignup) draftFrom(fromSignup);

      host.addEventListener("input", (e) => {
        const t = e.target, L = S.L;
        if (!L) return;
        if (t.dataset.l) { L[t.dataset.l] = t.dataset.l === "closes" ? num(t.value) : t.value; if (t.dataset.l === "title") { S.edited.title = true; t.closest(".field").querySelector(".ai-tag")?.remove(); } }
        if (t.dataset.b) { L.budget = { period: "", cash: 0, inkind: 0, ...(L.budget || {}) }; L.budget[t.dataset.b] = t.dataset.b === "period" ? t.value : num(t.value); }
        if (t.dataset.g != null) {
          const g = L.gives[t.dataset.g], k = t.dataset.k;
          g[k] = ["unitValue", "maxQty", "max", "value"].includes(k) ? num(t.value) : t.value;
          if (g.unitValue && g.maxQty) g.max = g.unitValue * g.maxQty;
          if (g.category === "services" || g.category === "other") g.max = g.value;
          if (k === "label") g.match = matchFrom(g.label);
          if (g.source) { g.source.edited = true; t.closest(".ask-item").querySelector(".ai-tag")?.remove(); }
        }
        if (t.dataset.w != null) { const w = L.wants[t.dataset.w]; w.label = t.value; w.match = matchFrom(t.value); if (w.source) { w.source.edited = true; t.parentElement.querySelector(".ai-tag")?.remove(); } }
        if (t.dataset.rv != null) { const r = L.requirements[t.dataset.rv]; r.rule.value = num(t.value); r.label = r.rule.kind === "minGuests" ? `${int(r.rule.value)}+ guests` : r.rule.kind === "notice" ? `${r.rule.value}+ days' notice` : `${money(r.rule.value)} or less in total`; if (r.source) r.source.edited = true; }
        if (t.dataset.c != null) {
          const c = L.criteria[t.dataset.c]; c[t.dataset.ck] = t.dataset.ck === "weight" ? num(t.value) : t.value; c.suggested = false;
          const sum = weightSum(), w = host.querySelector("#wsum");
          if (w) { w.className = `weight-total ${sum === 100 ? "ok" : "bad"}`; w.innerHTML = `${sum === 100 ? icon("check", 16) : icon("alert", 16)} Total ${sum} / 100`; }
          host.querySelectorAll('[data-action="publish"]').forEach((b) => (b.disabled = sum !== 100));
        }
        if (t.id === "crit-obj") L.objective = t.value;
        if (t.id === "p-label" && S.pendingReq) S.pendingReq.label = t.value;
      });
      host.addEventListener("change", (e) => { if (e.target.dataset.rv != null || e.target.dataset.g != null) paint(); });
      host.addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = e.target.dataset.form, input = e.target.querySelector("input"), v = input.value.trim();
        if (!v) return;
        if (f === "want") { S.L.wants.push({ id: uid("w-"), label: v, starred: false, qty: /post/i.test(v), match: matchFrom(v) }); paint(); host.querySelector('[data-form="want"] input').focus(); }
        if (f === "req") {
          S.interpreting = true; paint();
          try { const { data } = await ai.interpretRequirement(v); S.pendingReq = data; }
          catch { toast("AI couldn't read that requirement. Try different words."); }
          S.interpreting = false; paint();
        }
      });
      host.addEventListener("click", async (e) => {
        const t = e.target, L = S.L;
        const sec = t.closest("[data-sec]"); if (sec) { host.querySelector(`#sec-${sec.dataset.sec}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
        const city = t.closest("[data-city]"); if (city) { const c = city.dataset.city; L.cities = L.cities.includes(c) ? L.cities.filter((x) => x !== c) : [...L.cities, c]; const cr = L.requirements.find((r) => r.rule?.kind === "city"); if (cr) { cr.rule.value = L.cities; cr.label = `In ${L.cities.length > 1 ? L.cities.slice(0, -1).join(", ") + " or " + L.cities[L.cities.length - 1] : L.cities[0] || "any city"}`; } paint(); return; }
        const ag = t.closest("[data-add-give]"); if (ag) { const c = ag.dataset.addGive; L.gives.push({ id: uid("g-"), category: c, label: c === "cash" ? "Cash" : c === "promo" ? "Promo codes" : c === "services" ? "A service or space" : c === "other" ? "Name what you give" : "Products", detail: "", unit: c === "promo" ? "codes" : "items", unitValue: null, maxQty: null, max: 0, value: 0, match: c === "cash" ? "cash|prize" : null }); paint(); return; }
        const gx = t.closest("[data-g-x]"); if (gx) { L.gives.splice(+gx.dataset.gX, 1); paint(); return; }
        const st = t.closest("[data-star]"); if (st) { const w = L.wants[+st.dataset.star]; w.starred = !w.starred; paint(); return; }
        const wx = t.closest("[data-w-x]"); if (wx) { L.wants.splice(+wx.dataset.wX, 1); paint(); return; }
        const rx = t.closest("[data-r-x]"); if (rx) { L.requirements.splice(+rx.dataset.rX, 1); paint(); return; }
        const cx = t.closest("[data-c-x]"); if (cx) { L.criteria.splice(+cx.dataset.cX, 1); paint(); return; }
        const tk = t.closest("[data-tier-ok]"); if (tk) { L.tiers[+tk.dataset.tierOk].suggested = false; paint(); return; }
        const tx = t.closest("[data-tier-x]"); if (tx) { L.tiers.splice(+tx.dataset.tierX, 1); paint(); return; }
        const a = t.closest("[data-action]"); if (!a) return;
        const act = a.dataset.action;
        if (act === "sample") draftFrom(samplePolicyFile());
        if (act === "describe") { const text = host.querySelector("#desc-policy").value.trim(); if (text.length < 20) { toast("Write a few lines about what you give and what you want back."); return; } draftFrom(new File([text], "Your description.txt", { type: "text/plain" })); }
        if (act === "retry") paint() || bindDrop();
        if (act === "blank") { S.L = blankListing(org); S.from = "manual"; S.step = 0; paint(); }
        if (act === "replace") { S.replacing = S.L; S.L = null; paint(); bindDrop(); }
        if (act === "cancel-replace") { S.L = S.replacing; S.replacing = null; paint(); }
        if (act === "req-cancel") { S.pendingReq = null; paint(); }
        if (act === "req-save") { const p = S.pendingReq; L.requirements.push(toReq(p)); if (p.rule?.kind === "city") L.cities = p.rule.value; S.pendingReq = null; paint(); toast(p.rule ? "Requirement saved. Every request is checked against it." : "Requirement saved. Organizers now answer it in their request form."); }
        if (act === "criteria") {
          S.criteriaBusy = true; paint();
          const { data } = await ai.suggestCriteria(L.objective || L.title);
          L.criteria = data.criteria.map((c) => ({ ...c, suggested: true }));
          S.criteriaBusy = false; paint();
        }
        if (act === "crit-add") { L.criteria.push({ name: "New criterion", description: "", weight: 0 }); paint(); }
        if (act === "publish" || act === "save-draft" || act === "unpublish") {
          err("");
          try {
            const saved = await api.saveMyListing(L, { publish: act === "publish" ? true : act === "unpublish" ? false : L.published });
            ai.clearCache("score:"); ai.clearCache("rank-");
            S.L = clone(saved); delete S.L.org; S.key = saved.id;
            toast(act === "publish" ? "Published. Organizers can find your listing now." : act === "unpublish" ? "Your listing is hidden. Open requests stay." : "Draft saved.");
            rerender();
          } catch (ex) { err(ex.userMessage || ex.message); toast(esc(ex.userMessage || ex.message)); }
        }
      });
    },
  };
}

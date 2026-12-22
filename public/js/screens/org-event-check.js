/* Org-event-check: steps 2–4 of adding an event (Event · Audience · Needs and offers), one card per step with a
   step bar, like the deployed version. Check what AI filled. Each answer shows "From your proposal · p.N" until the user edits it;
   answers the proposal didn't cover are marked "Not in your proposal". Nothing is saved until "Save". */
import * as api from "../api/index.js";
import * as ai from "../ai-client.js";
import { esc, attr, fmtRange, int, num, fileSize } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { fromProposal, missingTag, aiTag, infoNote } from "../ui/components.js";
import { dialog, toast } from "../ui/overlay.js";
import { getPending, clearPending } from "../lib/pending.js";
import { EVENT_TYPES, CITIES, AUDIENCES, AGES } from "../config.js";
import { eventStepper } from "../ui/event-steps.js";

const KEYS = ["name", "type", "city", "venue", "dates", "description", "guests", "audience", "age", "needs"]; // guests last time is optional
const LABELS = { name: "Event name", type: "Event type", city: "City", venue: "Venue", dates: "Dates", description: "Description", guests: "Expected guests", guestsLast: "Guests last time", audience: "Main audience", age: "Age group", needs: "What you need" };
const COVERS = [["hackathon.jpg", "Hackathon"], ["workshop.jpg", "Workshop or bootcamp"], ["sunrise-run.jpg", "Run or sports"], ["concert.jpg", "Concert or music"], ["food-fair.jpg", "Food fair"], ["startup-weekend.jpg", "Startup event"], ["river-cleanup.jpg", "Community or volunteering"], ["book-fair.jpg", "Book or arts event"]];
const coverFor = (type) => "img/" + ((COVERS.find((c) => c[1] === type) || COVERS[0])[0]);

let S = null;

function fromPending(p) {
  const ev = { name: "", type: "", city: "", venue: "", dateKind: "range", start: "", end: "", description: "", guests: "", guestsLast: "", audience: "", age: "", needs: [], offers: p.offers || [], cover: "", extra: p.extra || [], photos: p.photos || [] };
  const prov = {};
  for (const f of p.fields || []) {
    if (f.key === "dates") { if (f.value) { ev.start = f.value.start; ev.end = f.value.end; ev.dateKind = f.value.end && f.value.end !== f.value.start ? "range" : "one"; } }
    else ev[f.key] = f.value;
    prov[f.key] = { ai: f.status === "found", page: f.sourcePage, quote: f.quote, status: f.status, edited: false, ...(f.via === "description" ? { label: "From your description" } : {}) };
  }
  if (!ev.start) ev.dateKind = p.from === "manual" ? "one" : "not_fixed";
  ev.cover = coverFor(ev.type);
  if (p.from !== "manual") prov.cover = { ai: true, label: "Suggested", status: "found" };
  return { ev, prov, from: p.from, file: p.file || null, isNew: true };
}

const filled = (ev, k) => k === "dates" ? !!ev.start || (ev.dateKind === "not_fixed" && !!S.prov.dates?.edited) : k === "needs" ? (ev.needs || []).some((n) => n.on !== false) : ev[k] !== "" && ev[k] != null;

function tagFor(key) {
  const p = S.prov[key];
  if (p && p.ai && !p.edited) return p.label ? aiTag(p.label) : fromProposal(p.page, S.from === "description" ? "description" : "proposal");
  if (!OPTIONAL.includes(key) && S.from !== "manual" && p && p.status === "missing" && !filled(S.ev, key)) return missingTag(S.from === "description" ? "Not in your description" : "Not in your proposal");
  return "";
}
const head = (key, label, forId, extra = "") => `<div class="field-head"><label for="${forId}" class="field-label">${label}</label><span class="row gap-8" data-tag="${key}">${tagFor(key)}${extra}</span></div>`;
const OPTIONAL = ["guestsLast"];
const isMissing = (key) => !OPTIONAL.includes(key) && S.from !== "manual" && S.prov[key]?.status === "missing" && !filled(S.ev, key);
const combo = (id, key, list, placeholder) => `<input class="input" id="${id}" data-k="${key}" list="${id}-list" value="${attr(S.ev[key] || "")}" placeholder="${attr(placeholder)}" autocomplete="off"><datalist id="${id}-list">${list.map((o) => `<option value="${attr(o)}">`).join("")}</datalist>`;
const sel = (id, key, list, placeholder) => `<select class="select" id="${id}" data-k="${key}"><option value="">${placeholder}</option>${list.map((o) => `<option ${S.ev[key] === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;

const STEP_KEYS = { 1: ["name", "type", "city", "venue", "dates", "description"], 2: ["guests", "audience", "age"], 3: ["needs"] };
const STEP_OF = Object.fromEntries(Object.entries(STEP_KEYS).flatMap(([n, ks]) => ks.map((k) => [k, +n])));
const STEP_INTRO = {
  1: ["The event", "What it is, when and where. Sponsors read this first."],
  2: ["Audience", "Who comes and how many. Sponsors use this to judge reach."],
  3: ["Needs and offers", "What you'd like from sponsors, and what they get back. AI uses this to rank sponsors and build your ask."],
};

function view() {
  const ev = S.ev;
  const done = KEYS.filter((k) => filled(ev, k)).length;
  const aiCount = KEYS.filter((k) => S.prov[k]?.ai).length;
  const missing = KEYS.filter((k) => !filled(ev, k));
  const pct = Math.round((done / KEYS.length) * 100);
  const kindBtn = (k, t) => `<button type="button" class="chip" data-kind="${k}" aria-pressed="${ev.dateKind === k}">${t}</button>`;
  const intro = S.from === "proposal" && !aiCount ? `Filled in from ${esc(S.file?.name || "your proposal")}. Check each step before you save.${missing.length ? ` <b>${missing.length} still to add.</b>` : ""}`
    : S.from === "proposal" ? `AI filled <b>${aiCount} of ${KEYS.length} answers</b> from ${esc(S.file?.name || "your proposal")}. Check each step; the “From your proposal” mark goes once you edit.${missing.length ? ` <b>${missing.length} answer${missing.length > 1 ? "s" : ""} ${missing.length > 1 ? "weren't" : "wasn't"} in the proposal.</b>` : ""}`
    : S.from === "description" ? `AI filled <b>${aiCount} of ${KEYS.length} answers</b> from your description. Check each step; the mark goes once you edit.${missing.length ? ` <b>${missing.length} still to add.</b>` : ""}` : "";
  const states = [{ done: true }, ...[1, 2, 3].map((n) => { const m = STEP_KEYS[n].filter((k) => !filled(ev, k)).length; return { done: !m, missing: m }; })];
  const n = S.step, [title, sub] = STEP_INTRO[n];
  const body = { 1: () => `
        <div class="field">
          <div class="field-head"><span class="field-label">Cover photo</span><span class="row gap-8"><span data-tag="cover">${tagFor("cover")}</span><button type="button" class="btn btn-ghost btn-sm" data-action="cover">Change</button></span></div>
          <img class="cover cover-lg" src="${esc(ev.cover)}" alt="Event cover">
        </div>
        <div class="field ${isMissing("name") ? "missing" : ""}">${head("name", "Event name", "f-name")}<input class="input" id="f-name" data-k="name" value="${attr(ev.name)}" placeholder="e.g. Mekong Youth Hack 2027"></div>
        <div class="grid-2">
          <div class="field ${isMissing("type") ? "missing" : ""}">${head("type", "Event type", "f-type")}${combo("f-type", "type", EVENT_TYPES, "Pick one or type your own")}</div>
          <div class="field ${isMissing("city") ? "missing" : ""}">${head("city", "City", "f-city")}${sel("f-city", "city", CITIES, "Choose a city")}</div>
        </div>
        <div class="field ${isMissing("venue") ? "missing" : ""}">${head("venue", "Venue", "f-venue")}<input class="input" id="f-venue" data-k="venue" value="${attr(ev.venue)}" placeholder="e.g. Raintree Hall, Toul Kork"><span class="field-sub">A rough place is fine if it isn't booked yet.</span></div>
        <div class="field ${isMissing("dates") ? "missing" : ""}">
          <div class="field-head"><span class="field-label">Dates</span><span data-tag="dates">${tagFor("dates")}</span></div>
          <div class="chips" role="group" aria-label="Kind of dates">${kindBtn("one", "One day")}${kindBtn("range", "Several days in a row")}${kindBtn("separate", "Separate dates")}${kindBtn("not_fixed", "Not fixed yet")}</div>
          ${ev.dateKind === "not_fixed" ? "" : `<div class="grid-2">
            <label class="mini-label">${ev.dateKind === "one" ? "Day" : "First day"}<input class="input" type="date" data-k="start" value="${attr(ev.start)}"></label>
            ${ev.dateKind === "one" ? "" : `<label class="mini-label">Last day<input class="input" type="date" data-k="end" value="${attr(ev.end)}"></label>`}
          </div>`}
          <span class="field-sub" id="date-preview">Sponsors see: <b class="ink">${ev.dateKind === "not_fixed" || !ev.start ? "Dates not fixed yet" : fmtRange(ev.start, ev.dateKind === "one" ? ev.start : ev.end)}</b>${ev.dateKind === "separate" ? " (and the days between are free)" : ""}</span>
        </div>
        <div class="field ${isMissing("description") ? "missing" : ""}">
          ${head("description", "Description", "f-desc", `<button type="button" class="btn btn-ai btn-sm" data-action="rewrite">${icon("sparkle", 14)}Rewrite with AI</button>`)}
          <textarea class="textarea" id="f-desc" data-k="description" rows="4" maxlength="800" placeholder="What happens, who comes, and why they need a sponsor.">${esc(ev.description)}</textarea>
          <span class="count" id="desc-count">${(ev.description || "").length}/800</span>
        </div>
`, 2: () => `
        <div class="grid-2">
          <div class="field ${isMissing("guests") ? "missing" : ""}">${head("guests", "Expected guests", "f-guests")}<input class="input" id="f-guests" data-k="guests" inputmode="numeric" value="${attr(ev.guests)}" placeholder="e.g. 600"></div>
          <div class="field ${isMissing("guestsLast") ? "missing" : ""}">${head("guestsLast", "Guests last time (optional)", "f-last")}<input class="input" id="f-last" data-k="guestsLast" inputmode="numeric" value="${attr(ev.guestsLast)}" placeholder="First time? Leave empty"></div>
        </div>
        <div class="grid-2">
          <div class="field ${isMissing("audience") ? "missing" : ""}">${head("audience", "Main audience", "f-aud")}${combo("f-aud", "audience", AUDIENCES, "Pick one or type your own")}</div>
          <div class="field ${isMissing("age") ? "missing" : ""}">${head("age", "Age group", "f-age")}${sel("f-age", "age", AGES, "Choose an age group")}</div>
        </div>
        <div class="hr"></div>
        <div class="stack gap-6"><h3 class="h4" style="margin:0">Anything else sponsors should know <span class="muted small" style="font-weight:400">(optional)</span></h3><p class="muted small">Add your own fields, e.g. “Livestream viewers: 3,000” or “Partner schools: 12”. Sponsors see them with your event.</p></div>
        ${(ev.extra || []).map((x, i) => `<div class="row gap-8 extra-row"><input class="input" data-extra="${i}" data-ef="label" value="${attr(x.label)}" aria-label="Field name" placeholder="Field name"><input class="input grow" data-extra="${i}" data-ef="value" value="${attr(x.value)}" aria-label="Value" placeholder="Value"><button type="button" class="btn btn-ghost btn-sm" data-extra-x="${i}" aria-label="Remove ${attr(x.label)}">${icon("x", 14)}</button></div>`).join("")}
        <form class="row add-row" data-form="extra"><input class="input" name="label" placeholder="Field name" aria-label="New field name"><input class="input grow" name="value" placeholder="Value" aria-label="New field value"><button type="submit" class="btn btn-ghost">+ Add a field</button></form>
`, 3: () => `
        <div class="stack gap-6" id="needs-head"><div class="row between wrap"><h3 class="h3" style="margin:0">What you need from sponsors</h3><span data-tag="needs">${S.prov.needs?.status === "missing" && !filled(ev, "needs") ? tagFor("needs") : ""}</span></div><p class="muted">AI uses this to sort sponsors and to suggest what to ask each one for.</p></div>
        <div class="grid-2 tight">${(ev.needs || []).map((n, i) => `<label class="check-row ${n.on !== false ? "on" : ""}"><input type="checkbox" data-need="${i}" ${n.on !== false ? "checked" : ""}><span class="lbl">${esc(n.label)}</span>${n.source && !n.edited ? fromProposal(n.source.page, S.from === "description" ? "description" : "proposal") : ""}</label>`).join("")}</div>
        <form class="row add-row" data-form="need"><input class="input" name="label" placeholder="Add a need, e.g. Water for runners"><button type="submit" class="btn btn-ghost">+ Add a need</button></form>
        <div class="hr"></div>
        <div class="stack gap-6"><h3 class="h3" style="margin:0">What sponsors get from you</h3><p class="muted small">Sponsors see these as what they can get back. Leave out anything you can't deliver.</p></div>
        <div class="chips">${(ev.offers || []).map((o, i) => `<span class="chip-x">${esc(o)}<button type="button" aria-label="Remove ${attr(o)}" data-offer-x="${i}">${icon("x", 14)}</button></span>`).join("") || `<span class="muted small">Nothing yet.</span>`}</div>
        <form class="row add-row" data-form="offer"><input class="input" name="label" placeholder="e.g. Logo on the backdrop"><button type="submit" class="btn btn-ghost">+ Add</button></form>
` }[n]();
  const saveLabel = S.back ? "Save and go back to your request →" : S.isNew ? "Save and find sponsors →" : "Save changes";
  return `
  <main class="page">
    <div class="page-head"><a class="back" href="#/events">← My events</a><h1 class="h1">${S.isNew ? "Add an event" : "Edit your event"}</h1><p class="lead">${S.isNew ? "Check each step. Every sponsor you ask sees this, so it only needs to be right once." : "Every sponsor you ask sees this."}</p></div>
    ${eventStepper(n, states, { withStart: S.isNew })}
    <div class="cols">
      <div class="col-main">
        ${intro && n === 1 ? `<div class="ai-note">${icon("sparkle", 20)}<span>${intro}</span></div>` : ""}
        <section class="panel step-card">
          <div class="step-card-head"><span class="eyebrow grey">Step ${S.isNew ? n + 1 : n} of ${S.isNew ? 4 : 3}</span><h2 class="h2">${title}</h2><p class="muted">${sub}</p></div>
          ${body}
          <div class="form-error" hidden role="alert"></div>
          <div class="foot-actions">
            ${n > 1 ? `<button type="button" class="btn btn-ghost" data-goto-step="${n - 1}">← Back</button>` : S.isNew ? `<a class="btn btn-ghost" href="#/events/new">← Start</a>` : `<a class="btn btn-ghost" href="${S.back || "#/events"}">Cancel</a>`}
            <span class="row gap-8 wrap">${!S.isNew && n < 3 ? `<button type="button" class="btn btn-ghost" data-action="save">Save changes</button>` : ""}${n < 3 ? `<button type="button" class="btn btn-dark" data-goto-step="${n + 1}">Next: ${STEP_INTRO[n + 1][0]} →</button>` : `<button type="button" class="btn btn-dark" data-action="save">${saveLabel}</button>`}</span>
          </div>
        </section>
      </div>
      <aside class="col-side">
        ${S.from === "proposal" && S.file ? `<div class="panel panel-sm">
          <div class="row"><span class="file-ic">PDF</span><span class="stack"><b class="ellipsis">${esc(S.file.name)}</b><span class="muted xs">${S.file.pages ? `${S.file.pages} pages · ` : ""}${S.file.size ? fileSize(S.file.size) + " · " : ""}read by AI</span></span></div>
          <div class="stack gap-8"><div class="row between small"><b>${done} of ${KEYS.length} answers filled</b><span class="muted">${pct}%</span></div><span class="meter"><span style="width:${pct}%"></span></span></div>
          ${missing.length ? `<span class="warn-line"><span><b>To add:</b> ${missing.map((k) => `<button type="button" class="link-btn" data-goto-step="${STEP_OF[k]}">${LABELS[k].toLowerCase()}</button>`).join(", ")}</span></span>` : `<span class="next-box">${icon("check", 18)}<span>Everything's filled. Give it a last read.</span></span>`}
          <p class="muted small">The proposal is attached to every request, so sponsors can open it too.</p>
        </div>` : `<div class="panel panel-sm"><div class="stack gap-8"><div class="row between small"><b>${done} of ${KEYS.length} answers filled</b><span class="muted">${pct}%</span></div><span class="meter"><span style="width:${pct}%"></span></span></div>${missing.length ? `<span class="warn-line"><span><b>To add:</b> ${missing.map((k) => `<button type="button" class="link-btn" data-goto-step="${STEP_OF[k]}">${LABELS[k].toLowerCase()}</button>`).join(", ")}</span></span>` : ""}</div>`}
        ${infoNote("AI fills, you decide", "Nothing is shown to sponsors until you save the event and send a request.")}
      </aside>
    </div>
  </main>`;
}

const FOCUS = { guests: "#f-guests", dates: '[data-k="start"]', city: "#f-city", needs: '[data-form="need"] input', name: "#f-name" };
const FOCUS_STEP = { guests: 2, dates: 1, city: 1, needs: 3, name: 1 };

export default async function orgEventCheck({ params, query, keep, go }) {
  const back = query.get("back"), focus = query.get("focus");
  if (!keep || !S || S.key !== params.id) {
    if (params.id === "new") {
      const p = getPending("event");
      if (!p) { go("#/events/new"); return null; }
      S = { ...fromPending(p), key: "new" };
    } else {
      const ev = await api.getEvent(params.id);
      const session = await api.getSession();
      if (!ev || ev.orgId !== session.org.id) { go("#/events"); return null; }
      S = { ev: { offers: [], needs: [], ...ev }, prov: ev.fields || {}, from: ev.proposal ? "proposal" : "manual", file: ev.proposal || null, isNew: false, key: params.id };
      for (const k of Object.keys(S.prov)) S.prov[k] = { ...S.prov[k], edited: true }; // saved answers were already checked
    }
  }
  S.back = back && back.startsWith("#/") ? back : null;
  if (!S.step) S.step = 1;
  if (focus && FOCUS_STEP[focus]) S.step = FOCUS_STEP[focus];
  return {
    title: "Check your event",
    html: `<div id="ec">${view()}</div>`,
    mount(root) {
      const host = root.querySelector("#ec");
      const paint = () => { const y = scrollY; host.innerHTML = view(); scrollTo(0, y); };
      if (S.back) host.querySelector(".page-head")?.insertAdjacentHTML("afterend", `<p class="next-box">${icon("info", 20)}<span>Fix it here, then save. You'll go straight back to your request.</span></p>`);
      if (focus && FOCUS[focus]) setTimeout(() => {
        const el = host.querySelector(FOCUS[focus]); if (!el) return;
        const f = el.closest(".field") || el.closest("form") || el; f.classList.add("focus-target", "flash");
        el.scrollIntoView({ behavior: "smooth", block: "center" }); el.focus({ preventScroll: true });
      }, 60);
      const edited = (key) => {
        if (S.prov[key] && !S.prov[key].edited) { S.prov[key].edited = true; }
        const t = host.querySelector(`[data-tag="${key}"]`);
        if (t) t.querySelectorAll(".ai-tag, .tag-missing").forEach((x) => x.remove());
        const f = host.querySelector(`[data-k="${key}"]`)?.closest(".field");
        if (f) f.classList.toggle("missing", isMissing(key));
      };
      host.addEventListener("input", (e) => {
        const x = e.target.dataset.extra;
        if (x != null) { S.ev.extra[x][e.target.dataset.ef] = e.target.value; return; }
        const k = e.target.dataset.k;
        if (!k) return;
        let v = e.target.value;
        if (k === "guests" || k === "guestsLast") v = v ? num(v) : "";
        S.ev[k] = v;
        if (k === "start" || k === "end") {
          if (k === "start" && (!S.ev.end || S.ev.end < v)) S.ev.end = v;
          edited("dates");
          host.querySelector("#date-preview b").textContent = S.ev.start ? fmtRange(S.ev.start, S.ev.dateKind === "one" ? S.ev.start : S.ev.end) : "Dates not fixed yet";
        } else edited(k);
        if (k === "description") host.querySelector("#desc-count").textContent = `${v.length}/800`;
      });
      host.addEventListener("change", (e) => {
        const n = e.target.dataset.need;
        if (n != null) { S.ev.needs[n].on = e.target.checked; S.ev.needs[n].edited = true; e.target.closest(".check-row").classList.toggle("on", e.target.checked); edited("needs"); }
        if (e.target.dataset.k === "type" && S.prov.cover?.ai && !S.prov.cover.edited) { S.ev.cover = coverFor(S.ev.type); paint(); }
      });
      host.addEventListener("submit", (e) => {
        e.preventDefault();
        const f = e.target.dataset.form, input = e.target.querySelector("input"), v = input.value.trim();
        if (f === "extra") { const val = e.target.value.value.trim(); if (!v || !val) { toast("Add a name and a value."); return; } S.ev.extra = [...(S.ev.extra || []), { label: v, value: val }]; paint(); host.querySelector('[data-form="extra"] input').focus(); return; }
        if (!v) return;
        if (f === "need") { S.ev.needs.push({ label: v, on: true, source: null }); edited("needs"); }
        if (f === "offer") S.ev.offers.push(v);
        paint();
        host.querySelector(`[data-form="${f}"] input`).focus();
      });
      host.addEventListener("click", async (e) => {
        const gs = e.target.closest("[data-goto-step]");
        if (gs) { const n = +gs.dataset.gotoStep; if (n === 0) { go("#/events/new"); return; } S.step = n; paint(); host.querySelector(".ev-steps")?.scrollIntoView({ block: "nearest" }); window.scrollTo(0, 0); return; }
        const kind = e.target.closest("[data-kind]");
        if (kind) { S.ev.dateKind = kind.dataset.kind; if (S.ev.dateKind === "one") S.ev.end = S.ev.start; edited("dates"); paint(); return; }
        const exx = e.target.closest("[data-extra-x]");
        if (exx) { S.ev.extra.splice(+exx.dataset.extraX, 1); paint(); return; }
        const ox = e.target.closest("[data-offer-x]");
        if (ox) { S.ev.offers.splice(+ox.dataset.offerX, 1); paint(); return; }
        const a = e.target.closest("[data-action]");
        if (!a) return;
        if (a.dataset.action === "rewrite") {
          const before = S.ev.description;
          if (!before.trim()) { toast("Write a line or two first, then AI can tidy it up."); return; }
          a.disabled = true; a.innerHTML = `<span class="spinner ai"></span>Rewriting…`;
          const { data } = await ai.rewriteDescription(before);
          S.ev.description = data.text || before;
          S.prov.description = { ai: true, label: "Rewritten by AI", status: "found", edited: false };
          paint();
          toast("AI rewrote the description. Check it reads right.", { undo: () => { S.ev.description = before; S.prov.description = { ...S.prov.description, edited: true }; paint(); } });
        }
        if (a.dataset.action === "cover") {
          const { el, close } = dialog("Choose a cover photo", `<div class="cover-pick">${COVERS.map(([f, t]) => `<button type="button" data-cover="img/${f}" class="${S.ev.cover === "img/" + f ? "on" : ""}"><img src="img/${f}" alt="${attr(t)}"><span class="xs">${esc(t)}</span></button>`).join("")}</div><p class="muted xs">Your own photos upload once the real storage is connected.</p>`, { wide: true });
          el.addEventListener("click", (ev) => { const b = ev.target.closest("[data-cover]"); if (!b) return; S.ev.cover = b.dataset.cover; S.prov.cover = { ...(S.prov.cover || {}), edited: true }; close(); paint(); });
        }
        if (a.dataset.action === "save") {
          const err = host.querySelector(".form-error");
          if (!String(S.ev.name).trim()) { S.step = 1; paint(); const er = host.querySelector(".form-error"); er.hidden = false; er.textContent = "Add the event name before you save."; host.querySelector("#f-name").focus(); return; }
          a.disabled = true;
          try {
            const ev = { ...S.ev, end: S.ev.dateKind === "one" ? S.ev.start : S.ev.end, fields: S.prov };
            if (S.file && S.isNew) ev.proposal = { name: S.file.name, size: S.file.size, pages: S.file.pages };
            const saved = await api.saveEvent(ev);
            clearPending("event"); ai.clearCache("rank-l:" + saved.id);
            toast(S.isNew ? `${esc(saved.name)} is saved. Here are the sponsors that fit.` : "Changes saved.");
            S = null;
            go(back && back.startsWith("#/") ? back : `#/find?event=${saved.id}`);
          } catch (ex) { err.hidden = false; err.textContent = ex.userMessage || ex.message; a.disabled = false; }
        }
      });
    },
  };
}

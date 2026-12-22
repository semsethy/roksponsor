/* Org-req-ask: request step 1, "What you ask". AI builds 1–3 named tiers from the sponsor's listing and the event
   (the starred one is "Your ask", the others are cheaper ways to say yes). The organizer renames, edits, adds their
   own items and benefits, or asks AI to change it in plain words. A rules panel shows what's missing, with links
   that lead to the fix. Saved as a draft on every change, and with "Save draft". */
import * as api from "../api/index.js";
import * as ai from "../ai-client.js";
import { esc, attr, int, num, fmtShort, ago } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { stepper, aiTag, aiNote, errorBox, loading } from "../ui/components.js";
import { evaluate } from "../lib/fit.js";
import { giveDetail, fmtMoney, toUsd, currencySwitch } from "../lib/format.js";
import { MAX_TIERS, tierTotal, mainTier, newTier } from "../lib/tiers.js";
import { tierTable } from "../ui/tiers.js";
import { rulesPanel, bindJumps } from "../ui/rules.js";
import { aiHelp, bindAiHelp } from "../ui/ai-help.js";
import { toast } from "../ui/overlay.js";
import { CURRENCY } from "../config.js";

let D = null; // { key, tiers, active, answers, reason, note, noteAi, files, savedAt, manualAt }

export default async function orgReqAsk({ params, query, session, keep, rerender, go }) {
  const eventId = query.get("event");
  const [listing, ev] = await Promise.all([api.getListing(params.listingId), eventId ? api.getEvent(eventId) : null]);
  if (!listing) { go("#/find"); return null; }
  if (!ev) { go(`#/listing/${params.listingId}`); return null; }
  const existing = await api.findRequestFor(ev.id, listing.id);
  if (existing) { go(`#/requests/${existing.id}`); return null; }
  const key = `${ev.id}|${listing.id}`;
  const sp = listing.org.short || listing.org.name;
  const cur = session.user.currency || CURRENCY.default;
  const M = (usd) => fmtMoney(usd, cur);
  const maxRule = listing.requirements.find((r) => r.rule?.kind === "maxTotal");
  const starred = listing.wants.filter((w) => w.starred);
  const dyn = listing.requirements.filter((r) => r.type !== "rule");
  const self = `#/ask/${listing.id}?event=${ev.id}`;

  /* everything the sponsor could get: their wants first, then what the event offers, then the organizer's own */
  const candidates = () => {
    const list = listing.wants.map((w) => ({ key: w.id, wantId: w.id, label: w.label, starred: !!w.starred, qty: !!w.qty }));
    for (const o of ev.offers || []) if (!listing.wants.some((w) => w.match && new RegExp(w.match, "i").test(o)) && !list.some((c) => c.label.toLowerCase() === o.toLowerCase())) list.push({ key: "c:" + o.toLowerCase(), wantId: null, label: o });
    for (const t of D.tiers) for (const r of t.returns) if (!r.wantId && !list.some((c) => c.key === "c:" + r.label.toLowerCase())) list.push({ key: "c:" + r.label.toLowerCase(), wantId: null, label: r.label });
    return list;
  };
  const retKey = (r) => r.wantId || "c:" + r.label.toLowerCase();
  const active = () => D.tiers.find((t) => t.id === D.active) || D.tiers[0];
  const asReq = () => { const m = mainTier(D); return { tiers: D.tiers, items: m.items, returns: m.returns, answers: D.answers }; };

  const savedLine = () => D.manualAt ? `Saved ${ago(D.manualAt)}` : D.savedAt ? `Saved automatically ${ago(D.savedAt)}` : "Not saved yet";

  const itemCard = (it, idx) => {
    const g = listing.gives.find((x) => x.id === it.giveId);
    if (!g) return `<div class="ask-item custom">
        <div class="row between wrap gap-8"><span class="row gap-8"><span class="tag">Your idea</span><b>Something else you'd like</b></span><button type="button" class="btn btn-ghost btn-sm" data-remove="${idx}">Remove</button></div>
        <div class="grid-2">
          <label class="mini-label">What it is<input class="input" data-i="${idx}" data-f="label" value="${attr(it.label)}" placeholder="For example: a booth at your Phnom Penh office"></label>
          <label class="mini-label">Roughly worth (${cur})<input class="input" data-i="${idx}" data-f="value" inputmode="numeric" value="${attr(cur === "KHR" ? Math.round(it.value * CURRENCY.khrPerUsd) : it.value)}"></label>
        </div>
        <span class="muted xs">${esc(sp)} doesn't list this, so it's marked as your idea. They can still say yes.</span></div>`;
    const tooMany = g.maxQty && num(it.qty) > g.maxQty, tooMuch = g.category === "cash" && num(it.value) > g.max;
    return `<div class="ask-item">
      <div class="row between wrap gap-8"><span class="stack gap-6"><span class="row gap-8 wrap"><b>${esc(g.label)}</b>${it.suggested && !it.edited ? aiTag("Suggested") : ""}</span><span class="muted small">${esc(giveDetail(g))}</span></span><button type="button" class="btn btn-ghost btn-sm" data-remove="${idx}">Remove</button></div>
      <div class="grid-2">
        ${g.maxQty ? `<label class="mini-label">Number of ${esc(g.unit || "items")}<input class="input ${tooMany ? "bad" : ""}" data-i="${idx}" data-f="qty" inputmode="numeric" value="${attr(it.qty)}"></label>` : `<label class="mini-label">${g.category === "cash" ? "Amount" : "Worth"} (${cur})<input class="input ${tooMuch ? "bad" : ""}" data-i="${idx}" data-f="value" inputmode="numeric" value="${attr(cur === "KHR" ? Math.round(it.value * CURRENCY.khrPerUsd) : it.value)}"></label>`}
        <label class="mini-label">${g.category === "cash" ? "What it pays for (optional)" : g.category === "services" ? "When you need it (optional)" : "How you'll use them (optional)"}<input class="input" data-i="${idx}" data-f="note" value="${attr(it.note || "")}"></label>
      </div>
      ${tooMany ? `<span class="err-text">${esc(sp)} gives up to ${int(g.maxQty)} ${esc(g.unit)}.</span>` : tooMuch ? `<span class="err-text">${esc(sp)} gives up to ${M(g.max)} in cash.</span>` : g.maxQty && it.value ? `<span class="muted small" data-worth="${idx}">Worth up to ${M(it.value)}</span>` : ""}
    </div>`;
  };

  const view = () => {
    if (!D || D.loading) return `<section class="panel">${aiNote(`<span class="row gap-10"><span class="spinner ai"></span>AI is building tiers from ${esc(sp)}'s listing for ${esc(ev.name)}…</span>`)}${loading("Reading the listing and your event")}</section>`;
    if (D.error) return `<section class="panel">${errorBox(D.error, "retry-suggest")}<button type="button" class="btn btn-ghost" data-action="blank">Start from blank</button></section>`;
    const t = active(), main = mainTier(D);
    const total = tierTotal(main);
    const over = maxRule && total > maxRule.rule.value ? total - maxRule.rule.value : 0;
    const gotStar = starred.filter((w) => main.returns.some((r) => r.wantId === w.id)).length;
    const notIn = listing.gives.filter((g) => !t.items.some((i) => i.giveId === g.id));
    const cands = candidates();
    return `
    ${D.reason ? aiNote(`<b>AI built ${D.tiers.length === 1 ? "a tier" : `${D.tiers.length} tiers`} for you.</b> ${esc(D.reason)}`, `<span class="row gap-8 wrap"><button type="button" class="btn btn-ghost btn-sm" data-action="resuggest">${icon("refresh", 14)}Suggest again</button><button type="button" class="btn btn-ghost btn-sm" data-action="blank">Start from blank</button></span>`) : ""}
    <section class="panel step-card">
      <div class="step-card-head" id="tiers"><span class="eyebrow grey">Part 1</span><h2 class="h2">Your tiers</h2><p class="muted">Give ${esc(sp)} up to ${MAX_TIERS} ways to say yes. The starred tier is what you ask for; the others are cheaper choices.</p></div>
      ${aiHelp("tiers", { title: "Change it in your words", hint: "Tell AI what to change, or upload your sponsorship deck.", placeholder: "For example: add a cheaper tier with only the ride codes, and offer them a booth" })}

      <div class="tier-strip" role="tablist" aria-label="Tiers">
        ${D.tiers.map((x) => `<button type="button" role="tab" class="tier-tab ${x.id === t.id ? "on" : ""}" aria-selected="${x.id === t.id}" data-tier="${x.id}"><span class="tt-n">${x.main ? "★ " : ""}${esc(x.name || "Untitled tier")}</span><span class="muted xs">${tierTotal(x) ? M(tierTotal(x)) : "Empty"}</span></button>`).join("")}
        ${D.tiers.length < MAX_TIERS ? `<button type="button" class="tier-tab add" data-action="add-tier">${icon("plus", 14)}Add a tier</button>` : ""}
      </div>

      <div class="tier-edit">
        <div class="row between wrap gap-8">
          <label class="mini-label grow">Tier name<input class="input" id="tier-name" value="${attr(t.name)}" placeholder="For example: Ride partner"></label>
          <span class="row gap-8 wrap">${t.main ? `<span class="star-tag">★ Your ask</span>` : `<button type="button" class="btn btn-ghost btn-sm" data-action="make-main">★ Make this your ask</button>`}${D.tiers.length > 1 ? `<button type="button" class="btn btn-ghost btn-sm" data-action="remove-tier">Remove tier</button>` : ""}</span>
        </div>
        <h3 class="h4" style="margin:0">What ${esc(sp)} gives</h3>
        ${t.items.map(itemCard).join("") || `<p class="muted">Nothing in this tier yet. Add something ${esc(sp)} gives:</p>`}
        <div class="row wrap gap-8"><span class="muted small">Add:</span>${notIn.map((g) => `<button type="button" class="btn btn-ghost btn-sm" data-add="${g.id}">+ ${esc(g.label)}</button>`).join("")}<button type="button" class="btn btn-ghost btn-sm" data-action="add-custom">+ Something else</button></div>

        <h3 class="h4" style="margin:0" id="returns">What ${esc(sp)} gets in return</h3>
        <div class="grid-2 tight">${cands.map((c) => { const r = t.returns.find((x) => retKey(x) === c.key); return `<label class="check-row ${r ? "on" : ""}"><input type="checkbox" data-ret="${attr(c.key)}" ${r ? "checked" : ""}><span class="lbl">${esc(c.label)}</span>${c.starred ? `<span class="star-tag">★ ${esc(sp)} wants this</span>` : ""}${!c.wantId ? `<span class="tag">Your offer</span>` : ""}${c.qty && r ? `<span class="qty"><input class="input" data-retq="${attr(c.key)}" value="${attr(r.qty || 1)}" aria-label="How many" inputmode="numeric">posts</span>` : ""}</label>`; }).join("")}</div>
        <form class="row gap-8" data-form="custom-ret"><input class="input grow" name="label" placeholder="Offer something else, e.g. a speaking slot" aria-label="Offer something else"><button class="btn btn-ghost btn-sm">Add</button></form>
      </div>

    </section>
    ${D.tiers.length > 1 ? `<section class="panel step-card"><div class="step-card-head"><span class="eyebrow grey">Part 2</span><h2 class="h2">Compare your tiers</h2><p class="muted">This is how ${esc(sp)} will see them.</p></div>${tierTable(D.tiers, { cur, sp })}</section>` : ""}

    ${dyn.length ? `<section class="panel step-card"><div class="step-card-head"><span class="eyebrow grey">Part ${D.tiers.length > 1 ? 3 : 2}</span><h2 class="h2">${esc(sp)} also asks</h2><p class="muted">${esc(sp)} added these questions to their listing. Your answers are checked against their rules.</p></div>
        ${dyn.map((r) => `<div class="field" data-q="${r.id}"><label class="field-label">${esc(r.label)}</label>${r.type === "yes_no" ? `<div class="chips">${["yes", "no"].map((v) => `<button type="button" class="chip" data-ans="${r.id}" data-v="${v}" aria-pressed="${D.answers[r.id] === v}">${v === "yes" ? "Yes" : "No"}</button>`).join("")}</div>` : r.type === "choice" ? `<div class="chips">${(r.options || []).map((v) => `<button type="button" class="chip" data-ans="${r.id}" data-v="${attr(v)}" aria-pressed="${D.answers[r.id] === v}">${esc(v)}</button>`).join("")}</div>` : `<input class="input" data-anstext="${r.id}" ${r.type === "number" ? 'inputmode="numeric"' : ""} value="${attr(D.answers[r.id] || "")}">`}</div>`).join("")}</section>` : ""}

    <section class="panel">
      <div class="totals">
        <span class="stack"><span class="muted small">You're asking for (★ ${esc(main.name)})</span><b class="big-num" id="total">${M(total)}</b></span>
        <span class="stack"><span class="muted small">${esc(sp)} gets</span><b class="h4" style="margin:0">${gotStar} of the ${starred.length} things they want most</b></span>
      </div>
      ${over ? `<p class="next-box warn">${icon("alert", 20)}<span>Your ask is ${M(over)} over ${esc(sp)}'s ${M(maxRule.rule.value)} limit. You can still send it: it'll be marked, never rejected automatically. ${D.tiers.some((x) => !x.main && tierTotal(x) && tierTotal(x) <= maxRule.rule.value) ? "Your cheaper tier fits, so they can pick that." : `<button type="button" class="link-btn" data-action="add-smaller">Add a tier that fits →</button>`}</span></p>` : ""}
      <div class="foot-actions">
        <a class="btn btn-ghost" href="#/listing/${listing.id}?event=${ev.id}">Back</a>
        <span class="row gap-8 wrap"><span class="muted xs" id="saved">${savedLine()}</span><button type="button" class="btn btn-ghost" data-action="save">Save draft</button><button type="button" class="btn btn-dark" data-action="next" ${main.items.length ? "" : "disabled"}>Next: Review and send →</button></span>
      </div>
    </section>`;
  };

  const sideView = () => {
    if (!D || D.loading || D.error) return "";
    const e = evaluate(ev, listing, asReq());
    return `${rulesPanel(e, { sp, ev, listing, onAsk: true, back: self })}
      <div class="panel panel-sm"><div class="row"><img class="thumb-sm" src="${esc(ev.cover)}" alt=""><span class="stack"><b>${esc(ev.name)}</b><span class="muted small">${fmtShort(ev.start, ev.end)} · ${esc(ev.city)} · ${int(ev.guests)} ${esc((ev.audience || "guests").toLowerCase())}</span></span></div>
      <a class="btn btn-ghost btn-sm" style="align-self:flex-start" href="#/events/${ev.id}/check?back=${encodeURIComponent(self)}">Edit event</a></div>
      <div class="panel panel-sm"><span class="row between gap-8"><b class="small">Show amounts in</b>${currencySwitch(cur)}</span><span class="muted xs">Everything is kept in US dollars; riel is shown at ${int(CURRENCY.khrPerUsd)} ៛ to $1.</span></div>`;
  };

  return {
    title: `Request to ${listing.org.name}`,
    html: `
    <main class="page">
      <a class="back" href="#/listing/${listing.id}?event=${ev.id}">← ${esc(listing.org.name)}</a>
      <div class="page-head"><h1 class="h1">Request to ${esc(listing.org.name)}</h1><p class="lead">For <b class="ink">${esc(ev.name)}</b> · ${esc(sp)}'s listing closes in ${listing.closes} days</p></div>
      ${stepper(["What you ask", "Review and send"], 0)}
      <div class="cols"><div id="ask" class="col-main">${view()}</div><aside class="col-side sticky" id="side">${sideView()}</aside></div>
    </main>`,
    async mount(root) {
      const host = root.querySelector("#ask"), side = root.querySelector("#side");
      const paint = () => { const y = scrollY; host.innerHTML = view(); side.innerHTML = sideView(); bindAiHelp(host, "tiers", aiChange); scrollTo(0, y); };
      const paintSide = () => { side.innerHTML = sideView(); };
      let timer = null;
      const save = async (manual = false) => {
        clearTimeout(timer);
        const s = await api.saveRequestDraft(ev.id, listing.id, { tiers: D.tiers, answers: D.answers, reason: D.reason, note: D.note, noteAi: D.noteAi, files: D.files, currency: cur, manualAt: D.manualAt }, { manual });
        D.savedAt = s.savedAt; if (manual) D.manualAt = s.savedAt;
        const el = host.querySelector("#saved"); if (el) el.textContent = savedLine();
      };
      const saveSoon = () => { clearTimeout(timer); timer = setTimeout(() => save(), 400); };
      async function suggest() {
        D = { key, loading: true }; paint();
        try {
          const { data } = await ai.suggestTiers(ev.id, listing.id);
          D = { key, tiers: data.tiers.map((t) => ({ ...t, items: t.items.map((i) => ({ ...i })), returns: t.returns.map((r) => ({ ...r })) })), answers: {}, reason: data.reason };
          D.active = mainTier(D).id; await save();
        } catch (e) { D = { key, error: "AI couldn't suggest tiers right now." }; }
        paint();
      }
      async function aiChange({ text }) {
        const before = JSON.parse(JSON.stringify(D.tiers));
        const low = text.toLowerCase();
        let did = [];
        if (/cheap|small|smaller|budget|less|lower/.test(low) && D.tiers.length < MAX_TIERS) { addSmaller(); did.push("added a cheaper tier"); }
        const offer = text.match(/offer (?:them )?(?:an? )?([^,.]+)/i);
        if (offer) { const t = active(); const label = offer[1].trim().replace(/^./, (c) => c.toUpperCase()); if (!t.returns.some((r) => r.label.toLowerCase() === label.toLowerCase())) { t.returns.push({ wantId: null, label, qty: 1 }); did.push(`offered “${label}”`); } }
        const rename = text.match(/(?:call|name|rename) (?:it|this|the tier)? ?["“]?([^"”,.]+)/i);
        if (rename) { active().name = rename[1].trim(); did.push(`renamed the tier`); }
        if (!did.length) { const { data } = await ai.suggestTiers(ev.id, listing.id); D.tiers = data.tiers; D.active = mainTier(D).id; did.push("rebuilt your tiers"); }
        await save(); paint();
        toast(`AI ${did.join(" and ")}.`, { undo: async () => { D.tiers = before; D.active = mainTier(D).id; await save(); paint(); } });
        return "";
      }
      function addSmaller() {
        const m = mainTier(D), unit = m.items.find((i) => i.qty) || m.items[0];
        const t = newTier(D.tiers.some((x) => x.name === "Supporter") ? "Friend" : "Supporter");
        if (unit) { const g = listing.gives.find((x) => x.id === unit.giveId); const it = { ...unit, suggested: true, edited: false }; if (it.qty) { it.qty = Math.max(50, Math.round(it.qty * 0.6 / 50) * 50); it.value = Math.round(it.qty * (g?.unitValue || unit.value / unit.qty)); } else it.value = Math.round(it.value * 0.5); t.items = [it]; }
        t.returns = m.returns.filter((r) => starred.some((w) => w.id === r.wantId)).slice(0, 2).map((r) => ({ ...r, qty: 1 }));
        D.tiers.push(t); D.active = t.id;
      }

      if (!keep || !D || D.key !== key) {
        const saved = await api.getRequestDraft(ev.id, listing.id);
        if (saved && saved.tiers && saved.tiers.length) { D = { key, answers: {}, ...saved }; D.active = mainTier(D).id; paint(); } else await suggest();
      } else paint();
      bindJumps(root);

      host.addEventListener("input", (e) => {
        const t = e.target, tier = active();
        if (t.id === "tier-name") { tier.name = t.value; const tab = host.querySelector(`[data-tier="${tier.id}"] .tt-n`); if (tab) tab.textContent = (tier.main ? "★ " : "") + (t.value || "Untitled tier"); saveSoon(); return; }
        if (t.dataset.i != null) {
          const it = tier.items[t.dataset.i], g = listing.gives.find((x) => x.id === it.giveId);
          it.edited = true;
          if (t.dataset.f === "qty") { it.qty = num(t.value); it.value = Math.round(it.qty * (g?.unitValue || 0)); }
          else if (t.dataset.f === "value") it.value = toUsd(t.value, cur);
          else if (t.dataset.f === "label") it.label = t.value;
          else it.note = t.value;
          host.querySelector("#total").textContent = M(tierTotal(mainTier(D)));
          const w = host.querySelector(`[data-worth="${t.dataset.i}"]`); if (w) w.textContent = `Worth up to ${M(it.value)}`;
          t.closest(".ask-item").querySelector(".ai-tag")?.remove();
        }
        if (t.dataset.retq != null) { const r = tier.returns.find((x) => retKey(x) === t.dataset.retq); if (r) r.qty = Math.max(1, num(t.value)); }
        if (t.dataset.anstext) D.answers[t.dataset.anstext] = t.value;
        saveSoon();
      });
      host.addEventListener("change", (e) => {
        const t = e.target;
        if (t.dataset.i != null && t.dataset.f !== "note") { save(); paint(); } // re-check limits and the rules
        if (t.id === "tier-name") paint();
        if (t.dataset.anstext) paintSide();
        if (t.dataset.ret != null) {
          const tier = active(), c = candidates().find((x) => x.key === t.dataset.ret);
          if (t.checked) tier.returns.push({ wantId: c.wantId, label: c.label, qty: 1 });
          else tier.returns = tier.returns.filter((r) => retKey(r) !== t.dataset.ret);
          save(); paint();
        }
      });
      host.addEventListener("submit", (e) => {
        if (e.target.dataset.form !== "custom-ret") return;
        e.preventDefault();
        const label = e.target.label.value.trim(); if (!label) return;
        const tier = active();
        if (!tier.returns.some((r) => r.label.toLowerCase() === label.toLowerCase())) tier.returns.push({ wantId: null, label, qty: 1 });
        save(); paint();
      });
      host.addEventListener("click", async (e) => {
        const rm = e.target.closest("[data-remove]"), add = e.target.closest("[data-add]"), ans = e.target.closest("[data-ans]"), tab = e.target.closest("[data-tier]"), a = e.target.closest("[data-action]");
        const tier = D && D.tiers ? active() : null;
        if (tab) { D.active = tab.dataset.tier; paint(); return; }
        if (rm) { tier.items.splice(+rm.dataset.remove, 1); save(); paint(); return; }
        if (add) { const g = listing.gives.find((x) => x.id === add.dataset.add); tier.items.push(g.maxQty ? { giveId: g.id, label: g.label, qty: Math.min(g.maxQty, 100), value: Math.round(Math.min(g.maxQty, 100) * g.unitValue), note: "" } : { giveId: g.id, label: g.label, value: g.category === "cash" ? Math.min(g.max, 500) : g.value || g.max, note: "" }); save(); paint(); return; }
        if (ans) { D.answers[ans.dataset.ans] = ans.dataset.v; save(); paint(); return; }
        if (!a) return;
        const act = a.dataset.action;
        if (act === "blank") { D = { key, tiers: [{ id: "t1", name: "Partner", main: true, items: [], returns: [] }], active: "t1", answers: {}, reason: "" }; save(); paint(); }
        if (act === "resuggest" || act === "retry-suggest") { ai.clearCache(`tiers:${ev.id}:${listing.id}`); suggest(); }
        if (act === "add-custom") { tier.items.push({ giveId: null, custom: true, label: "", value: 0, note: "" }); paint(); host.querySelector('.ask-item.custom:last-of-type [data-f="label"]')?.focus(); }
        if (act === "add-tier") { const t = newTier(`Tier ${D.tiers.length + 1}`); D.tiers.push(t); D.active = t.id; save(); paint(); host.querySelector("#tier-name")?.select(); }
        if (act === "add-smaller") { addSmaller(); save(); paint(); host.querySelector("#tiers")?.scrollIntoView({ behavior: "smooth" }); }
        if (act === "make-main") { D.tiers.forEach((x) => (x.main = x.id === tier.id)); save(); paint(); toast(`“${esc(tier.name)}” is now your ask.`); }
        if (act === "remove-tier") {
          const before = JSON.parse(JSON.stringify(D.tiers));
          D.tiers = D.tiers.filter((x) => x.id !== tier.id); if (!D.tiers.some((x) => x.main)) D.tiers[0].main = true; D.active = mainTier(D).id;
          save(); paint(); toast(`Removed “${esc(tier.name)}”.`, { undo: () => { D.tiers = before; D.active = tier.id; save(); paint(); } });
        }
        if (act === "save") { await save(true); toast("Draft saved. Find it any time in My requests → Drafts."); }
        if (act === "next") {
          D.tiers.forEach((t) => (t.items = t.items.filter((i) => i.giveId || i.label.trim())));
          const open = dyn.filter((r) => D.answers[r.id] == null || String(D.answers[r.id]).trim() === "");
          if (open.length) { paint(); root.querySelectorAll("[data-q]").forEach((f) => f.classList.toggle("missing", open.some((r) => r.id === f.dataset.q))); root.querySelector(`[data-q="${open[0].id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }); toast(`Answer ${esc(sp)}'s ${open.length === 1 ? "question" : `${open.length} questions`} first.`); return; }
          const empty = D.tiers.filter((t) => !t.items.length && !t.main);
          if (empty.length) D.tiers = D.tiers.filter((t) => t.items.length || t.main);
          await save(); go(`#/ask/${listing.id}/review?event=${ev.id}`);
        }
      });
      side.addEventListener("click", async (e) => {
        const c = e.target.closest("[data-currency]");
        if (c && c.dataset.currency !== cur) { await save(); await api.updateMyProfile({ currency: c.dataset.currency }); rerender(); }
      });
    },
  };
}

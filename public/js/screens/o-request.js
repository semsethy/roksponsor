/* js/screens/o-request.js */
/* New request: step 0 "Do you already have a proposal?", then Event, Audience, Benefits and ask, then Review and send.
   The organizer never sees a score: only what's missing and the sponsor's hard rules, as ticks and crosses. */
(function () {
  const { esc, icon, money, date, dateRange, toast, route, aiTag, khr } = EF.ui;
  const st = () => EF.store.get();
  const L = () => st().listing;
  const D = () => st().draft;
  const SN = () => esc(EF.SN(D())); // the sponsor this draft goes to
  const pc = () => EF.score.precheck(D(), L());
  const sentMine = () => { const m = EF.store.mine(); return m && m.status ? m : null; };
  const num = (v) => Number(v) || 0;

  const STEPS = [{ n: 0, t: "Proposal" }, { n: 1, t: "Event" }, { n: 2, t: "Audience" }, { n: 3, t: "Benefits and ask" }];
  function stepState(n, c) {
    if (n === 0) return D().source ? "done" : "";
    if (c.missing.some((m) => m.step === n)) return "";
    return c.broken.some((r) => r.step === n) ? "issue" : "done";
  }

  /* rules keep the 0-based step index; people see the number on the tabs (index + 1) */
  const stepBtn = (n) => `<button type="button" class="btn btn-sm btn-ghost" data-act="goto" data-n="${n}" aria-label="Go to step ${n + 1}, ${STEPS[n].t}">Step ${n + 1}</button>`;
  /* ---------- "Before you send": shared by the form and Review and send ---------- */
  function checklist(c, links) {
    const go = (n) => (links && n ? stepBtn(n) : "");
    const li = (state, text, now, n) => {
      const ic = { ok: "circle-check", no: "circle-x", wait: "circle-dashed" }[state];
      const sr = { ok: "met", no: "not met", wait: "not filled in yet" }[state];
      return `<li class="check ${state}">${icon(ic, "icon-sm")}<span class="grow">${text}<span class="sr-only">, ${sr}</span>${now ? `<span class="now">${esc(now)}</span>` : ""}</span>${state === "ok" ? "" : go(n)}</li>`;
    };
    const details = c.missing.length ? c.missing.map((m) => li("wait", `${esc(m.label)} <span class="muted">missing</span>`, "", m.step)).join("") : li("ok", "All required details", "", 0);
    const rules = c.rules.map((r) => li(r.ok === null ? "wait" : r.ok ? "ok" : "no", esc(r.label), r.ok === false ? r.now : "", r.step)).join("");
    return `<div class="stack-3"><h3 class="checks-h">Details</h3><ul class="checklist">${details}</ul></div>
      <div class="stack-3"><h3 class="checks-h">${SN()}’s rules</h3><ul class="checklist">${rules}</ul></div>`;
  }
  /* what the AI would still add: a scheme, past numbers, benefits the sponsor often asks for */
  function worthAdding() {
    const d = D();
    if (!d.source) return "";
    const g = EF.ai.gaps(d, L());
    if (!g.length) return "";
    const btn = (x) => x.id === "scheme" ? `<button type="button" class="btn btn-sm btn-ai" data-act="suggest">${icon("sparkles", "icon-sm")}Suggest</button>`
      : x.benefit ? `<button type="button" class="btn btn-sm" data-act="addben" data-id="${x.benefit}">${icon("plus", "icon-sm")}Add</button>`
      : stepBtn(x.step);
    return `<div class="stack-3 worth"><div class="row between"><h3 class="checks-h">Still worth adding</h3>${aiTag()}</div>
      <ul class="checklist">${g.map((x) => `<li class="check tip">${icon("lightbulb", "icon-sm")}<span class="grow">${esc(x.label)}<span class="now">${esc(x.hint)}</span></span>${btn(x)}</li>`).join("")}</ul></div>`;
  }

  /* ---------- field helpers ---------- */
  const REQ = ["name", "dateFrom", "venue", "description", "contact", "guests"];
  const ERR = { name: "Add the event name.", dateFrom: "Pick the first day.", venue: "Add the venue.", description: "Describe the event in a few sentences.", contact: "Add a contact name.", guests: "Add how many guests you expect." };
  const deckTag = (k) => { const p = D().fromDeck && D().fromDeck[k]; return p ? `<span class="deck-tag">${icon("file-text", "icon-xs")}From your deck${Number(p) ? ` · p.${p}` : ""}</span>` : ""; };
  function input(k, label, attrs = "", help = "") {
    const d = D(), req = REQ.includes(k);
    return `<div class="field"><div class="label-row"><label for="f-${k}">${label}${req ? "" : ' <span class="opt">(optional)</span>'}</label>${deckTag(k)}</div>
      <input class="input" id="f-${k}" data-f="${k}" value="${esc(d[k])}" ${attrs} ${req ? "required" : ""} ${help ? `aria-describedby="h-${k}"` : ""}>
      ${help ? `<p class="help" id="h-${k}">${help}</p>` : ""}<p class="error-text" id="e-${k}" hidden>${icon("circle-x", "icon-sm")}${ERR[k] || "Fill this in."}</p></div>`;
  }
  function select(k, label, options) {
    return `<div class="field"><div class="label-row"><label for="f-${k}">${label}</label>${deckTag(k)}</div><select class="select" id="f-${k}" data-f="${k}">${options.map((o) => `<option ${D()[k] === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></div>`;
  }

  /* ---------- step 0: do you already have a proposal? ---------- */
  const OK_EXT = /\.(pdf|pptx|txt|md|docx)$/i;
  const MAX_MB = 15;
  let fileErr = "", reading = null; // reading: { name, slides, stage } while the deck reader works
  const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  function stepZero() {
    const d = D();
    if (reading) return `<div class="stack reading" aria-live="polite" aria-busy="true"><h2 class="row-2">${icon("sparkles")}Reading ${esc(reading.name)}…</h2>
      <ol class="read-steps live">${[reading.slides ? `Reading ${reading.slides} page${reading.slides > 1 ? "s" : ""}` : "Opening the file", "Filling in the form", `Checking what ${SN()} still needs`].map((t, i) => `<li class="${i < reading.stage ? "done" : i === reading.stage ? "now" : ""}">${icon(i < reading.stage ? "circle-check" : "circle-dashed", "icon-sm")}<span>${esc(t)}</span></li>`).join("")}</ol>
      <div class="skel" aria-hidden="true"><i></i><i></i><i></i><i></i></div></div>`;
    const p = d.proposal;
    const info = p ? (p.deck ? `Read · ${EF.DECKS[p.deck].slides.length} slides` : p.slides && p.slides.length ? `Read · ${p.slides.length} page${p.slides.length > 1 ? "s" : ""}` : "Attached · fill the form yourself") : "";
    const chip = p ? `<div class="file-chip">${icon("file-check")}<div class="grow"><p class="strong file-name">${esc(p.name)}</p><p class="small muted">${info}</p></div>
      <button type="button" class="btn btn-sm btn-ghost" data-act="rmdeck">${icon("x", "icon-sm")}Remove</button></div>` : "";
    return `<div class="stack">
      <h2>Do you already have a proposal?</h2>
      <div class="choice-grid">
        <section class="choice" aria-labelledby="c-yes">
          <span class="choice-ic">${icon("upload")}</span>
          <div><h3 id="c-yes">Yes, upload it</h3><p class="small muted">AI reads it and fills the form.</p></div>
          ${chip || `<div class="dropzone" data-drop aria-label="Drop your proposal here">
            <div class="row-wrap"><label class="btn btn-sm btn-primary" for="f-deck">${icon("paperclip", "icon-sm")}Choose file</label><input class="sr-only" id="f-deck" type="file" accept=".pdf,.pptx,.docx,.txt,.md,application/pdf" aria-describedby="deck-err"></div>
            <p class="small muted">PDF, PowerPoint (.pptx) or Word (.docx), up to ${MAX_MB} MB. Or drop it here.</p></div>`}
          <p class="error-text" id="deck-err" role="alert" ${fileErr ? "" : "hidden"}>${icon("circle-x", "icon-sm")}<span>${esc(fileErr)}</span></p>
        </section>
        <section class="choice" aria-labelledby="c-no">
          <span class="choice-ic">${icon("pen-line")}</span>
          <div><h3 id="c-no">No, start here</h3><p class="small muted">Fill the form. We make the slides for you.</p></div>
          <div class="row-wrap"><button type="button" class="btn btn-sm" data-act="manual">Start the form${icon("arrow-right", "icon-sm")}</button>
          <button type="button" class="btn btn-sm btn-ghost" data-act="assist" data-flow="draft">${icon("sparkles", "icon-sm")}Let AI draft it</button></div>
        </section>
      </div>
    </div>`;
  }
  /* any file: the sample decks use their prepared read; everything else goes through the deck reader */
  async function attach(file) {
    if (!file) return;
    if (!OK_EXT.test(file.name)) fileErr = `${file.name} isn’t a PDF, PowerPoint (.pptx) or Word (.docx) file.`;
    else if (file.size > MAX_MB * 1048576) fileErr = `${file.name} is ${kb(file.size)}. The limit is ${MAX_MB} MB.`;
    else {
      fileErr = "";
      EF.files.set(file.name, URL.createObjectURL(file)); EF.blobs.set(file.name, file);
      /* keep the original in storage so the sponsor can open it */
      EF.cloud.upload(file, "decks").then((path) => {
        EF.uploads.set(file.name, path);
        EF.store.set((s) => { if (s.draft.proposal && s.draft.proposal.name === file.name) s.draft.proposal.path = path; }, { quiet: true });
      }).catch(() => toast(`${esc(file.name)} couldn’t be stored. ${SN()} will see the form but not the original file.`));
      const deck = EF.deckFor(file.name);
      if (deck) return readSample(deck, file);
      return readAny(file);
    }
    EF.ui.render({ sameRoute: true, keepScroll: true });
    document.querySelector("#f-deck")?.focus();
  }
  const paint = () => EF.ui.render({ sameRoute: true, keepScroll: true });
  function readSample(deck, file) {
    const Dk = EF.DECKS[deck];
    reading = { name: file ? file.name : Dk.file, slides: Dk.slides.length, stage: 0 };
    paint();
    const step = matchMedia("(prefers-reduced-motion: reduce)").matches ? 100 : 550;
    setTimeout(() => { reading.stage = 1; paint(); }, step);
    setTimeout(() => { reading.stage = 2; paint(); }, step * 2);
    setTimeout(() => { reading = null; EF.store.useDeck(deck, file); window.scrollTo(0, 0); toast("Filled from your deck. Check each step."); }, step * 3);
  }
  async function readAny(file) {
    reading = { name: file.name, slides: 0, stage: 0 };
    paint();
    try {
      const text = await EF.reader.extract(file);
      reading.slides = text.pages.length; reading.stage = 1; paint();
      const res = await EF.reader.toRequest(text, file, L(), D());
      reading.stage = 2; paint();
      await new Promise((r) => setTimeout(r, 350));
      reading = null;
      if (!res || !res.fill || !Object.keys(res.fill).length) {
        EF.store.attachOther(file);
        toast(`Attached ${esc(file.name)}, but no event details were found in it. Fill in the form.`);
        return;
      }
      EF.store.useRead(res, file);
      window.scrollTo(0, 0);
      toast(`Filled from ${esc(file.name)}${res.by === "live" ? " by AI" : ""}. Check each step.`);
    } catch (e) {
      reading = null;
      EF.store.attachOther(file);
      toast(`Attached ${esc(file.name)}. It couldn’t be read (${esc(e && e.message ? e.message : "unknown error")}). Fill in the form.`);
    }
  }

  /* ---------- step 3: package tiers ----------
     The organizer groups what the sponsor gives (asks) and what it gets (benefits) into tiers they name themselves,
     and marks the one they ask the sponsor for. One tier is open at a time; asks and benefits are added from dropdowns
     and shown as compact cards and chips. A KHR | USD switch changes every amount on this step. */
  let curTier = null, schemeWhy = "", tierWhy = "";
  const benOpen = {}; // benefit groups start folded; each remembers what the user did
  const R = EF.KHR_PER_USD;
  const tiers = () => EF.tiersOf(D());
  const openTier = () => tiers().find((t) => t.id === curTier) || EF.mainTier(D());
  /* what to change for a tier: the draft itself for the tier asked for, else its entry in draft.tiers */
  const tierRef = (s, id) => { const o = id === s.draft.tierFor ? s.draft : s.draft.tiers.find((t) => t.id === id); if (!o.ask) o.ask = EF.emptyAsk(); if (!o.benefits) o.benefits = {}; return o; };
  const usd = () => D().cur === "USD";
  const fmt = (u) => EF.tiers.fmt(u, D().cur);
  /* the three kinds of ask, named by what this sponsor offers */
  const ASKS_ = () => {
    const A = L().asks, item = (A.subs.label || "In-kind items").replace(/^\w/, (c) => c.toUpperCase());
    return {
      promo: { ic: "ticket", t: "Promo codes", sub: `In-kind · codes guests use on ${EF.productsOf(L()).join(", ") || "the sponsor’s products"}` },
      subs: { ic: "award", t: item, sub: `In-kind · worth about ${money(A.subs.unitValue || 10)} each` },
      cash: { ic: "banknote", t: "Cash", sub: "For brand or CSR visibility" },
    };
  };
  /* what this sponsor offers at all: an organizer can only ask for these */
  const offered = (k) => { const A = L().asks; return k === "promo" ? EF.productsOf(L()).length > 0 : !!(A[k] && A[k].on); };

  function calc(p) {
    const v = EF.score.promoValue(p);
    if (!v.khr) return `<p class="calc muted small">Fill the discount, cap and number of codes to see the value.</p>`;
    const main = usd() ? money(v.usd) : khr(v.khr), alt = usd() ? khr(v.khr) : money(v.usd);
    return `<p class="calc"><span><b class="num">Up to ${main}</b> <span class="muted">≈ ${alt}</span></span><span class="muted">Reaches about ${v.people.toLocaleString()} people</span></p>`;
  }
  /* shown values follow the switch; stored values stay cap in KHR and cash in USD */
  const shown = (path, v) => (v === "" || v == null ? "" : path === "promo.cap" && usd() ? +(v / R).toFixed(2) : path === "cash.amount" && !usd() ? Math.round(v * R) : v);
  const stored = (path, v) => (v === "" ? "" : path === "promo.cap" && usd() ? Math.round(v * R) : path === "cash.amount" && !usd() ? Math.round((v / R) * 100) / 100 : v);

  function askCard(t, k) {
    const a = t.ask, A = L().asks;
    const aField = (path, label, attrs, pre = "", post = "") => { const [x, f] = path.split("."); return `<div class="field"><label for="a-${x}-${f}">${label}</label><div class="prefix ${post ? "suffix" : ""}">${pre ? `<span>${pre}</span>` : ""}<input class="input" id="a-${x}-${f}" data-a="${path}" type="number" inputmode="decimal" value="${esc(shown(path, a[x][f]))}" ${attrs}>${post ? `<span>${post}</span>` : ""}</div></div>`; };
    const money2 = (path, label) => (usd() ? aField(path, label, `min="0" step="${path === "promo.cap" ? "0.25" : "100"}"`, "$") : aField(path, label, `min="0" step="${path === "promo.cap" ? "500" : "100000"}"`, "", "KHR"));
    let body = "";
    if (k === "promo") {
      const svcs = EF.svcIds(a.promo);
      body = `<div class="ask-body stack-3">
        <fieldset class="svc-pick"><legend class="label">Products <span class="opt">(tick one or more)</span></legend>
          <div class="svc-grid">${[...new Set([...EF.productsOf(L()), ...svcs])].map((s) => `<label class="opt-card svc-opt"><input type="checkbox" data-svc="${esc(s)}" ${svcs.includes(s) ? "checked" : ""}>${icon("tag", "icon-sm")}<span>${esc(s)}</span></label>`).join("")}</div>
          <p class="help">One set of codes, usable on each product you tick.</p></fieldset>
        <div class="cols-4">${aField("promo.pct", "Discount", 'min="1" max="100"', "", "%")}${money2("promo.cap", "Cap per use")}${aField("promo.codes", "Number of codes", 'min="0" step="50"')}${aField("promo.perUser", "Uses per person", 'min="1" max="10"')}</div>
        <div class="calc-row"><div id="calc">${calc(a.promo)}</div><button type="button" class="btn btn-sm btn-ai" data-act="suggest" data-t="${t.id}">${icon("sparkles", "icon-sm")}Suggest a scheme</button>
          ${schemeWhy ? `<p class="calc-why small">${aiTag()}<span>${esc(schemeWhy)}</span></p>` : ""}</div></div>`;
    }
    if (k === "subs") body = `<div class="ask-body cols-2">${aField("subs.count", `How many ${esc(EF.itemLabel(a))}`, 'min="1" max="100"')}<div class="field"><label for="a-subs-purpose">What they’re for</label><input class="input" id="a-subs-purpose" data-a="subs.purpose" value="${esc(a.subs.purpose)}" placeholder="e.g. Prizes for the pitch winners…"></div></div>`;
    if (k === "cash") body = `<div class="ask-body stack-3"><div class="cols-2">${money2("cash.amount", "Amount")}<div class="field"><label for="a-cash-note">What it pays for</label><input class="input" id="a-cash-note" data-a="cash.note" value="${esc(a.cash.note)}" placeholder="e.g. Stage and sound…"></div></div>
        <div class="seg" role="group" aria-label="What the sponsor gets for cash"><button type="button" data-aseg="cash.purpose" data-v="csr" aria-pressed="${a.cash.purpose === "csr"}">CSR visibility</button><button type="button" data-aseg="cash.purpose" data-v="brand" aria-pressed="${a.cash.purpose === "brand"}">Brand visibility</button></div></div>`;
    const X = ASKS_()[k];
    return `<div class="ask-card on" data-askcard="${k}"><div class="ask-head"><span class="ask-ic">${icon(X.ic)}</span><span class="grow"><b>${X.t}</b><span class="small muted">${X.sub}</span></span>
      <button type="button" class="btn btn-sm btn-ghost btn-icon" data-act="rmask" data-k="${k}" aria-label="Remove ${X.t.toLowerCase()} from ${esc(t.name)}">${icon("x", "icon-sm")}</button></div>${body}</div>`;
  }

  /* "Other" is one free-text extra that always belongs to the tier asked for: typed in that tier,
     it moves with "Make this your ask" (it lives on the draft, like the asked tier's benefits). */
  function otherField(t) {
    const other = String(D().other || "").trim(), mainName = esc(tiers().find((x) => x.main).name || "your ask");
    if (t.main) return `<div class="field ben-other"><label for="f-other">Other <span class="opt">(optional)</span></label><input class="input" id="f-other" data-f="other" maxlength="100" value="${esc(D().other)}" placeholder="e.g. A rest area for drivers…" autocomplete="off" aria-describedby="f-other-h"><p class="help" id="f-other-h">Anything not listed above. It stays with the tier you ask ${SN()} for.</p></div>`;
    return `<p class="small muted ben-other">${other ? `Other: “${esc(other)}” goes with your ask to ${SN()} (${mainName}).` : `Something not listed? Add it under Other in your ask to ${SN()} (${mainName}).`}</p>`;
  }

  function tierEditor(t, many) {
    const Ls = L(), ben = t.benefits || {};
    const onAsks = ["promo", "subs", "cash"].filter((k) => t.ask[k].on), offAsks = ["promo", "subs", "cash"].filter((k) => !t.ask[k].on && offered(k));
    const groups = EF.BENEFIT_GROUPS.map((g) => ({ id: g.id, label: g.label, icon: g.icon, items: g.items }));
    if ((Ls.customBenefits || []).length) groups.push({ id: "custom", label: `Also on ${EF.SN(D())}’s list`, icon: "list-checks", items: Ls.customBenefits });
    const picked = EF.allBenefits(Ls).filter((b) => ben[b.id]);
    const chip = (b) => `<li class="ben-chip"><span class="grow">${esc(b.label)}</span>
      ${b.qty ? `<input class="input qty-input" type="number" min="1" max="50" data-q="${b.id}" value="${esc(ben[b.id])}" aria-label="How many ${b.qty}"><span class="small muted qty-u">${esc(b.qty)}</span>` : ""}
      <button type="button" class="btn btn-sm btn-ghost btn-icon" data-act="rmben" data-id="${b.id}" aria-label="Remove ${esc(b.label.toLowerCase())}">${icon("x", "icon-sm")}</button></li>`;
    return `<div class="tier-ed stack-6" id="tier-ed">
      <div class="tier-ed-head">
        <div class="field grow"><label for="t-name">Tier name</label><input class="input" id="t-name" data-tname value="${esc(t.name)}" maxlength="30" autocomplete="off" placeholder="e.g. Gold…"></div>
        ${t.main ? `<span class="tt-ask tt-ask-lg">${icon("star", "icon-sm")}Your ask to ${SN()}</span>` : `<button type="button" class="btn btn-sm" data-act="asktier" data-id="${t.id}">${icon("star", "icon-sm")}Make this your ask</button>`}
      </div>
      <section class="stack-3" aria-labelledby="give-h"><div class="row between"><h3 id="give-h" class="tier-h">${SN()} gives</h3>${t.main ? deckTag("ask") : ""}</div>
        ${onAsks.map((k) => askCard(t, k)).join("") || `<p class="small muted">Nothing yet. Add what you ask ${SN()} for in this tier.</p>`}
        ${offAsks.length ? `<div class="add-row"><label class="sr-only" for="add-ask">Add an ask to ${esc(t.name)}</label><select class="select add-sel" id="add-ask" data-addask><option value="">+ Add an ask</option>${offAsks.map((k) => `<option value="${k}">${esc(ASKS_()[k].t)}</option>`).join("")}</select></div>` : ""}
      </section>
      <section class="stack-3" aria-labelledby="get-h"><div class="row between"><h3 id="get-h" class="tier-h">${SN()} gets <span class="ben-count ${picked.length ? "on" : ""}">${picked.length} picked</span></h3>${t.main ? deckTag("benefits") : ""}</div>
        ${picked.length ? `<ul class="ben-chips" aria-label="Benefits in ${esc(t.name)}">${picked.map(chip).join("")}</ul>` : `<p class="small muted">Nothing yet. Tick what ${SN()} gets in this tier below.</p>`}
        <div class="ben-groups">${groups.map((g) => { const k = g.items.filter((b) => ben[b.id]).length; const open = !!benOpen[g.id];
          return `<details class="ben-group" data-bg="${g.id}" ${open ? "open" : ""}><summary><span class="ben-sum-t">${icon(g.icon, "icon-sm")}${esc(g.label)}</span><span class="ben-count ${k ? "on" : ""}">${k ? `${k} picked` : `${g.items.length} options`}</span>${icon("chevron-down", "icon-sm ben-chev")}</summary>
            <fieldset><legend class="sr-only">${esc(g.label)}</legend><div class="opt-grid">${g.items.map((b) => `<label class="opt-card ben-opt"><input type="checkbox" data-b="${b.id}" ${ben[b.id] ? "checked" : ""}><span class="opt-text"><span>${esc(b.label)}</span>${b.sub ? `<span class="small muted">${esc(b.sub)}</span>` : ""}</span></label>`).join("")}</div></fieldset></details>`; }).join("")}</div>
        ${otherField(t)}
      </section>
      ${many ? `<div class="tier-ed-foot"><button type="button" class="btn btn-sm btn-ghost btn-danger-text" data-act="rmtier" data-id="${t.id}">${icon("x", "icon-sm")}Remove ${esc(t.name || "this tier")}</button></div>` : ""}
    </div>`;
  }

  const pillSum = (t) => { const v = EF.tierValue(t.ask); return v.total ? fmt(v.total) : "No ask yet"; };
  function tiersBlock() {
    const ts = tiers(), t = openTier(), many = ts.length > 1;
    curTier = t.id;
    return `<section class="stack" aria-labelledby="tiers-h">
      <div class="row-wrap between"><h2 id="tiers-h">Packages</h2>
        <div class="seg seg-cur" role="group" aria-label="Show amounts in"><button type="button" data-act="cur" data-v="KHR" aria-pressed="${!usd()}">KHR</button><button type="button" data-act="cur" data-v="USD" aria-pressed="${usd()}">USD</button></div></div>
      <p class="small muted tier-lead">Group what you ask for and what ${SN()} gets into tiers. ${SN()} reviews the tier you ask for and sees the others. ${deckTag("tiers")}</p>
      <div class="tier-bar">
        <div class="tier-strip-wrap">
          <div class="tier-strip" id="tier-strip" role="group" aria-label="Tiers">
            ${ts.map((x) => `<button type="button" class="tier-pill" data-act="opentier" data-id="${x.id}" aria-pressed="${x.id === t.id}"><span class="tier-pill-n">${x.main ? icon("star", "icon-xs tier-star") : ""}<span data-pill-name="${x.id}">${esc(x.name || "Untitled tier")}</span></span><span class="tier-pill-v num" data-pill-sum="${x.id}">${pillSum(x)}</span>${x.main ? `<span class="sr-only">, your ask to ${SN()}</span>` : ""}</button>`).join("")}
          </div>
          <button type="button" class="strip-more prev" data-act="tierscroll" data-d="-1" tabindex="-1" aria-label="Scroll the tiers back" hidden>${icon("chevron-left", "icon-sm")}</button>
          <button type="button" class="strip-more next" data-act="tierscroll" data-d="1" tabindex="-1" aria-label="Scroll to more tiers" hidden>${icon("chevron-right", "icon-sm")}</button>
        </div>
        <div class="tier-acts">
          <button type="button" class="btn btn-sm btn-ghost" data-act="addtier">${icon("plus", "icon-sm")}Add tier</button>
          <button type="button" class="btn btn-sm btn-ai" data-act="suggesttiers">${icon("sparkles", "icon-sm")}Suggest tiers</button>
        </div>
      </div>
      ${tierWhy ? `<p class="calc-why tier-why small">${aiTag()}<span>${esc(tierWhy)}</span></p>` : ""}
      ${tierEditor(t, many)}
      ${many ? `<section class="stack-3" aria-labelledby="cmp-h"><h3 id="cmp-h" class="tier-h">Compare tiers</h3><div id="tier-cmp">${EF.tiers.table(D(), L(), D().cur)}</div></section>` : ""}
      <p class="small muted">Rates use ${R.toLocaleString()} KHR = $1 <span class="tag sample">demo rate</span></p>
    </section>`;
  }

  function stepBody(n) {
    const d = D(), Ls = L();
    if (n === 0) return stepZero();
    if (n === 1) return `<div class="stack">
      <h2>The event</h2>
      ${input("name", "Event name", 'autocomplete="off"')}
      <div class="cols-2">${select("type", "Event type", EF.typesOf(Ls))}${input("venue", "Venue", 'autocomplete="off"')}</div>
      <div class="cols-2">${input("dateFrom", "First day", 'type="date"')}${input("dateTo", "Last day", `type="date" min="${esc(d.dateFrom)}"`, "Same day for a one-day event.")}</div>
      <div class="field"><div class="label-row"><label for="f-description">Description</label>${deckTag("description")}</div>
        <textarea class="textarea" id="f-description" data-f="description" rows="5" maxlength="1200" required aria-describedby="h-description">${esc(d.description)}</textarea>
        <p class="help" id="h-description">What happens, who it’s for, why it matters. ${SN()} reads this.</p><p class="error-text" id="e-description" hidden>${icon("circle-x", "icon-sm")}${ERR.description}</p></div>
      <div class="cols-2">${input("contact", "Contact name", 'autocomplete="name"')}${input("contactRole", "Contact role")}</div>
    </div>`;
    if (n === 2) return `<div class="stack">
      <h2>Audience</h2>
      <div class="cols-2">${input("guests", "Expected guests", 'type="number" min="0" inputmode="numeric"')}${input("lastYear", "Guests last time", 'type="number" min="0" inputmode="numeric"')}</div>
      <div class="cols-2">${select("audience", "Main audience", EF.AUDIENCES)}${select("age", "Main age group", EF.AGES)}</div>
    </div>`;
    return tiersBlock();
  }

  function aside(c) {
    return `<div class="card card-pad stack" aria-live="polite">
      <h2 class="h3">Before you send</h2>
      ${checklist(c, false)}
      ${worthAdding()}
      <a class="btn btn-block ${c.canSend ? "btn-primary" : ""}" href="#/o/check">Review and send${icon("arrow-right", "icon-sm")}</a>
    </div>`;
  }
  const todoLine = (c) => (c.todo ? `<b>${c.todo} thing${c.todo > 1 ? "s" : ""}</b> to sort out` : "Ready to send");
  const mcheck = (c) => `${icon(c.todo ? "circle-dashed" : "circle-check", `icon ${c.todo ? "" : "ok"}`)}<span class="grow small">${todoLine(c)}</span><a class="btn btn-sm" href="#/o/check">Review</a>`;

  function formView() {
    const s = st(), c = pc(), n = s.draftStep;
    const sent = sentMine();
    const tabs = STEPS.map((x) => { const ss = stepState(x.n, c); return `<button type="button" class="step-tab ${x.n === n ? "" : ss}" data-act="step" data-n="${x.n}" ${x.n === n ? 'aria-current="step"' : ""}><span class="n">${ss === "done" && x.n !== n ? icon("check", "icon-sm") : x.n + 1}</span><span class="t">${x.t}</span><span class="sr-only">${ss === "issue" ? ", breaks a rule" : ""}</span></button>`; }).join("");
    const src = D().source === "deck" && D().proposal ? `<span class="small muted row-2">${icon("file-check", "icon-sm")}Filled from ${esc(D().proposal.name)}</span>` : D().source === "assistant" ? `<span class="small muted row-2">${icon("sparkles", "icon-sm")}Drafted with Ask RokSponsor</span>` : `<span class="small muted row-2">${icon("check", "icon-sm")}Draft saved</span>`;
    return `<div class="page">
      <div class="page-head"><div><h1>Request to ${SN()}</h1><p class="lead">Your proposal, in the format ${SN()} reads. <a href="#/o/sponsors">Change sponsor</a></p></div>${src}</div>
      ${sent ? `<div class="callout info">${icon("info")}<span>Sent on ${date(sent.sent)}. <a href="#/o/requests">Track it in My requests</a>, or <button type="button" class="link-btn" data-act="newdraft">start another request</button>.</span></div>` : ""}
      <nav class="steps steps-4" aria-label="Form steps">${tabs}</nav>
      <div class="mscore card" id="mcheck" role="status">${mcheck(c)}</div>
      <div class="layout-aside">
        <form class="card" id="reqform" novalidate>
          <fieldset ${sent ? "disabled" : ""}><div class="card-body">${stepBody(n)}</div></fieldset>
          ${n === 0 ? "" : `<div class="card-foot">
            <button type="button" class="btn" data-act="step" data-n="${n - 1}">${icon("arrow-left", "icon-sm")}Back</button>
            ${n < 3 ? `<button type="button" class="btn btn-primary" data-act="step" data-n="${n + 1}">Next: ${STEPS[n + 1].t}${icon("arrow-right", "icon-sm")}</button>` : `<a class="btn btn-primary" href="#/o/check">Next: Review${icon("arrow-right", "icon-sm")}</a>`}
          </div>`}
        </form>
        <aside class="sticky" id="checkaside" aria-label="Before you send">${aside(c)}</aside>
      </div>
    </div>`;
  }

  let stripX = 0;
  function tierStrip(app) {
    const strip = app.querySelector("#tier-strip");
    if (!strip) return;
    const wrap = strip.parentElement, prev = wrap.querySelector(".strip-more.prev"), next = wrap.querySelector(".strip-more.next");
    const update = () => {
      const scrolls = strip.scrollWidth > strip.clientWidth + 2;
      prev.hidden = !scrolls || strip.scrollLeft < 4;
      next.hidden = !scrolls || strip.scrollLeft + strip.clientWidth > strip.scrollWidth - 4;
      stripX = strip.scrollLeft;
    };
    strip.scrollLeft = stripX;
    const cur = strip.querySelector('[aria-pressed="true"]');
    if (cur) {
      const l = cur.offsetLeft - strip.offsetLeft, r = l + cur.offsetWidth, pad = 48;
      if (l - pad < strip.scrollLeft) strip.scrollLeft = Math.max(0, l - pad);
      else if (r + pad > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = r + pad - strip.clientWidth;
    }
    update();
    strip.addEventListener("scroll", update, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(update).observe(strip);
  }
  function mountForm(app) {
    tierStrip(app);
    const form = app.querySelector("#reqform");
    const refresh = () => {
      const c = pc();
      app.querySelector("#checkaside").innerHTML = aside(c);
      app.querySelector("#mcheck").innerHTML = mcheck(c);
      const t = openTier();
      const cl = app.querySelector("#calc"); if (cl) cl.innerHTML = calc(t.ask.promo);
      const ps = app.querySelector(`[data-pill-sum="${t.id}"]`); if (ps) ps.textContent = pillSum(t);
      const cmp = app.querySelector("#tier-cmp"); if (cmp) cmp.innerHTML = EF.tiers.table(D(), L(), D().cur);
      const n = st().draftStep;
      app.querySelectorAll(".step-tab").forEach((t, i) => {
        if (i === n) return;
        const ss = stepState(i, c);
        t.classList.toggle("done", ss === "done"); t.classList.toggle("issue", ss === "issue");
        t.querySelector(".n").innerHTML = ss === "done" ? icon("check", "icon-sm") : String(i + 1);
      });
    };
    form.addEventListener("input", (e) => {
      const el = e.target;
      if (el.dataset.f) {
        const k = el.dataset.f;
        const v = el.type === "number" ? (el.value === "" ? "" : Number(el.value)) : el.value;
        EF.store.set((s) => { s.draft[k] = v; if (k === "dateFrom" && (!s.draft.dateTo || s.draft.dateTo < v)) s.draft.dateTo = v; }, { quiet: true });
        if (k === "dateFrom") { const to = app.querySelector("#f-dateTo"); if (to) { to.min = v; if (!to.value || to.value < v) to.value = v; } }
        if (el.value) { el.removeAttribute("aria-invalid"); const er = app.querySelector("#e-" + k); if (er) er.hidden = true; }
        refresh();
      }
      if (el.dataset.a) {
        const path = el.dataset.a, [k, f] = path.split(".");
        const v = el.type === "number" ? stored(path, el.value === "" ? "" : Number(el.value)) : el.value;
        EF.store.set((s) => { tierRef(s, curTier).ask[k][f] = v; }, { quiet: true });
        refresh();
      }
      if (el.dataset.q) { const v = Math.max(1, Number(el.value) || 1); EF.store.set((s) => { tierRef(s, curTier).benefits[el.dataset.q] = v; }, { quiet: true }); refresh(); }
      if ("tname" in el.dataset) {
        EF.store.set((s) => { tierRef(s, curTier).name = el.value; }, { quiet: true });
        const pn = app.querySelector(`[data-pill-name="${curTier}"]`); if (pn) pn.textContent = el.value.trim() || "Untitled tier";
        refresh();
      }
    });
    form.addEventListener("change", (e) => {
      const el = e.target;
      if (el.tagName === "SELECT" && el.dataset.f) { EF.store.set((s) => { s.draft[el.dataset.f] = el.value; }, { quiet: true }); refresh(); }
      if (el.id === "f-deck") attach(el.files[0]);
      if (el.dataset.b) { const id = el.dataset.b; EF.store.set((s) => { const b = tierRef(s, curTier).benefits; if (el.checked) b[id] = 1; else delete b[id]; }, { keepScroll: true }); document.querySelector(`[data-b="${id}"]`)?.focus({ preventScroll: true }); }
      if ("addask" in el.dataset && el.value) { const k = el.value; EF.store.set((s) => { tierRef(s, curTier).ask[k].on = true; }, { keepScroll: true }); document.querySelector(`[data-askcard="${k}"] input, [data-askcard="${k}"] button`)?.focus(); }
      if (el.dataset.svc) { const id = el.dataset.svc; EF.store.set((s) => { const p = tierRef(s, curTier).ask.promo; const ids = EF.svcIds(p).filter((x) => x !== id).concat(el.checked ? [id] : []); p.services = EF.SERVICES.map((x) => x.id).filter((x) => ids.includes(x)); delete p.service; }); document.querySelector(`[data-svc="${id}"]`)?.focus(); }
    });
    const drop = app.querySelector("[data-drop]");
    if (drop) {
      ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
      ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("over")));
      drop.addEventListener("drop", (e) => { e.preventDefault(); attach(e.dataTransfer.files[0]); });
    }
    form.addEventListener("toggle", (e) => { const d = e.target; if (d.dataset && d.dataset.bg) benOpen[d.dataset.bg] = d.open; }, true);
    form.addEventListener("focusout", (e) => {
      const el = e.target;
      if (el.required && !el.value) { el.setAttribute("aria-invalid", "true"); el.setAttribute("aria-describedby", "e-" + el.dataset.f); const er = app.querySelector("#e-" + el.dataset.f); if (er) er.hidden = false; }
    });
    form.addEventListener("click", (e) => {
      const b = e.target.closest("[data-aseg]");
      if (!b) return;
      const [k, f] = b.dataset.aseg.split("."), v = b.dataset.v;
      EF.store.set((s) => { tierRef(s, curTier).ask[k][f] = v; }, { keepScroll: true });
      document.querySelector(`[data-aseg="${k}.${f}"][data-v="${v}"]`)?.focus();
    });
  }

  const goto = (el) => { EF.store.set((s) => { s.draftStep = Number(el.dataset.n); }, { quiet: true }); if (location.hash === "#/o/request") EF.ui.render({}); else location.hash = "#/o/request"; };
  const suggest = (el) => {
    const t = tiers().find((x) => x.id === (el && el.dataset.t)) || EF.mainTier(D());
    const sug = EF.ai.suggestScheme({ ...D(), ask: t.ask }, L());
    schemeWhy = sug.why; curTier = t.id;
    EF.store.set((s) => { const p = tierRef(s, t.id).ask.promo; Object.assign(p, { ...sug, on: true }); delete p.why; s.draftStep = 3; }, { quiet: true });
    if (location.hash !== "#/o/request") location.hash = "#/o/request"; else EF.ui.render({ sameRoute: true, keepScroll: true });
    toast(`Suggested: ${sug.pct}% off, capped at ${khr(sug.cap)}, ${sug.codes} codes.`);
  };
  const addben = (el) => { EF.store.set((s) => { s.draft.benefits[el.dataset.id] = 1; }); toast(`Added ${esc(EF.benefit(el.dataset.id, L()).label.toLowerCase())} to ${esc(EF.mainTier(D()).name)}.`); };
  const again = (opts) => EF.ui.render({ sameRoute: true, keepScroll: true, ...opts });
  const tierActs = {
    tierscroll: (el) => { const st = document.querySelector("#tier-strip"); st.scrollBy({ left: Number(el.dataset.d) * st.clientWidth * 0.7, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); },
    opentier: (el) => { curTier = el.dataset.id; schemeWhy = ""; again(); document.querySelector(`[data-act=opentier][data-id="${curTier}"]`)?.focus(); },
    cur: (el) => { EF.store.set((s) => { s.draft.cur = el.dataset.v; }, { keepScroll: true }); document.querySelector(`[data-act=cur][data-v="${el.dataset.v}"]`)?.focus(); },
    addtier: () => {
      const id = "t" + Math.random().toString(36).slice(2, 8);
      EF.store.set((s) => { s.draft.tiers.push({ id, name: `Tier ${s.draft.tiers.length + 1}`, ask: EF.emptyAsk(), benefits: {} }); }, { quiet: true });
      curTier = id; schemeWhy = ""; stripX = 1e6; again(); const n = document.querySelector("#t-name"); if (n) { n.focus(); n.select(); }
    },
    rmtier: (el) => {
      const id = el.dataset.id, d = D(), name = tiers().find((t) => t.id === id)?.name || "Tier";
      const snap = EF.store.snapshot();
      if (id === d.tierFor) EF.store.askTier(d.tiers.find((t) => t.id !== id).id);
      EF.store.set((s) => { s.draft.tiers = s.draft.tiers.filter((t) => t.id !== id); }, { keepScroll: true });
      curTier = D().tierFor;
      toast(`Removed ${esc(name)}.`, () => EF.store.undo(snap));
    },
    asktier: (el) => { EF.store.askTier(el.dataset.id); curTier = el.dataset.id; toast(`${esc(tiers().find((t) => t.main).name)} is now your ask to ${SN()}.`); },
    rmask: (el) => { const k = el.dataset.k; EF.store.set((s) => { tierRef(s, curTier).ask[k].on = false; }, { keepScroll: true }); document.querySelector("#add-ask")?.focus(); },
    rmben: (el) => { const id = el.dataset.id; EF.store.set((s) => { delete tierRef(s, curTier).benefits[id]; }, { keepScroll: true }); (document.querySelector(".ben-chip .btn-icon") || document.querySelector("#get-h"))?.focus({ preventScroll: true }); },
    suggesttiers: () => {
      const snap = EF.store.snapshot(), sug = EF.ai.suggestTiers(D(), L());
      tierWhy = sug.why;
      EF.store.set((s) => { const main = s.draft.tierFor; s.draft.tiers = sug.tiers.map((t) => (t.id === main ? { id: t.id, name: sug.mainName } : t)); }, { keepScroll: true });
      toast(`Suggested ${sug.tiers.length} tiers around ${esc(sug.mainName)}. Change anything.`, () => { tierWhy = ""; EF.store.undo(snap); });
    },
  };
  /* a draft always goes to one published sponsor: pick one first */
  const noSponsor = () => !D().status && !EF.store.sponsorById(D().sponsorId);
  route(/^#\/o\/request$/, () => {
    if (!st().signedUp) return { redirect: "#/o/signup" };
    if (noSponsor()) return { redirect: "#/o/sponsors" };
    return {
      role: "o", page: "request", title: `Request to ${EF.SN(D())}`, tip: "request", html: formView(), mount: mountForm,
      actions: {
        goto, suggest, addben, ...tierActs,
        step: (el) => { EF.store.set((s) => { s.draftStep = Number(el.dataset.n); }, { keepScroll: false }); window.scrollTo(0, 0); },
        manual: () => { EF.store.manual(); window.scrollTo(0, 0); },
        newdraft: () => { EF.store.newDraft(); curTier = null; schemeWhy = ""; tierWhy = ""; window.scrollTo(0, 0); },
        rmdeck: () => { const snap = EF.store.snapshot(); EF.store.set((s) => { s.draft.proposal = null; s.draft.fromDeck = {}; }); toast("Proposal removed. What it filled stays.", () => EF.store.undo(snap)); },
      },
    };
  });

  /* ================= Review and send ================= */
  function summary(d) {
    const Ls = L();
    const ben = Object.entries(d.benefits).map(([id, q]) => EF.benefitText(id, q, Ls));
    if (String(d.other || "").trim()) ben.push(`Other: ${d.other.trim()}`);
    const a = d.ask, asks = [];
    if (a.promo.on) asks.push(EF.score.schemeComplete(a.promo) ? `${esc(EF.ai.schemeText(a.promo))} <span class="muted">· up to ${money(EF.score.promoValue(a.promo).usd)}</span>` : `${EF.svcLabel(a.promo)} codes <span class="muted">· no scheme yet</span>`);
    if (a.subs.on) asks.push(`${num(a.subs.count)} ${EF.itemLabel(a)}`);
    if (a.cash.on) asks.push(`${money(a.cash.amount)} cash <span class="muted">· ${a.cash.purpose === "csr" ? "CSR" : "brand"} visibility</span>`);
    const none = '<span class="muted">None yet</span>';
    const ts = EF.tiersOf(d), many = ts.length > 1, tn = many ? ` · ${esc(EF.mainTier(d).name)}` : "";
    const rows = [
      [1, "Event", `<b>${esc(d.name || "No name")}</b><br><span class="muted">${esc(d.type)} · ${dateRange(d.dateFrom, d.dateTo)} · ${esc(d.venue || "No venue")}</span>`],
      [1, "Description", d.description ? `<span class="clamp">${esc(d.description)}</span>` : none],
      [2, "Audience", `${d.guests ? `${num(d.guests).toLocaleString()} guests` : "No guest count"}${d.lastYear ? ` <span class="muted">(${num(d.lastYear).toLocaleString()} last time)</span>` : ""}<br><span class="muted">${esc(d.audience)}, ${esc(d.age)}</span>`],
      ...(many ? [[3, "Tiers", `<ul class="plain-list">${ts.map((t) => `<li>${esc(EF.ai.tierLine(t))}${t.main ? ' <span class="tt-ask">Your ask</span>' : ""}</li>`).join("")}</ul>`]] : []),
      [3, `You ask${tn}`, asks.length ? asks.join("<br>") : none],
      [3, `You offer${tn}`, ben.length ? `<ul class="plain-list">${ben.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : none],
      [0, "Proposal", d.proposal ? `<span class="row-2">${icon("paperclip", "icon-sm")}${esc(d.proposal.name)}</span>` : `<span class="muted">No deck. ${SN()} gets slides made from this form.</span>`],
    ];
    return `<dl class="sum">${rows.map(([n, k, v]) => `<div class="sum-row"><dt>${k}</dt><dd>${v}</dd><dd class="sum-edit"><button type="button" class="btn btn-sm btn-ghost" data-act="goto" data-n="${n}" aria-label="Edit ${k.toLowerCase().replace(/ · .*/, "")}">${icon("pencil", "icon-sm")}<span class="edit-l">Edit</span></button></dd></div>`).join("")}</dl>`;
  }
  let making = false;
  function checkView() {
    const s = st(), d = s.draft, c = pc();
    const sent = sentMine();
    const cost = EF.CREDITS.perApplication;
    const nSlides = EF.ai.proposalDeck({ ...d, proposal: null }, L()).slides.length;
    const short = !sent && c.canSend && s.fc < cost;
    const reason = sent ? "Already sent." : c.missing.length ? "Fill in the missing details first." : c.broken.length ? `${SN()} can’t accept a request that breaks its rules.` : short ? `You need ${cost} FC. You have ${s.fc} FC.` : "";
    return `<div class="page">
      <a class="backlink" href="#/o/request">${icon("arrow-left", "icon-sm")}Edit request</a>
      <div class="page-head"><div><h1>Review and send</h1><p class="lead">This is what ${SN()} receives.</p></div></div>
      <div class="layout-aside">
        <div class="stack-6">
          <section class="card" aria-labelledby="sum-h">
            <div class="card-head"><div><h2 id="sum-h">${esc(d.name || "Untitled event")}</h2><p class="small muted">${esc(d.org)} · to ${SN()}</p></div></div>
            <div class="card-body">${summary(d)}</div>
          </section>
          <section class="card card-pad slides-card" aria-labelledby="sl-h">
            <span class="choice-ic">${icon("presentation")}</span>
            <div class="grow"><h2 id="sl-h" class="h3">Proposal slides</h2><p class="small muted">${d.proposal ? `You have a deck. Make a clean ${nSlides}-slide version from the form too.` : `${nSlides} slides made from this form, ready to share.`}</p></div>
            <button type="button" class="btn ${d.proposal ? "" : "btn-primary"}" data-act="slides" ${making ? "disabled aria-busy=\"true\"" : ""}>${icon(making ? "hourglass" : "file-down", "icon-sm")}${making ? "Making slides…" : "Generate slides (PDF)"}</button>
          </section>
        </div>
        <aside class="sticky" aria-label="Send">
          <div class="card card-pad stack">
            <h2 class="h3">Before you send</h2>
            ${checklist(c, true)}
            <hr class="divider">
            <button type="button" class="btn btn-primary btn-block" data-act="send" ${reason ? "disabled" : ""} aria-describedby="sendwhy">${icon("send", "icon-sm")}Send to ${SN()}</button>
            ${short ? `<a class="btn btn-block" href="#/o/credits/check">${icon("wallet", "icon-sm")}Top up credits</a>` : ""}
            <p class="small muted" id="sendwhy">${reason || `Costs ${cost} FC. You’ll have ${s.fc - cost} FC left.`}</p>
          </div>
        </aside>
      </div>
    </div>`;
  }
  route(/^#\/o\/check$/, () => {
    if (!st().signedUp) return { redirect: "#/o/signup" };
    if (noSponsor()) return { redirect: "#/o/sponsors" };
    return {
      role: "o", page: "check", title: "Review and send", tip: "check", html: checkView(),
      actions: {
        goto,
        slides: () => {
          making = true; EF.ui.render({ sameRoute: true, keepScroll: true });
          setTimeout(() => {
            const deck = EF.ai.proposalDeck({ ...D(), proposal: null }, L());
            EF.pdf.download(deck.file, EF.pdf.slides(deck));
            making = false; EF.ui.render({ sameRoute: true, keepScroll: true });
            toast(`Downloaded ${esc(deck.file)}.`);
          }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 100 : 900);
        },
        send: () => { const snap = EF.store.snapshot(); EF.store.sendDraft(); location.hash = "#/o/requests"; toast(`Sent to ${esc(EF.SN(EF.store.mine()))}. ${EF.CREDITS.perApplication} FC used, ${st().fc} FC left.`, () => { EF.store.undo(snap); location.hash = "#/o/check"; }); },
      },
    };
  });

  EF.request = { checklist };
})();

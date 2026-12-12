/* js/screens/g-review.js */
/* Sponsor: request review. The event first, then At a glance, the value check and the mission match,
   and in the aside the AI's suggested package. A person decides: accept as asked, counter, or decline. */
(function () {
  const { esc, icon, ring, result, status, meter, money, date, dateRange, route, toast, aiTag, khr } = EF.ui;
  const st = () => EF.store.get();
  const L = () => st().listing;
  const num = (v) => Number(v) || 0;
  let panel = "choose", lastId = null, readTimer = null;

  const DECLINE_REASONS = ["Outside this quarter’s budget", "Audience isn’t ours", "Asks for more than the event offers back", "Too little notice", "Event type isn’t a fit", "Doesn’t match our focus areas"];
  const MARK = { ok: { icon: "circle-check", word: "OK" }, flag: { icon: "flag", word: "Flag" }, block: { icon: "flag", word: "Breaks a rule" }, star: { icon: "star", word: "Extra" } };
  const markPill = (m) => `<span class="mark-pill m-${m}">${icon(MARK[m].icon, "icon-xs")}${MARK[m].word}</span>`;
  const src = (it) => (it.src === "deck" ? `<span class="src">${icon("file-text", "icon-xs")}${it.page ? `p.${it.page}` : "Deck"}</span>` : it.src === "other" ? `<span class="src">Other</span>` : "");
  const hasDeck = (r) => !!(r.proposal && (r.proposal.deck || (r.proposal.slides && r.proposal.slides.length)));

  function askLines(a) {
    const out = [];
    if (a.promo.on) out.push(EF.score.schemeComplete(a.promo) ? `${esc(EF.ai.schemeText(a.promo))} <span class="muted">(${money(EF.score.promoValue(a.promo).usd)})</span>` : `${EF.svcLabel(a.promo)} codes, no scheme`);
    if (a.subs.on) out.push(`${num(a.subs.count)} ${EF.itemLabel(a)}`);
    if (a.cash.on) out.push(`${money(a.cash.amount)} cash${a.cash.note ? ` <span class="muted">for ${esc(a.cash.note.toLowerCase())}</span>` : ""}`);
    return out;
  }

  /* ---------- the event, as the organizer wrote it ---------- */
  function details(r, e) {
    const Ls = L();
    const ben = Object.entries(r.benefits || {}).map(([id, q]) => EF.benefitText(id, q, Ls));
    const v = e.value;
    const fact = (k, val, sub) => `<div class="ev-fact"><dt>${k}</dt><dd><b>${val}</b>${sub ? `<span>${sub}</span>` : ""}</dd></div>`;
    const row = (k, val) => `<div class="ev-row-kv"><dt>${k}</dt><dd>${val}</dd></div>`;
    const asks = askLines(r.ask);
    const ts = EF.tiersOf(r), many = ts.length > 1, tn = many ? ` <span class="tt-ask">${esc(EF.mainTier(r).name)}</span>` : "";
    return `<section class="card card-pad stack" aria-labelledby="ev-h">
      <div class="row between"><h2 id="ev-h">The event</h2><span class="tag ev-type">${esc(r.type)}</span></div>
      <p class="ev-desc">${esc(r.description || "No description.")}</p>
      <dl class="ev-facts">
        ${fact("Dates", dateRange(r.dateFrom, r.dateTo), e.daysAway != null ? `${e.daysAway} days away` : "")}
        ${fact("Venue", esc(r.venue), "")}
        ${fact("Guests", num(r.guests).toLocaleString(), r.lastYear ? `${num(r.lastYear).toLocaleString()} last time` : "No past numbers")}
        ${fact("Asks for", money(v.inkind + v.cash), [v.inkind ? `${money(v.inkind)} in-kind` : "", v.cash ? `${money(v.cash)} cash` : ""].filter(Boolean).join(" + "))}
      </dl>
      <dl class="ev-list">
        ${row("Organizer", `${esc(r.org)}<span class="ev-sub">${esc(r.contact)}${r.contactRole ? `, ${esc(r.contactRole)}` : ""}</span>`)}
        ${row("Audience", `${esc(r.audience)}, mostly ${esc(r.age)}`)}
        ${row(`Ask${tn}`, asks.length ? `<ul class="ev-lines">${asks.map((l) => `<li>${l}</li>`).join("")}</ul>` : "Nothing yet")}
        ${row(`Offers you${tn}`, ben.length ? `<ul class="ev-chips">${ben.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : "None")}
        ${r.other ? row("Other", esc(r.other)) : ""}
      </dl>
      ${many ? `<details class="tiers-all"><summary class="small strong">All ${ts.length} tiers in the proposal <span class="muted">· asks for ${esc(EF.mainTier(r).name)}</span></summary>${EF.tiers.table(r, Ls, "USD", "Asked for")}</details>` : ""}
      </section>`;
  }

  /* ---------- At a glance ---------- */
  const CRITS = [["event", "Event"], ["audience", "Audience"], ["ask", "Ask"], ["benefits", "Benefits"], ["mission", "Mission"]];
  function glance(r, e) {
    const Ls = L();
    const ids = Object.keys(r.benefits || {});
    const hi = ids.filter((id) => EF.wantOf(id, Ls) === "high").length, md = ids.filter((id) => EF.wantOf(id, Ls) === "med").length;
    const missingHigh = EF.allBenefits(Ls).filter((b) => EF.wantOf(b.id, Ls) === "high" && !r.benefits[b.id]).map((b) => b.label.toLowerCase());
    const fact = {
      event: `${esc(r.type)} · ${e.daysAway} days’ notice`,
      audience: `${num(r.guests).toLocaleString()} ${esc(String(r.audience).toLowerCase())}${r.lastYear ? ` · ${num(r.lastYear).toLocaleString()} came last time` : ""}`,
      ask: `${money(e.value.inkind)} in-kind${e.value.cash ? ` + ${money(e.value.cash)} cash` : ""} · ${money(e.perGuest)} per guest`,
      benefits: `${ids.length} offered · ${hi} you rate High, ${md} Medium${missingHigh.length ? `<span class="g-tip">Not offered: ${esc(missingHigh.slice(0, 3).join(", "))}</span>` : ""}`,
      mission: `${EF.WEIGHT_LABEL[e.mission.level]} match${e.mission.hits.length ? `: ${e.mission.hits.map((h) => `${esc(h.label.toLowerCase())}${h.word ? ` <span class="muted">(“${esc(h.word)}”)</span>` : ""}`).join(", ")}` : ""}`,
    };
    const rows = CRITS.map(([id, t]) => {
      const fl = e.flags.filter((f) => f.crit === id && f.kind !== "tip");
      const tips = e.flags.filter((f) => f.crit === id && f.kind === "tip");
      const m = fl.some((f) => f.kind === "dealbreaker") ? "block" : fl.length || (id === "mission" && e.mission.level === "low") ? "flag" : "ok";
      const body = fl.length ? `<ul class="g-why">${fl.map((f) => `<li><b>${esc(f.title)}</b>${f.body ? ` <span>${esc(f.body)}</span>` : ""}${src(f)}</li>`).join("")}</ul><p class="g-fact muted">${fact[id]}</p>` : `<p class="g-fact">${fact[id]}</p>`;
      return `<li class="g-row m-${m}">${markPill(m)}<b class="g-crit">${t}</b><div class="g-body">${body}${tips.map((f) => `<p class="g-tip">${esc(f.title)}. ${esc(f.body)}</p>`).join("")}</div></li>`;
    }).join("");
    return `<ol class="glance" aria-label="Against your criteria">${rows}</ol>`;
  }
  function sourceLine(r, e) {
    const p = r.proposal;
    if (e.read.source === "deck") return `<p class="small muted source">${icon("sparkles", "icon-sm")}<span>From the form and <b class="file-name">${esc(p.name)}</b></span><button type="button" class="btn btn-sm btn-ghost" data-act="opendeck">${icon("eye", "icon-sm")}View full proposal</button></p>`;
    if (e.read.source === "file") return `<p class="small muted source">${icon("paperclip", "icon-sm")}<span>From the form. <b class="file-name">${esc(p.name)}</b> is attached but had no readable text.</span></p>`;
    return `<p class="small muted source">${icon("clipboard-list", "icon-sm")}<span>From the form. Slides made from it below.</span><button type="button" class="btn btn-sm btn-ghost" data-act="opendeck">${icon("eye", "icon-sm")}View full proposal</button></p>`;
  }
  /* the AI's own read of the proposal, in a few sentences: live when it can be, built-in otherwise */
  function aiNote(r) {
    if (!r.aiNote) return "";
    return `<div class="ai-note"><div class="row between"><b class="small">AI summary</b>${aiTag(r.aiNoteBy === "live" ? "AI" : "AI")}</div><p>${esc(r.aiNote)}</p></div>`;
  }
  function valueCheck(r, e) {
    const rows = EF.ai.valueCheck(r, L(), e);
    return `<section class="card card-pad stack-3" aria-labelledby="vc-h"><div class="row between"><h2 id="vc-h">Value check</h2>${aiTag()}</div>
      <ul class="vc-list">${rows.map((x) => `<li class="vc-row ${x.tone}"><span class="vc-label">${esc(x.label)}</span><span class="vc-bar" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, Math.round((x.fill ?? x.ratio) * 100)))}%"></i>${x.mark ? `<span class="vc-mark" style="left:${Math.round(x.mark * 100)}%"></span>` : ""}</span><b class="num vc-val">${esc(x.val)}</b><span class="small muted vc-of">${esc(x.of)}</span></li>`).join("")}</ul>
      ${L().budget.inkind || L().budget.cash ? "" : `<p class="small muted">Add a budget in My listing to see how much of it each request uses.</p>`}</section>`;
  }
  function extras(e) {
    const x = e.read.extras;
    if (!x.length) return "";
    return `<section class="card card-pad stack-3" aria-labelledby="ex-h"><div class="row between"><h2 id="ex-h" class="row-2">${icon("star", "icon star-ic")}Extras</h2><span class="small muted">Not in your criteria · no effect on the score</span></div>
      <ul class="g-notes ex-list">${x.map((it) => `<li class="note m-star">${icon("star", "icon-xs")}<span>${esc(it.text)}</span>${src(it)}</li>`).join("")}</ul></section>`;
  }
  function deckViewer(r) {
    const d = EF.ai.proposalDeck(r, L());
    return `<details class="card deck-view" id="deckview"><summary class="card-pad row between"><span class="row-2 strong">${icon("presentation", "icon-sm")}Full proposal</span><span class="small muted">${d.slides.length} ${d.original && r.proposal && !r.proposal.deck ? "pages" : "slides"} · ${d.original ? (r.proposal && r.proposal.deck ? "organizer’s deck (sample)" : "organizer’s deck, as read") : "made from the form"}</span></summary>
      <div class="deck-strip" role="list">${d.slides.map((sl, i) => `<div class="slide ${sl.cover ? "cover" : ""}" role="listitem" aria-label="Slide ${i + 1}"><span class="pg">${i + 1}</span>${sl.cover ? `<p class="s-title">${esc(sl.t)}</p>${(sl.l || []).map((x) => `<p class="s-line">${esc(x)}</p>`).join("")}` : `<p class="s-title">${esc(sl.t)}</p><ul>${(sl.l || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`}</div>`).join("")}</div>
      <div class="card-pad deck-foot">${r.proposal && r.proposal.path ? `<a class="btn btn-sm" href="#" data-path="${esc(r.proposal.path)}">${icon("external-link", "icon-sm")}Open the original file</a>` : ""}<button type="button" class="btn btn-sm" data-act="deckpdf">${icon("download", "icon-sm")}Download PDF</button></div></details>`;
  }
  function reading(r) {
    const Dk = r.proposal.deck && EF.DECKS[r.proposal.deck];
    const n = Dk ? Dk.slides.length : (r.proposal.slides || []).length;
    const steps = [`Reading ${r.proposal.name}${n ? ` (${n} ${Dk ? "slides" : "pages"})` : ""}`, "Matching it to your criteria and focus areas", "Suggesting a package"];
    return `<section class="card card-pad stack reading" aria-live="polite" aria-busy="true"><h2 class="row-2">${icon("sparkles")}Reading the proposal…</h2>
      <ol class="read-steps">${steps.map((t, i) => `<li style="--i:${i}">${icon("circle-check", "icon-sm")}<span>${esc(t)}</span></li>`).join("")}</ol>
      <div class="skel" aria-hidden="true">${CRITS.map(() => "<i></i>").join("")}</div></section>`;
  }

  /* ---------- the AI's suggested package (editable) and the decision ---------- */
  function recCard(r, e) {
    const rec = EF.ai.recommend(r, L(), e);
    const p = rec.offer.promo;
    const A = L().asks;
    const f = (k, label, v, attrs, post = "") => `<div class="field"><label for="rec-${k}">${label}</label><div class="prefix ${post ? "suffix" : ""}"><input class="input" id="rec-${k}" data-rec="${k}" type="number" inputmode="numeric" value="${v}" ${attrs}>${post ? `<span>${post}</span>` : ""}</div></div>`;
    return `<section class="card card-pad stack rec-card" aria-labelledby="rec-h">
      <div class="row-wrap between"><h2 id="rec-h" class="h3 nowrap">Suggested package</h2>${aiTag()}</div>
      <span class="tag rec-tag">${rec.kind}</span><p class="rec-kind"><b class="num">${money(rec.inkind)}</b> in-kind${rec.cash ? ` <span class="muted">+</span> <b class="num">${money(rec.cash)}</b> cash` : ""}</p>
      <p class="rec-why">${esc(r.recNote || rec.sentence)}</p>
      <details class="rec-edit" ${rec.edited ? "open" : ""}><summary class="small strong">${icon("pencil", "icon-sm")}Edit the package</summary>
        <form class="stack-3" id="recform" novalidate>
          ${p.on ? `<fieldset class="svc-pick"><legend class="label">Products</legend><div class="svc-grid">${EF.productsOf(L()).map((s) => `<label class="opt-card svc-opt"><input type="checkbox" data-rec-svc="${esc(s)}" ${EF.svcIds(p).includes(s) ? "checked" : ""}>${icon("tag", "icon-sm")}<span>${esc(s)}</span></label>`).join("")}</div></fieldset>
          <div class="cols-2">${f("pct", "Discount", p.pct, 'min="1" max="100"', "%")}${f("cap", "Cap", p.cap, 'min="500" step="500"', "KHR")}${f("codes", "Codes", p.codes, 'min="0" step="50"')}${f("perUser", "Per person", p.perUser, 'min="1" max="10"')}</div>` : ""}
          <div class="cols-2">${f("cash", "Cash", rec.cash, 'min="0" step="100"', "$")}${A.subs.on ? f("subs", esc((A.subs.label || "In-kind items").replace(/^\w/, (c) => c.toUpperCase())), rec.offer.subs.count || 0, 'min="0" max="100"') : ""}</div>
          ${p.on ? `<p class="small muted">Up to ${khr(num(p.codes) * num(p.cap))}. ${EF.KHR_PER_USD.toLocaleString()} KHR = $1.</p>` : ""}
        </form></details>
    </section>`;
  }
  function decisionPanel(r, e) {
    if (r.status === "declined") return `<div class="card card-pad stack"><div class="callout danger">${icon("circle-x")}<span><b>Declined.</b> The organizer has your reason.</span></div><a class="btn btn-block" href="#/g/inbox">Back to inbox</a></div>`;
    if (r.status !== "review") {
      const go = r.status === "negotiating" ? [`#/g/negotiate/${r.id}`, "Open the negotiation"] : ["approving", "agreement"].includes(r.status) ? [`#/g/approve/${r.id}`, r.approval ? "Open the agreement" : "Go to internal approval"] : [`#/g/events/${r.id}`, "Open on-going event"];
      return `<div class="card card-pad stack-3">${status(r, "g")}<a class="btn btn-primary btn-block" href="${go[0]}">${go[1]}${icon("arrow-right", "icon-sm")}</a></div>`;
    }
    if (panel === "decline") {
      const auto = e.flags.filter((f) => f.kind === "dealbreaker").map((f) => f.id);
      const pre = (i) => (i === 3 && auto.includes("notice")) || (i === 4 && auto.includes("type")) || (i === 5 && e.mission.level === "low") || (i === 2 && auto.some((a) => ["cash", "promomax", "subs"].includes(a)));
      return `<form class="card card-pad stack" id="declineform" novalidate aria-labelledby="dec-h">
        <div><h2 id="dec-h" class="h3">Decline with a reason</h2><p class="small muted">A clear reason keeps the door open.</p></div>
        <fieldset class="stack-2"><legend class="sr-only">Reasons</legend>${DECLINE_REASONS.map((t, i) => `<label class="opt-card"><input type="checkbox" name="reason" value="${esc(t)}" ${pre(i) ? "checked" : ""}><span class="small">${esc(t)}</span></label>`).join("")}</fieldset>
        <div class="field"><label for="dnote">Note <span class="opt">(optional)</span></label><textarea class="textarea" id="dnote" rows="3"></textarea></div>
        <p class="error-text" id="derr" hidden>${icon("circle-x", "icon-sm")}Pick at least one reason.</p>
        <div class="row-wrap"><button class="btn btn-danger-solid" type="submit">Decline request</button><button class="btn btn-ghost" type="button" data-act="panel" data-p="choose">Cancel</button></div>
      </form>`;
    }
    const breaks = e.flags.some((f) => f.kind === "dealbreaker");
    return `<div class="stack">${recCard(r, e)}
      <div class="card card-pad stack-3" aria-label="Decision">
        ${breaks ? `<div class="callout danger">${icon("triangle-alert")}<span>This request breaks a rule in your listing.</span></div>` : ""}
        <a class="btn btn-primary btn-block" href="#/g/negotiate/${r.id}">${icon("message-square-reply", "icon-sm")}Counter with this package</a>
        <button class="btn btn-block" type="button" data-act="acceptasked" ${breaks ? "disabled" : ""}>${icon("check", "icon-sm")}Accept as asked</button>
        <button class="btn btn-danger btn-block" type="button" data-act="panel" data-p="decline">Decline</button>
        <p class="small muted">Accepting goes to internal approval, then the agreement.</p>
      </div></div>`;
  }

  function view(id) {
    const r = EF.store.request(id);
    if (!r) return `<div class="page"><div class="card empty"><h1>Request not found</h1><a class="btn" href="#/g/inbox">Back to inbox</a></div></div>`;
    const e = EF.score.evaluate(r, L()), R = EF.score.RESULT[e.result];
    const isReading = hasDeck(r) && !r.aiRead;
    const waited = EF.score.daysBetween(r.sent, EF.DEMO_TODAY);
    const head = isReading ? `<div class="ring neutral" role="img" aria-label="Scoring"><svg viewBox="0 0 120 120"><circle class="track" cx="60" cy="60" r="52" fill="none" stroke-width="12"/></svg><div class="lbl"><b>…</b></div></div>` : ring(e.score, R.cls);
    return `<div class="page">
      <a class="backlink" href="#/g/inbox">${icon("arrow-left", "icon-sm")}Request inbox</a>
      <section class="card card-pad"><div class="row" style="gap:var(--s-6);flex-wrap:wrap;align-items:flex-start">
        ${head}
        <div class="stack-2 grow"><div class="row-wrap">${isReading ? "" : result(e.result)}${status(r, "g")}</div>
          <h1>${esc(r.name)}</h1><p class="muted">${esc(r.org)} · sent ${date(r.sent)}${waited > 0 ? ` · waiting ${waited} day${waited > 1 ? "s" : ""}` : " · today"}</p>
          ${isReading ? "" : `<details class="score-why"><summary class="small strong">How the score adds up</summary>
            <div class="cols-4 score-why-body">${e.parts.map((p) => `<div class="stack-2">${meter(p)}<p class="small muted">${esc(p.note)}</p></div>`).join("")}</div>
            <p class="small muted">${e.penalty ? `<b class="num">−${e.penalty}</b> for ${e.penalty / EF.score.FLAG_COST} flag${e.penalty > EF.score.FLAG_COST ? "s" : ""}. ` : ""}Extras never change the score.</p></details>`}</div></div></section>
      <div class="layout-aside review-layout">
        <div class="stack-6">
          ${details(r, e)}
          ${isReading ? reading(r) : `<section class="card card-pad stack" aria-labelledby="fit-h"><h2 id="fit-h">At a glance</h2>${sourceLine(r, e)}${aiNote(r)}${glance(r, e)}</section>
          ${valueCheck(r, e)}${extras(e)}`}
          ${deckViewer(r)}
        </div>
        <aside class="sticky" aria-label="Decision">${isReading ? `<div class="card card-pad stack-3 reading-side" aria-hidden="true"><div class="skel"><i></i><i></i><i></i></div></div>` : decisionPanel(r, e)}</aside>
      </div>
    </div>`;
  }

  /* the AI read: always runs once per request when the sponsor first opens it; live when available */
  async function runRead(id) {
    const r = EF.store.request(id);
    if (!r || r.aiRead || r.aiReading) return;
    EF.store.set((s) => { s.requests.find((x) => x.id === id).aiReading = true; }, { quiet: true });
    const t0 = Date.now();
    const live = EF.live ? await EF.live.review(EF.store.request(id), L()) : null;
    const wait = Math.max(0, (matchMedia("(prefers-reduced-motion: reduce)").matches ? 300 : 1800) - (Date.now() - t0));
    setTimeout(() => {
      EF.store.set((s) => {
        const x = s.requests.find((q) => q.id === id);
        x.aiReading = false; x.aiRead = true;
        if (live) { x.aiNote = live.note || ""; x.aiNoteBy = "live"; if (live.mission) x.aiMission = live.mission; if (live.recNote) x.recNote = live.recNote; }
        else x.aiNote = EF.reader.builtinNote(x, s.listing);
      }, { quiet: !location.hash.startsWith("#/g/review/" + id) });
    }, wait);
  }

  route(/^#\/g\/review\/([\w-]+)(\?decline)?$/, (id, dec) => {
    if (id !== lastId || dec) { panel = dec ? "decline" : "choose"; lastId = id; }
    return {
      role: "g", page: "review", title: "Review request", tip: "review", html: view(id),
      mount(app) {
        const r0 = EF.store.request(id);
        if (r0 && r0.isNew) EF.store.set((s) => { s.requests.find((x) => x.id === id).isNew = false; }, { quiet: true });
        if (r0 && !r0.aiRead) runRead(id);
        const rf = app.querySelector("#recform");
        if (rf) rf.addEventListener("change", () => {
          const v = (k) => (rf.querySelector(`[data-rec="${k}"]`) || { value: 0 }).value;
          EF.store.set((s) => { const x = s.requests.find((q) => q.id === id); x.recNote = ""; x.recEdit = { promo: { services: [...rf.querySelectorAll("[data-rec-svc]:checked")].map((q) => q.dataset.recSvc), pct: num(v("pct")), cap: num(v("cap")), codes: num(v("codes")), perUser: num(v("perUser")) || 1 }, cash: num(v("cash")), subs: num(v("subs")) }; });
        });
        const df = app.querySelector("#declineform");
        if (df) { df.querySelector("input")?.focus(); df.addEventListener("submit", (ev) => {
          ev.preventDefault();
          const reasons = [...df.querySelectorAll('input[name="reason"]:checked')].map((i) => i.value);
          if (!reasons.length) { df.querySelector("#derr").hidden = false; return; }
          const snap = EF.store.snapshot(); panel = "choose";
          EF.store.decline(id, reasons, df.querySelector("#dnote").value.trim());
          toast("Request declined. The organizer sees your reason.", () => EF.store.undo(snap));
        }); }
      },
      actions: {
        panel: (el) => { panel = el.dataset.p; EF.ui.render({ sameRoute: true, keepScroll: true }); },
        acceptasked: () => { const snap = EF.store.snapshot(); EF.store.grabAccept(id, "asked"); location.hash = `#/g/approve/${id}`; toast("Accepted as asked. Approve it internally.", () => { EF.store.undo(snap); location.hash = `#/g/review/${id}`; }); },
        opendeck: () => { const d = document.querySelector("#deckview"); if (d) { d.open = true; d.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); d.querySelector("summary").focus({ preventScroll: true }); } },
        deckpdf: () => { const d = EF.ai.proposalDeck(EF.store.request(id), L()); EF.pdf.download(d.file.replace(/\.(pptx|docx|txt|md)$/i, ".pdf"), EF.pdf.slides(d)); toast(`Downloaded ${esc(d.file)}.`); },
      },
    };
  });
  EF.review = { askLines };
})();

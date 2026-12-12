/* js/screens/g-screens.js */
/* Sponsor: Dashboard (pipeline), Request inbox, My listing. */
(function () {
  const { esc, icon, ring, result, status, money, date, dateShort, dateRange, route, toast } = EF.ui;
  const st = () => EF.store.get();
  const L = () => st().listing;
  const num = (v) => Number(v) || 0;
  const RANK = { ready: 0, changes: 1, notfit: 2 };
  const byFit = (a, b) => RANK[a.e.result] - RANK[b.e.result] || b.e.score - a.e.score;
  const deckMark = (r) => (r.proposal ? `<span class="deck-mark" title="Deck attached">${icon("paperclip", "icon-sm")}<span class="sr-only">Deck attached</span></span>` : "");

  /* ---------- Dashboard: what's waiting on the sponsor, stage by stage ---------- */
  function dashView() {
    const R = st().requests;
    const B = L().budget;
    const stages = [
      ["New requests", R.filter((r) => r.status === "review"), "#/g/inbox", "inbox"],
      ["Negotiating", R.filter((r) => r.status === "negotiating"), "#/g/negotiations", "scale"],
      ["To approve", R.filter((r) => r.status === "approving"), "#/g/negotiations", "badge-check"],
      ["Awaiting signature", R.filter((r) => r.status === "agreement"), "#/g/negotiations", "file-signature"],
      ["On-going", R.filter((r) => ["ongoing", "report"].includes(r.status)), "#/g/events", "messages-square"],
      ["Closed", R.filter((r) => r.status === "closed"), "#/g/events", "archive"],
    ];
    const todo = R.filter(EF.ui.needsGrab);
    const where = (r) => r.status === "review" ? `#/g/review/${r.id}` : r.status === "negotiating" ? `#/g/negotiate/${r.id}` : r.status === "approving" ? `#/g/approve/${r.id}` : `#/g/events/${r.id}/report`;
    const pct = (a, b) => (b ? Math.min(100, Math.round((a / b) * 100)) : 0);
    const sp = st().sponsor, gaps = EF.listingGaps(L());
    const setup = sp.published ? "" : `<section class="card card-pad stack-3 setup-card" aria-labelledby="su-h">
        <div class="row"><span class="choice-ic">${icon("sliders-horizontal")}</span><div><h2 id="su-h">Set up your listing</h2><p class="small muted">Organizers can’t find ${esc(sp.name)} until your listing is published.</p></div></div>
        <ol class="checklist">${[["Company name, title and description", !gaps.includes("a title") && !gaps.includes("a short description")], ["Cities and event types", !gaps.includes("the cities you sponsor in") && !gaps.some((g) => /event type/.test(g))], ["What you give: promo codes, in-kind items or cash", !gaps.some((g) => /kind of support/.test(g))], ["What you want back, your focus areas and budget (optional)", null]].map(([t, ok]) => `<li class="check ${ok ? "ok" : "wait"}">${icon(ok ? "circle-check" : "circle-dashed", "icon-sm")}<span>${t}</span></li>`).join("")}</ol>
        <div><a class="btn btn-primary" href="#/g/listing">${icon("arrow-right", "icon-sm")}${gaps.length ? "Set up my listing" : "Review and publish"}</a></div></section>`;
    return `<div class="page">
      <div class="page-head"><div><h1>Partnership pipeline</h1><p class="lead">Every request to ${esc(sp.name)}, by stage.</p></div><a class="btn ${sp.published ? "btn-primary" : ""}" href="#/g/inbox">${icon("inbox", "icon-sm")}Open inbox</a></div>
      ${setup}
      <ol class="pipeline" aria-label="Stages">${stages.map(([t, xs, href, ic]) => `<li><a class="card stage ${xs.length ? "" : "zero"}" href="${href}">${icon(ic, "icon-sm")}<span class="k">${t}</span><b class="v num">${xs.length}</b></a></li>`).join("")}</ol>
      <div class="layout-aside">
        <section class="card" aria-labelledby="need-h"><div class="card-head"><h2 id="need-h">Your move</h2><span class="small muted">${todo.length} waiting on you</span></div>
          ${todo.length ? `<div class="list">${todo.map((r) => `<a class="rowlink" style="grid-template-columns:minmax(0,1fr) auto auto" href="${where(r)}"><div><p class="title">${esc(r.name)}</p><p class="meta">${esc(r.org)} · ${dateRange(r.dateFrom, r.dateTo)}</p></div>${status(r, "g")}${icon("chevron-right", "icon chev")}</a>`).join("")}</div>`
          : `<div class="empty"><span class="badge">${icon("circle-check", "icon-lg")}</span><h3>${R.length ? "All caught up" : "No requests yet"}</h3><p>${R.length ? "New requests arrive already in your format." : sp.published ? "Requests appear here as soon as organizers send them." : "Publish your listing so organizers can send you requests."}</p></div>`}
        </section>
        <aside class="stack">
          <section class="card card-pad stack-3" aria-labelledby="bud-h"><div class="row between"><h2 id="bud-h" class="h3">Budget${B.period ? `, ${esc(B.period)}` : ""}</h2></div>
            ${!B.inkind && !B.cash ? `<p class="small muted">No budget set. Add one in My listing to see how much is left as you approve.</p>` : ""}
            <div class="budget-row"><div class="row between small"><span>In-kind</span><span class="num muted">${money(B.usedInkind)} of ${money(B.inkind)}</span></div><div class="budget-bar"><i style="width:${pct(B.usedInkind, B.inkind)}%"></i></div></div>
            <div class="budget-row"><div class="row between small"><span>Cash</span><span class="num muted">${money(B.usedCash)} of ${money(B.cash)}</span></div><div class="budget-bar"><i style="width:${pct(B.usedCash, B.cash)}%"></i></div></div>
            <a class="small strong link-tap" href="#/g/listing">Edit in My listing</a></section>
          <section class="card" aria-labelledby="act-h"><div class="card-head"><h2 id="act-h" class="h3">Recent activity</h2></div>
            ${st().activity.length ? `<ol class="feed">${st().activity.slice(0, 5).map((a) => `<li><span class="small muted">${dateShort(a.d)}</span><p class="small">${esc(a.t)}</p></li>`).join("")}</ol>` : `<p class="empty-line">Nothing yet.</p>`}</section>
        </aside>
      </div>
    </div>`;
  }
  route(/^#\/g\/dashboard$/, () => ({ role: "g", page: "dashboard", title: "Dashboard", tip: "dashboard", html: dashView() }));

  /* ---------- Request inbox: new requests, best fit first ---------- */
  let filter = "all";
  function inboxView() {
    const rows = st().requests.filter((r) => r.status === "review").map((r) => ({ r, e: EF.score.evaluate(r, L()) })).sort(byFit);
    const F = [["all", "All"], ["ready", "Strong fit"], ["changes", "Worth a counter"], ["notfit", "Breaks a rule"]];
    const count = (f) => rows.filter((x) => f === "all" || x.e.result === f).length;
    const shown = rows.filter((x) => filter === "all" || x.e.result === filter);
    const why = (e) => { const db = e.flags.find((f) => f.kind === "dealbreaker"); const n = e.flags.filter((f) => f.kind !== "tip").length; return db ? `<span class="fit-why danger">${esc(db.title)}</span>` : `<span class="fit-why">${EF.WEIGHT_LABEL[e.mission.level]} mission match${n ? ` · ${n} flag${n > 1 ? "s" : ""}` : ""}</span>`; };
    return `<div class="page">
      <div class="page-head"><div><h1>Request inbox</h1><p class="lead">New requests, best fit first.</p></div></div>
      <div class="chips" role="group" aria-label="Filter by fit">${F.map(([k, t]) => `<button type="button" class="chip" data-act="filter" data-f="${k}" aria-pressed="${filter === k}">${t}<span class="count">${count(k)}</span></button>`).join("")}</div>
      <section class="card" aria-label="Requests">
        ${shown.length ? `<div class="list inbox">${shown.map(({ r, e }) => `<div class="inbox-row">
          <a class="rowlink" href="#/g/review/${r.id}">
            ${ring(e.score, EF.score.RESULT[e.result].cls, "xs")}
            <div class="grow stack-2"><p class="title inbox-title"><span>${esc(r.name)}</span>${deckMark(r)}${r.isNew ? '<span class="tag new">New</span>' : ""}</p><p class="meta">${esc(r.org)} · ${dateShort(r.dateFrom)} · ${num(r.guests).toLocaleString()} guests · ${money(e.value.inkind)} in-kind${e.value.cash ? ` + ${money(e.value.cash)} cash` : ""}</p></div>
            <span class="verdict">${result(e.result)}${why(e)}</span>
            ${icon("chevron-right", "icon chev")}
          </a><button type="button" class="btn btn-sm btn-ghost inbox-deck" data-act="viewdeck" data-id="${r.id}">${icon("presentation", "icon-sm")}<span>View full proposal</span></button></div>`).join("")}</div>`
        : `<div class="empty"><span class="badge">${icon("funnel", "icon-lg")}</span><h2>${rows.length ? "Nothing here" : "No new requests"}</h2><p>${rows.length ? "No new requests match this filter." : st().sponsor.published ? "New requests from organizers appear here." : "Publish your listing so organizers can send you requests."}</p><button class="btn" type="button" data-act="filter" data-f="all">Show all</button></div>`}
      </section>
      <dialog class="deck-dialog" id="deckdlg" aria-labelledby="dd-h"></dialog>
    </div>`;
  }
  function deckDialog(r) {
    const d = EF.ai.proposalDeck(r, L());
    return `<div class="dlg-head"><div><h2 id="dd-h" class="h3">${esc(r.name)}</h2><p class="small muted">${d.slides.length} slides · ${d.original ? "the organizer’s deck" : "made from the form"}</p></div><button type="button" class="btn btn-icon btn-ghost" data-act="closedeck" aria-label="Close">${icon("x")}</button></div>
      <div class="deck-strip dlg-strip">${d.slides.map((sl, i) => `<div class="slide ${sl.cover ? "cover" : ""}" aria-label="Slide ${i + 1}"><span class="pg">${i + 1}</span><p class="s-title">${esc(sl.t)}</p>${sl.cover ? (sl.l || []).map((x) => `<p class="s-line">${esc(x)}</p>`).join("") : `<ul>${(sl.l || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`}</div>`).join("")}</div>
      <div class="dlg-foot"><button type="button" class="btn" data-act="deckpdf" data-id="${r.id}">${icon("download", "icon-sm")}Download PDF</button><a class="btn btn-primary" href="#/g/review/${r.id}">Review request${icon("arrow-right", "icon-sm")}</a></div>`;
  }
  route(/^#\/g\/inbox$/, () => ({ role: "g", page: "inbox", title: "Request inbox", tip: "inbox", html: inboxView(),
    actions: {
      filter: (el) => { filter = el.dataset.f; EF.ui.render({ sameRoute: true, keepScroll: true }); },
      viewdeck: (el) => { const dlg = document.querySelector("#deckdlg"); dlg.innerHTML = deckDialog(EF.store.request(el.dataset.id)); dlg._from = el; dlg.showModal(); dlg.addEventListener("close", () => dlg._from?.focus(), { once: true }); },
      closedeck: () => document.querySelector("#deckdlg").close(),
      deckpdf: (el) => { const d = EF.ai.proposalDeck(EF.store.request(el.dataset.id), L()); EF.pdf.download(d.file.replace(/\.(pptx|docx|txt|md)$/i, ".pdf"), EF.pdf.slides(d)); toast(`Downloaded ${esc(d.file)}.`); },
    } }));

  /* ---------- My listing: the rules every request is read against ---------- */
  let work = null, lstep = 1, addErr = {}, pubErr = [];
  const LSTEPS = ["Basics", "What you give", "What you want back", "Focus and budget"];
  const norm = (v) => v.trim().replace(/\s+/g, " ");
  function listingView() {
    if (!work) work = JSON.parse(JSON.stringify(L()));
    const w = work, A = w.asks;
    const num_ = (path, label, help = "", step = "1", pre = "", post = "") => { const v = path.split(".").reduce((o, k) => o[k], w); return `<div class="field"><label for="w-${path}">${label}</label><div class="prefix ${post ? "suffix" : ""}">${pre ? `<span>${pre}</span>` : ""}<input class="input" id="w-${path}" data-w="${path}" type="number" min="0" step="${step}" value="${v}">${post ? `<span>${post}</span>` : ""}</div>${help ? `<p class="help">${help}</p>` : ""}</div>`; };
    /* an on/off ask with its limit; the limit shows only while it's on */
    const askCard = (path, ic, title, sub, field) => { const v = path.split(".").reduce((o, k) => o[k], w); return `<fieldset class="ask-card lim-ask ${v ? "on" : ""}"><legend class="sr-only">${title}</legend>
      <label class="ask-head lim-switch"><input type="checkbox" data-wb="${path}" ${v ? "checked" : ""}><span class="ask-ic">${icon(ic)}</span><span class="grow"><b>${title}</b><span class="small muted">${sub}</span></span></label>
      ${v ? `<div class="ask-body lim-body">${field}</div>` : ""}</fieldset>`; };
    const body = {
      1: `<h2>Basics</h2>
        <div class="field"><label for="w-sponsor">Company name</label><input class="input" id="w-sponsor" data-w="sponsor" value="${esc(w.sponsor)}" placeholder="e.g. Smart Axiata"><p class="help">What organizers see.</p></div>
        <div class="field"><label for="w-title">Listing title</label><input class="input" id="w-title" data-w="title" value="${esc(w.title)}" placeholder="e.g. Youth and education partner"></div>
        <div class="field"><label for="w-description">Description</label><textarea class="textarea" id="w-description" data-w="description" rows="3" placeholder="What you sponsor and why, in two or three sentences.">${esc(w.description)}</textarea></div>
        <div class="field"><label for="w-cities">Cities</label><input class="input" id="w-cities" data-w="cities" value="${esc(w.cities)}" placeholder="e.g. Phnom Penh, Siem Reap"></div>
        <div class="cols-3">${num_("minNoticeDays", "Minimum notice", "", "1", "", "days")}${num_("minGuests", "Minimum guests")}${num_("replyDays", "Usual reply", "", "1", "", "days")}</div>
        <div class="field"><span class="label" id="wt-l">Event types</span>
          <div class="chips" role="group" aria-labelledby="wt-l">${EF.typesOf(w).map((t) => { const chip = `<button type="button" class="chip" data-wt="${esc(t)}" aria-pressed="${!!w.eventTypes[t]}">${w.eventTypes[t] ? icon("check", "icon-sm") : ""}${esc(t)}</button>`; return EF.isCustomType(t) ? `<span class="chip-group">${chip}<button type="button" class="chip-x" data-rt="${esc(t)}" aria-label="Remove ${esc(t)}">${icon("x", "icon-sm")}</button></span>` : chip; }).join("")}</div>
          <div class="add-row"><div class="field grow"><label class="sr-only" for="add-type">New event type</label><input class="input" id="add-type" maxlength="40" placeholder="e.g. Hackathon…" autocomplete="off"></div><button type="button" class="btn" data-act="addtype">${icon("plus", "icon-sm")}Add type</button></div>
          <p class="error-text" role="alert" ${addErr.type ? "" : "hidden"}>${icon("circle-x", "icon-sm")}<span>${esc(addErr.type || "")}</span></p></div>`,
      2: `<h2>What you give</h2>
        <p class="small muted">Turn on each kind of support you give. Organizers can only ask for what’s on.</p>
        ${askCard("asks.promo.on", "ticket", "Promo codes or vouchers", "Discount codes for your own products", `<div class="stack-3">
          <div class="field"><span class="label" id="wp-l">Your products</span><p class="help">The codes work on these. Organizers pick from them.</p>
            <div class="chips" role="group" aria-labelledby="wp-l">${EF.productNames(w).map((p) => `<span class="chip-group"><button type="button" class="chip" data-ws="${esc(p)}" aria-pressed="${!!A.promo.services[p]}">${A.promo.services[p] ? icon("check", "icon-sm") : ""}${esc(p)}</button><button type="button" class="chip-x" data-rp="${esc(p)}" aria-label="Remove ${esc(p)}">${icon("x", "icon-sm")}</button></span>`).join("") || `<span class="small muted">No products yet.</span>`}</div>
            <div class="add-row"><div class="field grow"><label class="sr-only" for="add-prod">New product</label><input class="input" id="add-prod" maxlength="40" placeholder="e.g. Mobile data, Iced latte, Ride-hailing…" autocomplete="off"></div><button type="button" class="btn" data-act="addprod">${icon("plus", "icon-sm")}Add product</button></div>
            <p class="error-text" role="alert" ${addErr.prod ? "" : "hidden"}>${icon("circle-x", "icon-sm")}<span>${esc(addErr.prod || "")}</span></p></div>
          <div class="cols-3">${num_("asks.promo.pct", "Default discount", "", "5", "", "%")}${num_("asks.promo.cap", "Default cap per code", "", "500", "", "KHR")}${num_("asks.promo.pctMax", "Highest discount", "", "5", "", "%")}</div>
          <div class="cols-2">${num_("asks.promo.capMax", "Highest cap per code", "", "500", "", "KHR")}${num_("asks.promo.maxValue", "Most code value per event", "All codes used in full. Above this breaks a rule.", "100", "$")}</div></div>`)}
        ${askCard("asks.subs.on", "award", "In-kind items or prizes", "Products, gift cards, subscriptions or prizes you give", `<div class="stack-3">
          <div class="field"><label for="w-asks.subs.label">What you give</label><input class="input" id="w-asks.subs.label" data-w="asks.subs.label" value="${esc(A.subs.label || "")}" maxlength="40" placeholder="e.g. 1-month subscriptions, Gift cards, Coffee vouchers"><p class="help">Plural, as organizers will read it: “5 gift cards”.</p></div>
          <div class="cols-2">${num_("asks.subs.unitValue", "Value of one", "Used to value requests.", "1", "$")}${num_("asks.subs.max", "Most per event", "In total for one event.")}</div></div>`)}
        ${askCard("asks.cash.on", "banknote", "Cash", "For CSR or brand visibility", num_("asks.cash.max", "Most cash per event", "In total for one event.", "100", "$"))}
        ${num_("maxPerGuest", "Most total value per guest", "All support ÷ expected guests. Requests above this are flagged.", "0.5", "$")}`,
      3: `<h2>What you want back</h2><p class="small muted">The AI weighs each benefit by your rating. Organizers never see it.</p>
        ${[...EF.BENEFIT_GROUPS, ...((w.customBenefits || []).length ? [{ id: "custom", label: "Your own", icon: "list-checks", items: w.customBenefits }] : [])].map((g) => `<fieldset class="want-group"><legend class="row-2">${icon(g.icon, "icon-sm")}${esc(g.label)}</legend>
          ${g.items.map((b) => { const cur = EF.wantOf(b.id, w); return `<div class="want-row"><span class="grow small">${esc(b.label)}${b.custom ? ' <span class="tag">Custom</span>' : ""}</span><div class="seg seg-sm" role="group" aria-label="${esc(b.label)}">${["low", "med", "high"].map((x) => `<button type="button" data-want="${b.id}" data-v="${x}" aria-pressed="${cur === x}">${EF.WEIGHT_LABEL[x]}</button>`).join("")}</div>${b.custom ? `<button type="button" class="icon-btn" data-rb="${b.id}" aria-label="Remove ${esc(b.label)}">${icon("x", "icon-sm")}</button>` : '<span class="icon-btn-slot" aria-hidden="true"></span>'}</div>`; }).join("")}</fieldset>`).join("")}
        <div class="add-panel stack-3"><h3 class="h4">Add your own</h3><div class="add-row"><div class="field grow"><label for="add-ben">What the organizer gives</label><input class="input" id="add-ben" maxlength="60" placeholder="e.g. Driver rest area…" autocomplete="off"></div><button type="button" class="btn" data-act="addben">${icon("plus", "icon-sm")}Add benefit</button></div>
          <p class="error-text" role="alert" ${addErr.ben ? "" : "hidden"}>${icon("circle-x", "icon-sm")}<span>${esc(addErr.ben || "")}</span></p></div>`,
      4: `<h2>Focus and budget</h2>
        <div class="field"><span class="label" id="fo-l">Mission focus areas</span><p class="help">Requests that match get a higher mission match.</p>
          <div class="chips" role="group" aria-labelledby="fo-l">${w.focus.map((f) => { const chip = `<button type="button" class="chip" data-wf="${f.id}" aria-pressed="${f.on}">${f.on ? icon("check", "icon-sm") : ""}${esc(f.label)}</button>`; return f.custom ? `<span class="chip-group">${chip}<button type="button" class="chip-x" data-rf="${f.id}" aria-label="Remove ${esc(f.label)}">${icon("x", "icon-sm")}</button></span>` : chip; }).join("")}</div>
          <div class="add-row"><div class="field grow"><label class="sr-only" for="add-focus">New focus area</label><input class="input" id="add-focus" maxlength="40" placeholder="e.g. Tourism…" autocomplete="off"></div><button type="button" class="btn" data-act="addfocus">${icon("plus", "icon-sm")}Add focus</button></div>
          <p class="error-text" role="alert" ${addErr.focus ? "" : "hidden"}>${icon("circle-x", "icon-sm")}<span>${esc(addErr.focus || "")}</span></p></div>
        <fieldset class="stack-3"><legend class="label">Budget <span class="opt">(only your team sees this)</span></legend>
          <div class="field"><label for="w-budget.period">Period</label><input class="input" id="w-budget.period" data-w="budget.period" value="${esc(w.budget.period || "")}" placeholder="e.g. Jan–Mar 2027"></div>
          <div class="cols-2">${num_("budget.inkind", "In-kind", "", "500", "$")}${num_("budget.usedInkind", "In-kind used", "", "100", "$")}</div>
          <div class="cols-2">${num_("budget.cash", "Cash", "", "500", "$")}${num_("budget.usedCash", "Cash used", "", "100", "$")}</div></fieldset>`,
    }[lstep];
    return `<div class="page">
      <div class="page-head"><div><h1>My listing</h1><p class="lead">What organizers see, and what every request is read against.</p></div>${st().sponsor.published ? `<span class="status ready">Published</span>` : `<span class="status warn">Not published</span>`}</div>
      ${pubErr.length ? `<div class="callout warn" role="alert">${icon("triangle-alert")}<span><b>Before you publish, add</b> ${esc(EF.ai.join(pubErr))}.</span></div>` : ""}
      <nav class="steps steps-4" aria-label="Listing steps">${LSTEPS.map((t, i) => `<button type="button" class="step-tab ${i + 1 < lstep ? "done" : ""}" data-act="lstep" data-n="${i + 1}" ${i + 1 === lstep ? 'aria-current="step"' : ""}><span class="n">${i + 1}</span><span class="t">${t}</span></button>`).join("")}</nav>
      <div class="layout-aside">
        <form class="card" id="listform" novalidate><div class="card-body stack">${body}</div>
          <div class="card-foot">${lstep > 1 ? `<button type="button" class="btn" data-act="lstep" data-n="${lstep - 1}">${icon("arrow-left", "icon-sm")}Back</button>` : "<span></span>"}
          <div class="row-2">${lstep < 4 ? `<button type="button" class="btn" data-act="lstep" data-n="${lstep + 1}">Next${icon("arrow-right", "icon-sm")}</button>` : ""}<button type="button" class="btn" data-act="savedraft">Save</button><button type="button" class="btn btn-primary" data-act="publish">${st().sponsor.published ? "Save and update" : "Save and publish"}</button></div></div>
          ${st().sponsor.published ? `<div class="card-foot"><span class="small muted">Organizers can find you and send requests.</span><button type="button" class="btn btn-sm btn-danger-text" data-act="unpublish">Unpublish</button></div>` : ""}</form>
        <aside class="sticky" id="effect" aria-label="Live effect">${effect()}</aside>
      </div>
    </div>`;
  }
  function effect() {
    const sample = st().requests.find((r) => r.status === "review") || st().requests[0];
    if (!sample) return `<div class="card card-pad stack-3"><h2 class="h3">What organizers see</h2><p class="small muted">Your listing appears under Find sponsors once it’s published. Organizers check your rules before they apply, then send requests to your inbox.</p>${EF.listingGaps(work).length ? `<p class="small"><b>Still needed:</b> ${esc(EF.ai.join(EF.listingGaps(work)))}.</p>` : `<p class="small row-2">${icon("circle-check", "icon-sm ok")}Ready to publish.</p>`}</div>`;
    const before = EF.score.evaluate(sample, L()), after = EF.score.evaluate(sample, work);
    const rec = EF.ai.recommend(sample, work, after);
    return `<div class="card card-pad stack" aria-live="polite"><h2 class="h3">Live effect</h2>
      <p class="small muted">A sample request, read with your edits.</p>
      <div class="panel stack-3"><p class="small strong">${esc(sample.name)}</p>
        <div class="row">${ring(after.score, EF.score.RESULT[after.result].cls, "sm")}<div class="stack-2">${result(after.result)}<span class="small muted">Before: ${before.score}</span></div></div>
        <p class="small"><b>Suggested:</b> ${money(rec.inkind)} in-kind${rec.cash ? ` + ${money(rec.cash)} cash` : ""}</p></div>
    </div>`;
  }
  /* tidy what's typed before it's saved */
  const clean = (w) => { const x = JSON.parse(JSON.stringify(w)); x.sponsor = norm(String(x.sponsor || "")); x.title = norm(String(x.title || "")); x.cities = norm(String(x.cities || "")); x.asks.subs.label = norm(String(x.asks.subs.label || "")); return x; };
  const rerender = (sel) => { EF.ui.render({ sameRoute: true, keepScroll: true }); if (sel) document.querySelector(sel)?.focus(); };
  const setPath = (path, v) => { const ks = path.split("."); const last = ks.pop(); ks.reduce((o, k) => o[k], work)[last] = v; };
  function addSimple(kind) {
    const sel = { type: "#add-type", ben: "#add-ben", focus: "#add-focus", prod: "#add-prod" }[kind];
    const el = document.querySelector(sel), v = norm(el.value);
    const list = kind === "type" ? EF.typesOf(work) : kind === "ben" ? EF.allBenefits(work).map((b) => b.label) : kind === "prod" ? EF.productNames(work) : work.focus.map((f) => f.label);
    const dup = list.find((t) => t.toLowerCase() === v.toLowerCase());
    addErr[kind] = !v ? "Type a name first." : dup ? `“${dup}” is already in the list.` : "";
    if (addErr[kind]) { rerender(sel); const e2 = document.querySelector(sel); e2.value = v; e2.setAttribute("aria-invalid", "true"); e2.select(); return; }
    if (kind === "type") work.eventTypes[v] = true;
    if (kind === "ben") work.customBenefits = [...(work.customBenefits || []), { id: "c-" + Date.now().toString(36), label: v, when: "during", want: "med", custom: true }];
    if (kind === "prod") { work.asks.promo.services[v] = true; work.asks.promo.list = [...EF.productNames(work).filter((x) => x !== v), v]; }
    if (kind === "focus") work.focus.push({ id: "f-" + Date.now().toString(36), label: v, on: true, custom: true });
    addErr[kind] = ""; rerender(sel); toast(`Added “${esc(v)}”.`);
  }
  route(/^#\/g\/listing$/, () => ({ role: "g", page: "listing", title: "My listing", tip: "glisting", html: listingView(),
    mount(app) {
      const f = app.querySelector("#listform");
      const upd = () => { app.querySelector("#effect").innerHTML = effect(); };
      f.addEventListener("input", (e) => {
        const el = e.target, d = el.dataset;
        if (d.w) setPath(d.w, el.type === "number" ? Number(el.value) : el.value);
        if (d.wb) { setPath(d.wb, el.checked); return rerender(`[data-wb="${d.wb}"]`); } // shows or hides the limit
        upd();
      });
      f.addEventListener("keydown", (e) => { if (e.key !== "Enter") return; const k = { "add-type": "type", "add-ben": "ben", "add-focus": "focus", "add-prod": "prod" }[e.target.id]; if (k) { e.preventDefault(); addSimple(k); } });
      f.addEventListener("click", (e) => {
        const t = e.target.closest("[data-wt],[data-ws],[data-want],[data-wf],[data-rt],[data-rb],[data-rf],[data-rp]"); if (!t) return;
        const d = t.dataset; let key;
        if (d.rt) { delete work.eventTypes[d.rt]; return rerender("#add-type"); }
        if (d.rp) { delete work.asks.promo.services[d.rp]; work.asks.promo.list = EF.productNames(work); return rerender("#add-prod"); }
        if (d.rb) { work.customBenefits = work.customBenefits.filter((b) => b.id !== d.rb); return rerender("#add-ben"); }
        if (d.rf) { work.focus = work.focus.filter((x) => x.id !== d.rf); return rerender("#add-focus"); }
        if (d.wt) { work.eventTypes[d.wt] = !work.eventTypes[d.wt]; key = `[data-wt="${CSS.escape(d.wt)}"]`; }
        if (d.ws) { work.asks.promo.services[d.ws] = !work.asks.promo.services[d.ws]; key = `[data-ws="${CSS.escape(d.ws)}"]`; }
        if (d.wf) { const x = work.focus.find((y) => y.id === d.wf); x.on = !x.on; key = `[data-wf="${d.wf}"]`; }
        if (d.want) { const cb = (work.customBenefits || []).find((b) => b.id === d.want); if (cb) cb.want = d.v; else work.wants[d.want] = d.v; key = `[data-want="${d.want}"][data-v="${d.v}"]`; }
        rerender(key);
      });
    },
    actions: {
      addtype: () => addSimple("type"), addben: () => addSimple("ben"), addfocus: () => addSimple("focus"), addprod: () => addSimple("prod"),
      lstep: (el) => { addErr = {}; lstep = Number(el.dataset.n); EF.ui.render({ sameRoute: true }); window.scrollTo(0, 0); },
      savedraft: () => { const w = clean(work); EF.store.set((s) => { s.listing = w; s.sponsor.name = w.sponsor || s.sponsor.name; }, { quiet: true }); pubErr = []; toast(st().sponsor.published ? "Saved. Organizers see the update." : "Saved. Publish when you’re ready."); EF.ui.render({ sameRoute: true, keepScroll: true }); },
      publish: () => {
        const w = clean(work);
        pubErr = EF.listingGaps(w);
        if (!w.sponsor) pubErr.unshift("your company name");
        if (pubErr.length) { EF.ui.render({ sameRoute: true }); window.scrollTo(0, 0); return; }
        const was = st().sponsor.published;
        EF.store.set((s) => { s.listing = w; s.sponsor.name = w.sponsor; s.sponsor.published = true; s.requests.forEach((r) => { if (r.status === "review") { delete r.recNote; } }); EF.store.log(was ? "You updated your listing. Open requests were re-read." : "You published your listing. Organizers can now send you requests."); }, { quiet: true });
        work = null; lstep = 1; location.hash = "#/g/dashboard";
        toast(was ? "Listing updated. Open requests re-read." : "Published. Organizers can now find you.");
      },
      unpublish: () => { EF.store.set((s) => { s.sponsor.published = false; EF.store.log("You unpublished your listing. No new requests until you publish again."); }, { quiet: true }); toast("Unpublished. Requests you already have stay open."); EF.ui.render({ sameRoute: true, keepScroll: true }); },
    } }));
})();

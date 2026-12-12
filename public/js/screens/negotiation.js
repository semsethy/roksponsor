/* js/screens/negotiation.js */
/* Negotiation (both sides), the sponsor's Pending negotiations, and its internal approval that drafts the agreement.
   Every counter is a paragraph plus a short AI summary; the structured offer underneath drives the agreement. */
(function () {
  const { esc, icon, money, date, dateRange, route, toast, status, aiTag, khr } = EF.ui;
  const st = () => EF.store.get();
  const L = (r) => EF.store.listingFor(r);
  const num = (v) => Number(v) || 0;

  /* ---------- the offer as two short lists ---------- */
  function gives(o) {
    const out = [];
    if (o && o.promo && o.promo.on) { const v = EF.score.promoValue(o.promo); out.push({ ic: EF.service(EF.svcIds(o.promo)[0]).icon, t: EF.ai.schemeText(o.promo), v: `up to ${money(v.usd)}` }); }
    if (o && o.subs && o.subs.on) out.push({ ic: "award", t: `${o.subs.count} ${EF.itemLabel(o)}`, v: money(o.subs.count * EF.itemUnit(o)) });
    if (o && o.cash && o.cash.on && o.cash.amount) out.push({ ic: "banknote", t: `${money(o.cash.amount)} cash`, v: o.cash.purpose === "csr" ? "CSR visibility" : "brand visibility" });
    return out;
  }
  function offerCard(r, title = `${EF.SN(r)}’s current offer`) {
    const o = r.offer;
    const g = gives(o);
    const ben = Object.keys(r.benefits || {}).length + ((o && o.adds) || []).filter((id) => !(r.benefits || {})[id]).length;
    const inkind = g.length ? (o.promo && o.promo.on ? EF.score.promoValue(o.promo).usd : 0) + (o.subs && o.subs.on ? o.subs.count * EF.itemUnit(o) : 0) : 0;
    return `<section class="card card-pad stack-3" aria-labelledby="off-h"><h2 id="off-h" class="h3">${title}</h2>
      ${g.length ? `<ul class="give-list">${g.map((x) => `<li>${icon(x.ic, "icon-sm")}<span class="grow">${esc(x.t)}</span><span class="small muted nowrap">${esc(x.v)}</span></li>`).join("")}</ul>` : `<p class="small muted">No offer yet.</p>`}
      ${g.length ? `<dl class="kv kv-tight"><dt>In-kind</dt><dd class="num strong">${money(inkind)}</dd><dt>Cash</dt><dd class="num strong">${money(o.cash && o.cash.on ? o.cash.amount : 0)}</dd><dt>In return</dt><dd>${ben} benefits${o.adds && o.adds.length ? ` <span class="muted">incl. ${o.adds.map((id) => esc((EF.benefit(id, L(r)) || { label: id }).label.toLowerCase())).join(", ")}</span>` : ""}</dd></dl>` : ""}
    </section>`;
  }

  /* ---------- the thread ---------- */
  function thread(r, role) {
    if (!r.thread.length) return "";
    const lastIdx = r.thread.length - 1;
    return `<ol class="thread" aria-label="Negotiation">${r.thread.map((m, i) => {
      const fromGrab = m.from === "grab", mine = (role === "g") === fromGrab;
      const who = fromGrab ? `${EF.SN(r)} partnerships team` : `${r.contact}, ${r.org}`;
      const bullets = fromGrab ? EF.ai.summarizeGrab(m) : m.summary || [];
      const sumTitle = mine ? "Summary" : fromGrab ? `What ${EF.SN(r)} wants` : "What they’re asking for";
      return `<li class="msg ${mine ? "mine" : ""}">
        <div class="msg-head"><span class="avatar sm" aria-hidden="true">${fromGrab ? esc(EF.ui.initials(EF.SN(r))) : esc(EF.ui.initials(r.contact))}</span><b>${esc(mine ? "You" : who)}</b><span class="small muted">${date(m.d)} · ${m.t}</span><span class="tag">Round ${i + 1}</span></div>
        ${bullets.length ? `<div class="msg-sum"><div class="row between"><b class="small">${sumTitle}</b>${aiTag()}</div><ul>${bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul></div>` : ""}
        <details class="msg-full" ${i === lastIdx && !mine ? "open" : ""}><summary class="small strong">${mine ? "Your message" : "Full message"}</summary><p class="msg-text">${esc(m.text)}</p></details>
      </li>`;
    }).join("")}</ol>`;
  }

  /* ================= sponsor: Pending negotiations ================= */
  function listView() {
    const rows = st().requests.filter((r) => ["negotiating", "approving", "agreement"].includes(r.status));
    const mine = rows.filter((r) => (r.status === "negotiating" && r.turn === "grab") || r.status === "approving");
    const wait = rows.filter((r) => !mine.includes(r));
    const row = (r) => {
      const last = r.thread[r.thread.length - 1];
      const line = r.status === "approving" ? "Both sides agree. Needs internal approval." : r.status === "agreement" ? `Agreement sent ${date(r.agreement.sentOn)}` : last ? (last.from === "org" ? (last.summary || [])[0] || "Replied" : "You sent a counter-proposal") : "";
      const href = r.status === "negotiating" ? `#/g/negotiate/${r.id}` : `#/g/approve/${r.id}`;
      return `<a class="rowlink neg-row" href="${href}"><span class="round-n" aria-label="Round ${r.thread.length}">${r.thread.length || "—"}</span><div class="grow stack-2"><p class="title">${esc(r.name)}</p><p class="meta">${esc(r.org)} · ${esc(line)}</p></div>${status(r, "g")}${icon("chevron-right", "icon chev")}</a>`;
    };
    const block = (t, xs, empty) => `<section class="stack-3" aria-label="${t}"><h2 class="h3">${t} <span class="muted num">${xs.length}</span></h2>${xs.length ? `<div class="card list">${xs.map(row).join("")}</div>` : `<p class="small muted empty-line">${empty}</p>`}</section>`;
    return `<div class="page">
      <div class="page-head"><div><h1>Pending negotiations</h1><p class="lead">Counters in progress, newest move first.</p></div></div>
      ${block("Your move", mine, "Nothing waiting on you.")}
      ${block("Waiting for the organizer", wait, "No counters out.")}
    </div>`;
  }
  route(/^#\/g\/negotiations$/, () => ({ role: "g", page: "negotiations", title: "Pending negotiations", tip: "negotiate", html: listView() }));

  /* ================= sponsor: one negotiation ================= */
  const comp = {}; // id → { picked: Set, text, step: "pick" | "edit", busy }
  function composer(r) {
    const c = comp[r.id] || (comp[r.id] = { picked: null, text: "", step: "pick" });
    const items = EF.ai.counterItems(r, L(r));
    if (!c.picked) c.picked = new Set(items.filter((i) => i.on).map((i) => i.key));
    const pick = `<fieldset class="stack-2"><legend class="row between grow"><b>AI suggestions and flags</b>${aiTag()}</legend>
      ${items.map((i) => `<label class="opt-card sug ${i.kind}"><input type="checkbox" name="sug" value="${esc(i.key)}" ${c.picked.has(i.key) ? "checked" : ""}><span class="sug-kind">${icon(i.kind === "offer" ? "gift" : "heart-handshake", "icon-sm")}${i.kind === "offer" ? "You give" : "You get"}</span><span class="grow small">${esc(i.label)}</span></label>`).join("")}</fieldset>`;
    if (c.step === "pick") return `<form class="card card-pad stack composer" id="cpick" aria-labelledby="cp-h"><h2 id="cp-h" class="h3">Your counter-proposal</h2>${pick}
      <button type="submit" class="btn btn-primary" ${c.busy ? "disabled aria-busy=\"true\"" : ""}>${icon(c.busy ? "hourglass" : "sparkles", "icon-sm")}${c.busy ? "Drafting…" : "Draft the message"}</button></form>`;
    return `<form class="card card-pad stack composer" id="csend" aria-labelledby="cs-h" novalidate><div class="row between"><h2 id="cs-h" class="h3">Your counter-proposal</h2>${aiTag("Drafted by AI · edit freely")}</div>
      <ul class="chips" aria-label="Included">${items.filter((i) => c.picked.has(i.key)).map((i) => `<li class="chip static">${icon(i.kind === "offer" ? "gift" : "heart-handshake", "icon-sm")}${esc(i.label)}</li>`).join("")}</ul>
      <div class="field"><label for="ctext">Message to ${esc(r.contact)}</label><textarea class="textarea msg-edit" id="ctext" rows="10">${esc(c.text)}</textarea></div>
      <p class="error-text" id="cerr" hidden>${icon("circle-x", "icon-sm")}Write a message first.</p>
      <div class="row-wrap"><button type="submit" class="btn btn-primary" ${c.busy ? "disabled" : ""}>${icon("send", "icon-sm")}Send counter-proposal</button><button type="button" class="btn btn-ghost" data-act="repick">${icon("arrow-left", "icon-sm")}Change suggestions</button></div></form>`;
  }
  function negView(id) {
    const r = EF.store.request(id);
    if (!r) return `<div class="page"><div class="card empty"><h1>Not found</h1><a class="btn" href="#/g/negotiations">Back</a></div></div>`;
    const myTurn = r.status === "review" || (r.status === "negotiating" && r.turn === "grab");
    const after = ["approving", "agreement", "ongoing", "report", "closed"].includes(r.status);
    const lastOrg = r.status === "negotiating" && r.turn === "grab" ? EF.ai.lastOrg(r) : null;
    return `<div class="page">
      <a class="backlink" href="#/g/negotiations">${icon("arrow-left", "icon-sm")}Pending negotiations</a>
      <div class="page-head"><div><h1>${esc(r.name)}</h1><p class="lead">${esc(r.org)} · ${dateRange(r.dateFrom, r.dateTo)}</p></div><div class="row-wrap">${status(r, "g")}<a class="btn btn-sm btn-ghost" href="#/g/review/${r.id}">${icon("file-text", "icon-sm")}Open review</a></div></div>
      ${after ? `<div class="callout ready">${icon("circle-check")}<span><b>Both sides agree.</b> <a href="#/g/approve/${r.id}">${r.approval ? "Open the agreement" : "Go to internal approval"}</a>.</span></div>` : ""}
      <div class="layout-aside">
        <div class="stack-6">
          ${thread(r, "g") || `<div class="callout info">${icon("sparkles")}<span>No messages yet. Pick what to offer and ask for; the AI drafts the message.</span></div>`}
          ${r.status === "negotiating" && r.turn === "org" ? `<div class="callout neutral">${icon("hourglass")}<span><b>Waiting for ${esc(r.org)}.</b> They see your message and its summary. You’ll see their reply here as soon as they send it.</span></div>` : ""}
          ${myTurn ? composer(r) : ""}
        </div>
        <aside class="sticky stack" aria-label="Offer">
          ${offerCard(r)}
          ${lastOrg ? `<div class="card card-pad stack-3"><h2 class="h3">Their terms work?</h2><button type="button" class="btn btn-primary btn-block" data-act="acceptterms">${icon("handshake", "icon-sm")}Accept their terms</button><p class="small muted">Goes to internal approval. Then the agreement.</p></div>` : ""}
          ${myTurn ? `<button type="button" class="btn btn-danger btn-block" data-act="declineneg">Decline</button>` : ""}
        </aside>
      </div>
    </div>`;
  }
  route(/^#\/g\/negotiate\/([\w-]+)$/, (id) => ({
    role: "g", page: "negotiate", title: "Negotiation", tip: "negotiate", html: negView(id),
    mount(app) {
      const r = EF.store.request(id);
      const pf = app.querySelector("#cpick");
      // one cash answer at a time: accepting their figure and meeting halfway exclude each other
      if (pf) pf.addEventListener("change", (e) => {
        const v = e.target.value;
        if (e.target.checked && (v === "cash" || v === "cashmid")) pf.querySelectorAll('input[name="sug"]').forEach((i) => { if (i !== e.target && (i.value === "cash" || i.value === "cashmid")) i.checked = false; });
      });
      if (pf) pf.addEventListener("submit", async (e) => {
        e.preventDefault();
        const keys = [...pf.querySelectorAll('input[name="sug"]:checked')].map((i) => i.value);
        const items = EF.ai.counterItems(r, L(r)).filter((i) => keys.includes(i.key));
        comp[id].picked = new Set(keys);
        comp[id].busy = true; EF.ui.render({ sameRoute: true, keepScroll: true });
        const live = EF.live ? await EF.live.draftCounter(r, items, L(r)) : null;
        comp[id].busy = false;
        comp[id].text = live || EF.ai.draftCounter(r, items, L(r));
        comp[id].step = "edit";
        EF.ui.render({ sameRoute: true, keepScroll: true });
        document.querySelector("#ctext")?.focus();
      });
      const sf = app.querySelector("#csend");
      if (sf) sf.addEventListener("submit", async (e) => {
        e.preventDefault();
        const text = sf.querySelector("#ctext").value.trim();
        if (!text) { sf.querySelector("#cerr").hidden = false; return sf.querySelector("#ctext").focus(); }
        const items = EF.ai.counterItems(r, L(r)).filter((i) => comp[id].picked.has(i.key));
        const snap = EF.store.snapshot();
        comp[id].busy = true; EF.ui.render({ sameRoute: true, keepScroll: true });
        const summary = EF.live ? await EF.live.summarizeGrab(text, r) : null;
        delete comp[id];
        EF.store.grabCounter(id, text, items, summary);
        location.hash = "#/g/negotiations";
        toast(`Counter-proposal sent to ${esc(r.org)}.`, () => { EF.store.undo(snap); location.hash = `#/g/negotiate/${id}`; });
      });
      const ta = app.querySelector("#ctext");
      if (ta) ta.addEventListener("input", () => { comp[id].text = ta.value; });
    },
    actions: {
      repick: () => { comp[id].step = "pick"; EF.ui.render({ sameRoute: true, keepScroll: true }); },
      acceptterms: () => { const snap = EF.store.snapshot(); EF.store.grabAccept(id, "terms"); location.hash = `#/g/approve/${id}`; toast("Terms accepted. Approve internally to draft the agreement.", () => { EF.store.undo(snap); location.hash = `#/g/negotiate/${id}`; }); },
      declineneg: () => { location.hash = `#/g/review/${id}?decline`; },
    },
  }));

  /* ================= sponsor: internal approval → agreement ================= */
  function approveView(id) {
    const r = EF.store.request(id);
    if (!r || !r.offer) return `<div class="page"><div class="card empty"><h1>Nothing to approve yet</h1><a class="btn" href="#/g/negotiations">Back</a></div></div>`;
    const B = L(r).budget, o = r.offer;
    const inkind = (o.promo && o.promo.on ? EF.score.promoValue(o.promo).usd : 0) + (o.subs && o.subs.on ? o.subs.count * EF.itemUnit(o) : 0);
    const cash = o.cash && o.cash.on ? num(o.cash.amount) : 0;
    const bar = (label, used, add, total) => !total ? "" : `<div class="budget-row"><div class="row between small"><span>${label}</span><span class="num muted">${money(used + add)} of ${money(total)}</span></div>
      <div class="budget-bar" role="img" aria-label="${label}: ${money(used)} used, this adds ${money(add)}, of ${money(total)}"><i style="width:${Math.min(100, (used / total) * 100)}%"></i><b style="width:${Math.max(0, Math.min(100 - (used / total) * 100, (add / total) * 100))}%"></b></div></div>`;
    const t = EF.agreement.terms(r, L(r));
    const approved = !!r.approval;
    return `<div class="page">
      <a class="backlink" href="#/g/negotiations">${icon("arrow-left", "icon-sm")}Pending negotiations</a>
      <div class="page-head"><div><h1>${esc(r.name)}</h1><p class="lead">${esc(r.org)} · ${dateRange(r.dateFrom, r.dateTo)}</p></div>${status(r, "g")}</div>
      <div class="callout neutral internal">${icon("lock")}<span><b>Internal to your team.</b> The organizer only sees “Agreement in preparation”.</span></div>
      <div class="layout-aside">
        <div class="stack-6">
          ${approved ? `<section class="stack-3" aria-label="Agreement"><div class="row between"><h2>Agreement draft</h2>${aiTag("Drafted by AI from the final offer")}</div>${EF.agreement.html(r, L(r))}</section>` : `
          <section class="card card-pad stack" aria-labelledby="fo-h"><h2 id="fo-h">Final terms</h2>
            <div class="cols-2 terms-cols">
              <div class="stack-2"><h3 class="small strong row-2">${icon("gift", "icon-sm")}${esc(EF.SN(r))} gives</h3><ul class="plain-list small">${t.gives.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
              <div class="stack-2"><h3 class="small strong row-2">${icon("handshake", "icon-sm")}${esc(r.org)} gives</h3><ul class="plain-list small">${[...t.deliver.before, ...t.deliver.during, ...t.deliver.after].slice(0, 9).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
            </div></section>
          ${r.thread.length ? `<details class="card card-pad"><summary class="strong">Negotiation (${r.thread.length} round${r.thread.length > 1 ? "s" : ""})</summary>${thread(r, "g")}</details>` : ""}`}
        </div>
        <aside class="sticky stack" aria-label="Approval">
          <section class="card card-pad stack-3" aria-labelledby="bud-h"><div class="row between"><h2 id="bud-h" class="h3">Budget${B.period ? `, ${esc(B.period)}` : ""}</h2></div>
            ${bar("In-kind", B.usedInkind, approved || r.status !== "approving" ? 0 : inkind, B.inkind)}${bar("Cash", B.usedCash, approved || r.status !== "approving" ? 0 : cash, B.cash)}
            <p class="small muted">This partnership: ${money(inkind)} in-kind, ${money(cash)} cash.</p></section>
          <section class="card card-pad stack-3">
            ${!approved ? `<h2 class="h3">Approve the final offer</h2><p class="small muted">As ${esc([st().me && st().me.name, st().me && st().me.title].filter(Boolean).join(", ") || "your partnerships team")}.</p><button type="button" class="btn btn-primary btn-block" data-act="approve">${icon("badge-check", "icon-sm")}Approve and draft agreement</button>`
              : r.status === "approving" ? `<p class="row-2 small">${icon("badge-check", "icon-sm ok")}Approved by ${esc(r.approval.by)}</p><button type="button" class="btn btn-primary btn-block" data-act="sendag">${icon("send", "icon-sm")}Send to organizer</button><button type="button" class="btn btn-block" data-act="agpdf">${icon("download", "icon-sm")}Download PDF</button>`
              : `<p class="row-2 small">${icon("circle-check", "icon-sm ok")}Sent ${date(r.agreement.sentOn)}${r.agreement.signedOn ? ` · signed ${date(r.agreement.signedOn)}` : " · waiting for signature"}</p><button type="button" class="btn btn-block" data-act="agpdf">${icon("download", "icon-sm")}Download PDF</button>${r.agreement.signedOn ? `<a class="btn btn-block" href="#/g/events/${r.id}">${icon("messages-square", "icon-sm")}Open on-going event</a>` : ""}`}
          </section>
        </aside>
      </div>
    </div>`;
  }
  const agpdf = (id) => { const r = EF.store.request(id); EF.pdf.download(`agreement-${r.id.replace("r-", "")}.pdf`, EF.agreement.pdf(r, L(r))); toast("Agreement PDF downloaded."); };
  route(/^#\/g\/approve\/([\w-]+)$/, (id) => ({
    role: "g", page: "approve", title: "Internal approval", tip: "approve", html: approveView(id),
    actions: {
      approve: () => { const snap = EF.store.snapshot(); EF.store.approve(id); toast("Approved. The AI drafted the agreement.", () => EF.store.undo(snap)); window.scrollTo(0, 0); },
      sendag: () => { const r = EF.store.request(id); const snap = EF.store.snapshot(); EF.store.sendAgreement(id); toast(`Agreement sent to ${esc(r.org)}. Proposal accepted.`, () => EF.store.undo(snap)); },
      agpdf: () => agpdf(id),
    },
  }));

  EF.neg = { thread, offerCard, gives, agpdf };
})();

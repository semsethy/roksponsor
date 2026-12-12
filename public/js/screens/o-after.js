/* js/screens/o-after.js */
/* Organizer: My requests. One card per live request with a 5-stage tracker
   (Sent · Sponsor review · Negotiation · Agreement · Report) and the one thing to do now. */
(function () {
  const { esc, icon, money, date, dateRange, status, route, toast, aiTag } = EF.ui;
  const st = () => EF.store.get();
  const L = (r) => EF.store.listingFor(r);
  const mine = () => EF.store.own().filter((r) => r.status);

  const STAGES = [["Sent", "Sent"], ["Sponsor review", "Review"], ["Negotiation", "Talks"], ["Agreement", "Agree"], ["Report", "Report"]];
  function tracker(r) {
    const at = { review: 1, negotiating: 2, approving: 3, agreement: 3, ongoing: 4, report: 4, closed: 5, declined: 1 }[r.status];
    const skipped = !r.thread.length && at > 2;
    const meta = [
      date(r.sent),
      r.status === "review" ? `Usually ${L(r).replyDays} days` : r.status === "declined" ? "Declined" : "Done",
      skipped ? "Skipped: accepted as asked" : r.status === "negotiating" ? (r.turn === "org" ? "Your turn" : `${esc(EF.SN(r))}’s turn`) : at > 2 ? `${r.thread.length} round${r.thread.length > 1 ? "s" : ""}` : "If they counter",
      r.status === "approving" ? "In preparation" : r.status === "agreement" ? "Sign now" : at > 3 ? `Signed ${date(r.agreement.signedOn)}` : "",
      r.status === "ongoing" ? (r.report && r.report.ask ? `${esc(EF.SN(r))} asked for more` : "After the event") : r.status === "report" ? `${esc(EF.SN(r))} is checking` : r.status === "closed" ? "Approved · closed" : "",
    ];
    const items = STAGES.map(([t, short], i) => {
      const s = i < at ? "done" : i === at ? "now" : "next";
      const end = r.status === "declined" && i === 1 ? "declined" : "";
      const dot = s === "done" ? icon(end ? "x" : skipped && i === 2 ? "minus" : "check", "icon-sm") : "";
      return `<li class="${s} ${end} ${skipped && i === 2 ? "skipped" : ""}" ${s === "now" ? 'aria-current="step"' : ""}>
        <span class="bar" aria-hidden="true"></span>
        <span class="head"><span class="dot" aria-hidden="true">${dot}</span><span class="t"><span class="t-long">${t}</span><span class="t-short" aria-hidden="true">${short}</span></span>${s === "now" ? '<span class="now-tag">Now</span>' : ""}<span class="sr-only">${s === "done" ? ", done" : s === "next" ? ", not yet" : ", current step"}</span></span>
        <span class="meta">${esc(meta[i])}</span></li>`;
    }).join("");
    const cur = at < 5 ? STAGES[at][0] : "";
    return `<div class="tracker-wrap"><ol class="tracker" style="--n:5" aria-label="Progress">${items}</ol>
      ${cur ? `<p class="tracker-now" aria-hidden="true"><b>Step ${at + 1} of 5 · ${cur}</b>${meta[at] ? ` · ${esc(meta[at])}` : ""}</p>` : ""}</div>`;
  }

  /* ---------- the one thing to do now ---------- */
  const replyOpen = {};
  function negotiation(r) {
    const yourTurn = r.turn === "org";
    const busy = replyOpen[r.id] && replyOpen[r.id].busy;
    return `<div class="stack">
      ${yourTurn ? `<div class="callout warn">${icon("message-square-reply")}<span><b>${esc(EF.SN(r))} sent a counter-proposal.</b> Read the summary, then accept or reply. Replying is free.</span></div>` : `<div class="callout info">${icon("hourglass")}<span><b>Your reply is with ${esc(EF.SN(r))}.</b> You’ll see their answer here.</span></div>`}
      <div class="neg-grid">
        <div class="stack">${EF.neg.thread(r, "o")}
          ${yourTurn && replyOpen[r.id] ? `<form class="card card-pad stack composer" id="replyform" novalidate aria-labelledby="rp-h">
            <div class="row between"><h3 id="rp-h">Your reply</h3><button type="button" class="btn btn-sm" data-act="helpreply" ${busy ? "disabled aria-busy=\"true\"" : ""}>${icon(busy ? "hourglass" : "sparkles", "icon-sm")}${busy ? "Writing…" : "Help me write it"}</button></div>
            <div class="field"><label class="sr-only" for="rtext">Your reply to ${esc(EF.SN(r))}</label><textarea class="textarea msg-edit" id="rtext" rows="8" placeholder="Say what works, what you’d change and why…">${esc(replyOpen[r.id].text || "")}</textarea></div>
            <p class="error-text" id="rerr" hidden>${icon("circle-x", "icon-sm")}Write your reply first.</p>
            <div class="row-wrap"><button type="submit" class="btn btn-primary">${icon("send", "icon-sm")}Send reply</button><button type="button" class="btn btn-ghost" data-act="closereply">Cancel</button></div>
          </form>` : ""}
        </div>
        <div class="stack">${EF.neg.offerCard(r, `${EF.SN(r)}’s offer`)}
          ${yourTurn && !replyOpen[r.id] ? `<button type="button" class="btn btn-primary btn-block" data-act="acceptoffer">${icon("check", "icon-sm")}Accept offer</button><button type="button" class="btn btn-block" data-act="openreply">${icon("reply", "icon-sm")}Reply with changes</button>` : ""}
        </div>
      </div></div>`;
  }
  function signBlock(r) {
    return `<div class="stack">
      <div class="callout ready">${icon("badge-check")}<span><b>${esc(EF.SN(r))} accepted your proposal.</b> Read the agreement, then sign it.</span></div>
      <details class="card ag-wrap" open><summary class="card-pad row between"><span class="strong row-2">${icon("file-signature", "icon-sm")}Sponsorship agreement</span><span class="small muted">Sent ${date(r.agreement.sentOn)}</span></summary><div class="card-pad">${EF.agreement.html(r, L(r))}</div></details>
      <form class="card card-pad stack sign-form" id="signform" novalidate aria-labelledby="sg-h">
        <h3 id="sg-h">Sign for ${esc(r.org)}</h3>
        <div class="cols-2"><div class="field"><label for="sname">Your full name</label><input class="input sig-input" id="sname" value="${esc(st().org.person)}" autocomplete="name" required></div>
        <div class="field"><span class="label">Date</span><p class="strong">${date(EF.DEMO_TODAY)}</p></div></div>
        <label class="opt-card"><input type="checkbox" id="sok"><span class="small">I agree to these terms on behalf of ${esc(r.org)}.</span></label>
        <p class="error-text" id="serr" hidden>${icon("circle-x", "icon-sm")}<span></span></p>
        <div class="row-wrap"><button type="submit" class="btn btn-primary">${icon("signature", "icon-sm")}Accept and sign</button><button type="button" class="btn" data-act="agpdf" data-id="${r.id}">${icon("download", "icon-sm")}Download PDF</button></div>
      </form></div>`;
  }
  function stateBlock(r) {
    if (r.status === "review") return "";
    if (r.status === "negotiating") return negotiation(r);
    if (r.status === "approving") return `<div class="callout info">${icon("file-signature")}<span><b>Agreement in preparation.</b> ${esc(EF.SN(r))} is approving the final terms.</span></div>${r.thread.length ? `<details class="history"><summary class="small strong">Negotiation (${r.thread.length} round${r.thread.length > 1 ? "s" : ""})</summary>${EF.neg.thread(r, "o")}</details>` : ""}`;
    if (r.status === "agreement") return signBlock(r);
    if (["ongoing", "report"].includes(r.status)) return `<div class="callout ready">${icon("handshake")}<span><b>The partnership is on.</b> ${r.status === "report" ? `Your report is with ${esc(EF.SN(r))}.` : `Chat with ${esc(EF.SN(r))} and send your report after the event.`}</span></div>
      <div class="row-wrap"><a class="btn btn-primary" href="#/o/events/${r.id}">${icon("messages-square", "icon-sm")}Open on-going event</a><button type="button" class="btn" data-act="agpdf" data-id="${r.id}">${icon("download", "icon-sm")}Agreement PDF</button></div>`;
    if (r.status === "declined") return `<div class="callout danger">${icon("circle-x")}<span><b>${esc(EF.SN(r))} declined:</b> ${esc((r.decline.reasons || []).map(EF.ui.lcFirst).join("; "))}.${r.decline.note ? ` “${esc(r.decline.note)}”` : ""}</span></div>`;
    return "";
  }
  function card(r) {
    const v = EF.score.askValue(r.ask);
    return `<article class="card req-card" id="req-${r.id}">
      <div class="card-head" style="align-items:flex-start"><div class="stack-2"><h2>${esc(r.name)}</h2><p class="small muted">To ${esc(EF.SN(r))} · sent ${date(r.sent)} · asked ${money(v.inkind)} in-kind${v.cash ? ` + ${money(v.cash)} cash` : ""}</p></div>${status(r, "o")}</div>
      <div class="card-body stack">${tracker(r)}${stateBlock(r)}
        <details class="history"><summary class="small strong">History (${r.history.length})</summary><ol class="stack-2 small" style="padding-left:var(--s-5);margin-top:var(--s-3)">${r.history.map((h) => `<li><span class="muted">${date(h.d)}</span> · ${esc(h.t)}</li>`).join("")}</ol></details>
      </div></article>`;
  }
  function requestsView() {
    const all = mine();
    const live = all.filter((r) => !["closed", "declined"].includes(r.status)).sort((a, b) => (EF.ui.needsOrg(b) ? 1 : 0) - (EF.ui.needsOrg(a) ? 1 : 0));
    const past = all.filter((r) => ["closed", "declined"].includes(r.status));
    const draftWaiting = !EF.store.mine() || !EF.store.mine().status;
    return `<div class="page">
      <div class="page-head"><div><h1>My requests</h1><p class="lead">Where each request is, and what’s yours to do.</p></div><a class="btn ${live.length ? "" : "btn-primary"}" href="#/o/request" data-act="newreq">${icon("plus", "icon-sm")}New request</a></div>
      ${live.length ? live.map(card).join("") : `<div class="card empty"><span class="badge">${icon("inbox", "icon-lg")}</span><h2>No requests in progress</h2><p>${draftWaiting ? "Your draft is saved." : ""}</p><a class="btn btn-primary" href="#/o/request">Start a request</a></div>`}
      ${past.length ? `<section class="stack-3" aria-labelledby="past-h"><h2 id="past-h">Past requests</h2>
        <div class="card list">${past.map((p) => `<div class="rowlink past-row"><div><p class="title">${esc(p.name)}</p><p class="meta">${dateRange(p.dateFrom, p.dateTo)}${p.report && p.report.approvedOn ? ` · report approved ${date(p.report.approvedOn)}` : ""}</p></div>${status(p, "o")}${p.status === "closed" ? `<a class="btn btn-sm btn-ghost" href="#/o/events/${p.id}">Open</a>` : "<span></span>"}</div>`).join("")}</div></section>` : ""}
    </div>`;
  }
  const curId = () => (mine().find((r) => r.status === "negotiating" && r.turn === "org") || {}).id;
  route(/^#\/o\/requests$/, () => {
    if (!st().signedUp) return { redirect: "#/o/signup" };
    return { role: "o", page: "requests", title: "My requests", tip: "requests", html: requestsView(),
      mount(app) {
        const f = app.querySelector("#replyform");
        if (f) {
          const id = curId(), ta = f.querySelector("#rtext");
          ta.addEventListener("input", () => { replyOpen[id].text = ta.value; });
          f.addEventListener("submit", async (e) => {
            e.preventDefault();
            const text = ta.value.trim();
            if (!text) { f.querySelector("#rerr").hidden = false; return ta.focus(); }
            const snap = EF.store.snapshot(); delete replyOpen[id];
            const r = EF.store.request(id);
            const live = EF.live ? await EF.live.summarizeOrg(text, r, L(r)) : null;
            EF.store.orgCounter(id, text, live);
            toast(`Reply sent to ${esc(EF.SN(r))}.`, () => EF.store.undo(snap));
          });
        }
        const sf = app.querySelector("#signform");
        if (sf) sf.addEventListener("submit", (e) => {
          e.preventDefault();
          const name = sf.querySelector("#sname").value.trim(), ok = sf.querySelector("#sok").checked;
          const err = sf.querySelector("#serr");
          if (!name || !ok) { err.hidden = false; err.querySelector("span").textContent = !name ? "Type your full name to sign." : "Tick the box to agree."; return (!name ? sf.querySelector("#sname") : sf.querySelector("#sok")).focus(); }
          const id = mine().find((r) => r.status === "agreement").id;
          EF.store.sign(id, name);
          location.hash = `#/o/events/${id}`;
          toast("Signed. The partnership is on.");
        });
      },
      actions: {
        newreq: () => { const m = EF.store.mine(); if (m && m.status) EF.store.newDraft(); location.hash = "#/o/request"; },
        acceptoffer: () => { const id = curId(); const snap = EF.store.snapshot(); EF.store.orgAccept(id); toast(`Offer accepted. ${esc(EF.SN(EF.store.request(id)))} prepares the agreement.`, () => EF.store.undo(snap)); },
        openreply: () => { replyOpen[curId()] = { text: "" }; EF.ui.render({ sameRoute: true, keepScroll: true }); document.querySelector("#rtext")?.focus(); },
        closereply: () => { delete replyOpen[curId()]; EF.ui.render({ sameRoute: true, keepScroll: true }); },
        helpreply: async () => {
          const id = curId(), r = EF.store.request(id);
          replyOpen[id].busy = true; EF.ui.render({ sameRoute: true, keepScroll: true });
          const live = EF.live ? await EF.live.draftReply(r, L(r), replyOpen[id].text) : null;
          replyOpen[id].busy = false;
          replyOpen[id].text = live || EF.ai.draftReply(r, L(r));
          EF.ui.render({ sameRoute: true, keepScroll: true }); document.querySelector("#rtext")?.focus();
          toast(`Drafted from ${esc(EF.SN(r))}’s offer. Edit it before sending.`);
        },
        agpdf: (el) => EF.neg.agpdf(el.dataset.id),
      } };
  });
})();

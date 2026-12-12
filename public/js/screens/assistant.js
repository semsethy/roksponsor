/* js/screens/assistant.js */
/* Ask RokSponsor: the organizer's assistant, in a drawer (native <dialog>).
   Two jobs: which sponsors fit, and a first proposal from four short answers. Starter chips make it one tap
   per step; typed text is answered by the live AI when the viewer can use it, else routed by keyword. */
(function () {
  const { esc, icon, toast, aiTag, money } = EF.ui;
  const st = () => EF.store.get();
  const L = () => st().listing;

  EF.ASSIST_SAMPLE = { event: "Phnom Penh Youth Tech Forum at Koh Pich", when: "20 Feb 2027, about 800 students", need: "Rides for guests", give: "Logo on the backdrop, social posts and a booth" };
  const Q = [
    { k: "event", q: "What’s the event, and where is it?", chips: [EF.ASSIST_SAMPLE.event] },
    { k: "when", q: "When is it, and how many guests do you expect?", chips: [EF.ASSIST_SAMPLE.when] },
    { k: "need", q: "What do you need most from a sponsor?", chips: ["Rides for guests", "Food for volunteers", "Prizes for winners", "Cash for the venue"] },
    { k: "give", q: "What can you offer a sponsor in return?", chips: [EF.ASSIST_SAMPLE.give] },
  ];
  const A = { msgs: [], flow: null, step: 0, ans: {}, typing: false, draft: null };
  const START = ["Which sponsors fit my event?", "Help me write a proposal"];
  const bot = (html, chips) => A.msgs.push({ from: "bot", html, chips: chips || [] });
  const me = (text) => A.msgs.push({ from: "me", text });

  function greet() { if (!A.msgs.length) bot(`Hi ${esc(st().org.person.split(" ")[0])}. I can find sponsors that fit your event, draft your first proposal, or answer questions about sponsorship.`, START); }

  function matchCards() {
    const d = st().draft;
    const list = EF.ai.matchSponsors(d, st().sponsors).slice(0, 5);
    if (!list.length) return `<p class="small">No sponsors have published a listing yet. Check back soon.</p>`;
    return `<ul class="as-cards">${list.map((x) => `<li class="as-card"><div class="row between"><b>${esc(x.name)}</b><span class="status ${x.fit === "Check the rules" || x.fit === "Weak fit" ? "warn" : "ready"}">${esc(x.fit)}</span></div>
      <p class="small muted">${esc(x.why)}</p><a class="btn btn-sm btn-primary" href="#/o/listing/${esc(x.id)}" data-act="assistclose">${icon("arrow-right", "icon-sm")}Open ${esc(x.name)}’s listing</a></li>`).join("")}</ul>`;
  }
  function draftCard(d) {
    const a = d.ask, asks = [];
    if (a.promo.on) asks.push(EF.score.schemeComplete(a.promo) ? `${EF.ai.schemeText(a.promo)}` : `${EF.svcLabel(a.promo)} codes`);
    if (a.subs.on) asks.push(`${a.subs.count} ${EF.itemLabel(a)}`);
    if (a.cash.on) asks.push(`${money(a.cash.amount)} cash`);
    const n = Object.keys(d.benefits).length;
    return `<div class="as-draft"><p class="strong">${esc(d.name)}</p>
      <dl class="kv kv-tight small"><dt>When</dt><dd>${d.dateFrom ? EF.ui.date(d.dateFrom) : "Add the date"}${d.venue ? ` · ${esc(d.venue)}` : ""}</dd><dt>Guests</dt><dd>${Number(d.guests || 0).toLocaleString()} ${esc(String(d.audience).toLowerCase())}</dd><dt>Ask</dt><dd>${asks.map(esc).join("; ") || "Add what you need"}</dd><dt>Offer</dt><dd>${n} benefit${n === 1 ? "" : "s"}</dd></dl>
      <button type="button" class="btn btn-sm btn-primary" data-act="assistapply">${icon("clipboard-list", "icon-sm")}Put it in the request form</button></div>`;
  }

  function startMatch() {
    A.flow = "match";
    const d = st().draft;
    bot(d.name ? `For <b>${esc(d.name)}</b>, here’s who fits:` : "Here are the sponsors on RokSponsor, best fit first:");
    bot(matchCards(), ["Help me write a proposal"]);
  }
  function startDraft() { A.flow = "draft"; A.step = 0; A.ans = {}; bot("Four quick questions, then I’ll draft it. " + esc(Q[0].q), Q[0].chips); }
  async function answer(text) {
    A.ans[Q[A.step].k] = text;
    A.step++;
    if (A.step < Q.length) return bot(esc(Q[A.step].q), Q[A.step].chips);
    const built = EF.ai.draftFromAnswers(A.ans, L());
    const live = EF.live ? await EF.live.draftFromAnswers(A.ans, L()) : null;
    A.draft = live ? EF.live.mergeDraft(built, live) : built;
    A.flow = null;
    bot(`Here’s a first draft. I suggested a promo scheme from your audience; you can change anything.`);
    bot(draftCard(A.draft));
  }
  async function route(text) {
    const t = text.toLowerCase();
    if (A.flow === "draft") return answer(text);
    if (/^which sponsors|sponsors? (fit|match)|who (fits|sponsors)/.test(t)) return startMatch();
    if (/^help me write|proposal|draft|deck|slides/.test(t) && !/\?$/.test(t)) return startDraft();
    const live = EF.live ? await EF.live.ask(text, A.msgs, st(), L()) : null;
    if (live) return bot(esc(live).replace(/\n/g, "<br>"), START);
    if (/credit|cost|price|fc\b|pay/.test(t)) return bot(`Sending a request costs ${EF.CREDITS.perApplication} FC. You have ${st().fc} FC. Asking me, checks and replies are free.`, START);
    if (/scheme|promo|code|discount|cap/.test(t)) return bot(`A promo scheme is a discount, a cap and a number of codes, e.g. 50% off capped at 4,000 KHR for 500 codes. In the form, “Suggest a scheme” picks one from your audience.`, START);
    if (/rule|notice|minimum/.test(t)) { const sp = EF.store.sponsorById(st().draft.sponsorId); return bot(sp ? `${esc(sp.name)} needs ${sp.listing.minNoticeDays}+ days’ notice and ${sp.listing.minGuests}+ guests. Each sponsor sets its own rules; you see them on its listing.` : "Each sponsor sets its own rules: notice, guests and what it gives. Open a listing under Find sponsors to see them.", ["Which sponsors fit my event?"]); }
    if (/sponsor|fit|match|who/.test(t)) return startMatch();
    bot("I can find sponsors that fit, or draft a proposal with you.", START);
  }
  function say(text) {
    me(text);
    A.typing = true; paint();
    setTimeout(async () => {
      try {
        if (/^which sponsors/i.test(text) && A.flow !== "draft") startMatch();
        else if (/^help me write/i.test(text) && A.flow !== "draft") startDraft();
        else await route(text);
      } finally { A.typing = false; paint(); }
    }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450);
  }

  function msgsHtml() {
    const last = A.msgs[A.msgs.length - 1];
    return A.msgs.map((m) => m.from === "me" ? `<li class="chat-msg mine"><div class="bubble"><p>${esc(m.text)}</p></div></li>` : `<li class="chat-msg bot"><div class="bubble">${m.html}</div></li>`).join("")
      + (A.typing ? `<li class="chat-msg bot"><div class="bubble typing" aria-label="Typing"><i></i><i></i><i></i></div></li>` : "")
      + (!A.typing && last && last.chips && last.chips.length ? `<li class="as-chips">${last.chips.map((c) => `<button type="button" class="chip" data-act="assistchip" data-t="${esc(c)}">${esc(c)}</button>`).join("")}</li>` : "");
  }
  function html() {
    return `<button type="button" class="assist-fab" id="assistfab" data-act="assist" aria-haspopup="dialog" aria-controls="assist">${icon("sparkles")}<span>Ask RokSponsor</span></button>
    <dialog class="assist" id="assist" aria-labelledby="as-h">
      <div class="as-head"><div class="row-2"><span class="choice-ic sm">${icon("sparkles", "icon-sm")}</span><h2 id="as-h" class="h3">Ask RokSponsor</h2>${aiTag()}</div><button type="button" class="btn btn-icon btn-ghost" data-act="assistclose" aria-label="Close">${icon("x")}</button></div>
      <ol class="chat-log as-log" id="aslog" aria-live="polite"></ol>
      <form class="chat-compose" id="asform" novalidate><label class="sr-only" for="asin">Ask RokSponsor</label><input class="input grow" id="asin" autocomplete="off" placeholder="Ask about sponsors or your proposal…"><button type="submit" class="btn btn-primary">${icon("send", "icon-sm")}<span class="sr-only">Send</span></button></form>
    </dialog>`;
  }
  function paint() {
    const log = document.querySelector("#aslog");
    if (!log) return;
    log.innerHTML = msgsHtml();
    log.scrollTop = log.scrollHeight;
  }
  let opener = null;
  /* Motion: the panel grows out of the button that opened it and shrinks back into the FAB.
     clip-path inset() from the button's rect to the full panel. WAAPI so a close mid-open reverses
     from where it is. Reduced motion: opacity only. */
  let run = null;
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const tok = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const ms = (n) => parseFloat(tok(n)) || 0;
  function clipFrom(dlg, el) {
    const d = dlg.getBoundingClientRect();
    const r = el && el.isConnected && el.getClientRects().length ? el.getBoundingClientRect() : null;
    if (!r || !r.width) return null;
    const top = Math.max(0, r.top - d.top), left = Math.max(0, r.left - d.left);
    const right = Math.max(0, d.right - r.right), bottom = Math.max(0, d.bottom - r.bottom);
    return `inset(${top}px ${right}px ${bottom}px ${left}px round ${r.height / 2}px)`;
  }
  const tint = (dlg, fab) => [fab ? getComputedStyle(fab).backgroundColor : tok("--c-primary-deep"), getComputedStyle(dlg).backgroundColor];
  const parts = (dlg) => dlg.querySelectorAll(".as-head, .as-log, .chat-compose");
  function animateOpen(dlg, from) {
    const fab = document.querySelector("#assistfab");
    if (reduced()) { run = dlg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms("--dur"), easing: "linear" }); return; }
    const start = clipFrom(dlg, from) || clipFrom(dlg, fab);
    if (!start) return;
    const dur = ms("--dur-drawer") || 420, ease = tok("--ease-drawer") || "cubic-bezier(.32,.72,0,1)";
    const [from_, to_] = tint(dlg, fab);
    run = dlg.animate([{ clipPath: start, backgroundColor: from_ }, { offset: 0.6, backgroundColor: to_ }, { clipPath: "inset(0px 0px 0px 0px round 0px)", backgroundColor: to_ }], { duration: dur, easing: ease });
    dlg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur, easing: "linear", pseudoElement: "::backdrop" });
    parts(dlg).forEach((p) => p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur * 0.5, delay: dur * 0.25, easing: "linear", fill: "backwards" }));
    if (fab) fab.setAttribute("data-hidden", "");
  }
  function closeAssist(then) {
    const dlg = document.querySelector("#assist");
    if (!dlg || !dlg.open) { then && then(); return; }
    const fab = document.querySelector("#assistfab");
    const done = () => { run = null; EF.store.set((s) => { s.assist.open = false; }, { quiet: true }); dlg.close(); fab && fab.removeAttribute("data-hidden"); then && then(); };
    if (run && run.playState === "running") { run.reverse(); run.onfinish = done; return; }
    if (reduced()) { run = dlg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms("--dur-fast") || 120, easing: "linear", fill: "forwards" }); run.onfinish = done; return; }
    if (fab) fab.removeAttribute("data-hidden");
    const end = clipFrom(dlg, fab);
    if (!end) return done();
    const dur = ms("--dur-drawer-out") || 280, ease = tok("--ease-out") || "ease-out";
    parts(dlg).forEach((p) => p.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur * 0.4, easing: "linear", fill: "forwards" }));
    dlg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur, easing: "linear", fill: "forwards", pseudoElement: "::backdrop" });
    if (fab) fab.setAttribute("data-hidden", "");
    const [fabBg, surf] = tint(dlg, fab);
    run = dlg.animate([{ clipPath: "inset(0px 0px 0px 0px round 0px)", backgroundColor: surf }, { offset: 0.5, backgroundColor: surf }, { clipPath: end, backgroundColor: fabBg }], { duration: dur, easing: ease, fill: "forwards" });
    run.onfinish = () => { dlg.getAnimations({ subtree: true }).forEach((a) => a.cancel()); done(); };
  }
  function open(flow, animate) {
    const dlg = document.querySelector("#assist");
    if (!dlg) return;
    greet();
    if (flow === "match" && A.flow !== "match") { me("Which sponsors fit my event?"); startMatch(); }
    if (flow === "draft" && A.flow !== "draft") { me("Help me write a proposal"); startDraft(); }
    paint();
    if (!dlg.open) { dlg.showModal(); if (animate) animateOpen(dlg, opener); else document.querySelector("#assistfab")?.setAttribute("data-hidden", ""); }
    document.querySelector("#asin")?.focus({ preventScroll: true });
  }
  function mount(app) {
    const dlg = app.querySelector("#assist");
    if (!dlg) return;
    dlg.addEventListener("close", () => { app.querySelector("#assistfab")?.removeAttribute("data-hidden"); EF.store.set((s) => { s.assist.open = false; }, { quiet: true }); (opener && opener.isConnected ? opener : app.querySelector("#assistfab"))?.focus?.(); });
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); closeAssist(); });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) closeAssist(); });
    app.querySelector("#asform").addEventListener("submit", (e) => { e.preventDefault(); const i = app.querySelector("#asin"); const t = i.value.trim(); if (!t) return i.focus(); i.value = ""; say(t); });
    if (st().assist.open) open();
  }
  Object.assign(EF.ui.actions, {
    assist: (el) => { opener = el; EF.store.set((s) => { s.assist.open = true; }, { quiet: true }); open(el.dataset.flow, true); },
    assistclose: (el) => { const href = el && el.tagName === "A" ? el.getAttribute("href") : null; closeAssist(href ? () => { location.hash = href; } : null); },
    assistchip: (el) => say(el.dataset.t),
    assistapply: () => {
      const d = A.draft; if (!d) return;
      const m = EF.store.mine(); if (m && m.status) EF.store.newDraft();
      EF.store.applyDraft({ ...d, contact: st().org.person, org: st().org.name });
      const sp = EF.store.sponsorById(st().draft.sponsorId);
      if (sp) EF.store.draftFor(sp.id); // keep the asks within this sponsor's listing
      closeAssist(() => {
        if (sp) { location.hash = "#/o/request"; toast(`Draft added to your request to ${esc(sp.name)}. Check each step, then review.`); }
        else { location.hash = "#/o/sponsors"; toast("Draft saved. Pick a sponsor to send it to."); }
      });
    },
  });
  EF.assistant = { html, mount, open };
})();

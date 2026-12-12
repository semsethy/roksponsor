/* js/state.js */
/* Platform state, saved in this browser + the partnership status machine.
   review → negotiating (turn: org | grab, where "grab" means the sponsor) → approving (sponsor-internal) → agreement (sent, awaiting signature)
   → ongoing (chat, deliver, report) → report (submitted) → closed.   Any open stage → declined. */
(function () {
  const listeners = new Set();
  const today = () => EF.DEMO_TODAY;

  function fresh() {
    return {
      me: null,
      sponsor: null,   // a sponsor's own company: { id, name, published }
      sponsors: [],    // an organizer's view: every published sponsor { id, name, listing }
      listing: EF.newListing(""),
      draft: EF.defaultDraft(),
      draftStep: 0,
      signedUp: false,
      org: { name: "", person: "", role: "", email: "" },
      fc: 0,
      ledger: [],
      billing: { plan: "explorer", next: null, renews: EF.score.addDays(today(), 30), invoices: [] }, // a new sponsor starts on the free plan
      requests: [],
      activity: [],
      assist: { open: false, msgs: [], step: null, ans: {} },
      seen: {},
      tipOpen: false,
    };
  }

  let state = fresh();
  const emit = (opts) => listeners.forEach((fn) => fn(opts || {}));
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const now = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const save = () => { if (EF.cloud) EF.cloud.queue(); };

  const store = {
    get: () => state,
    set(fn, opts) { fn(state); save(); if (!(opts && opts.quiet)) emit(opts); },
    on(fn) { listeners.add(fn); },
    request: (id) => state.requests.find((r) => r.id === id),
    mine: () => state.requests.find((r) => r.id === state.draft.id),
    own: () => state.requests.filter((r) => state.me && r.ownerId === state.me.id),
    /* a line in a sponsor's dashboard feed: the sponsor's own, or the one a request is for */
    log(text, sponsorId) {
      const e = { d: today(), t: text };
      const sp = sponsorId || (state.sponsor && state.sponsor.id);
      if (state.sponsor && sp === state.sponsor.id) state.activity.unshift(e);
      if (EF.cloud && sp) EF.cloud.log({ ...e, sponsor: sp });
    },
    /* the listing a request or draft is judged against */
    listingFor(x) {
      if (state.sponsor) return state.listing;
      const sp = state.sponsors.find((p) => p.id === (x && x.sponsorId));
      return sp ? sp.listing : state.listing;
    },
    sponsorById: (id) => state.sponsors.find((p) => p.id === id) || null,
    snapshot: () => clone(state),
    undo(snapshot) { state = snapshot; save(); emit(); },
    now,
    /* the cloud layer: loaded data in, other people's changes in, signed out */
    hydrate({ me, data, sponsor, sponsors, requests, activity }) {
      const s = fresh();
      s.me = me;
      s.requests = requests || [];
      s.activity = activity || [];
      if (me.role === "sponsor" && sponsor) {
        s.sponsor = { id: sponsor.id, name: sponsor.name, published: sponsor.published };
        s.listing = sponsor.listing;
        if (data.billing) s.billing = data.billing;
      }
      if (me.role === "organizer") {
        s.sponsors = sponsors || [];
        Object.assign(s, { org: data.org, fc: data.fc || 0, ledger: data.ledger || [], draft: data.draft || EF.defaultDraft(), draftStep: data.draftStep || 0, signedUp: true });
        if (!Array.isArray(s.draft.tiers) || !s.draft.tiers.length) Object.assign(s.draft, { tiers: [{ id: "t1", name: "Partner" }], tierFor: "t1" });
        if (!s.draft.cur) s.draft.cur = "KHR";
        const sp = s.sponsors.find((x) => x.id === s.draft.sponsorId);
        if (sp) s.listing = sp.listing;
      }
      s.seen = data.seen || {};
      state = s;
    },
    remote(fn) { fn(state); emit({ keepScroll: true, sameRoute: true, remote: true }); },
    clear() { state = fresh(); },
  };
  const R = (s, id) => s.requests.find((x) => x.id === id);
  const hist = (r, t) => r.history.push({ d: today(), t });

  /* ---------- organizer: the draft ---------- */
  store.useDeck = function (deck, file) {
    const D = EF.DECKS[deck];
    store.set((s) => {
      const a = EF.ai.analyzeDeck(deck, s.listing);
      Object.assign(s.draft, a.fill, { proposal: { name: file ? file.name : D.file, size: file ? file.size : 0, deck }, source: "deck", fromDeck: a.pages });
      s.draftStep = 1;
    });
  };
  /* a deck read by the deck reader (live AI or the built-in text reader): fill = form fields, pages = field → page */
  store.useRead = function (res, file) {
    store.set((s) => {
      const fill = res.fill || {};
      Object.assign(s.draft, { tiers: [{ id: "t1", name: "Partner" }], tierFor: "t1" }, fill, {
        proposal: { name: file.name, size: file.size || 0, deck: null, slides: res.slides || [], extras: res.extras || [], flags: res.flags || [], by: res.by || "builtin", path: (EF.uploads && EF.uploads.get(file.name)) || null },
        source: "deck", fromDeck: res.pages || {},
      });
      s.draft.ask = Object.assign(EF.emptyAsk(), fill.ask || {});
      for (const k of ["promo", "subs", "cash"]) s.draft.ask[k] = Object.assign(EF.emptyAsk()[k], (fill.ask || {})[k] || {});
      s.draftStep = 1;
    });
  };
  store.attachOther = function (file) { // a file nothing could read: kept as attached, the form stays manual
    store.set((s) => { s.draft.proposal = { name: file.name, size: file.size, deck: null, path: (EF.uploads && EF.uploads.get(file.name)) || null }; s.draft.source = "manual"; s.draft.fromDeck = {}; s.draftStep = 1; });
  };
  store.manual = function () { store.set((s) => { s.draft.source = s.draft.source || "manual"; s.draftStep = 1; }); };
  store.applyDraft = function (patch) {
    store.set((s) => { Object.assign(s.draft, { tiers: [{ id: "t1", name: "Partner" }], tierFor: "t1" }, patch, { source: "assistant", fromDeck: {} }); s.draftStep = 1; });
  };
  /* the organizer picks which sponsor this draft is for: its listing's terms come with it */
  store.draftFor = function (sponsorId) {
    store.set((s) => {
      const sp = s.sponsors.find((x) => x.id === sponsorId);
      if (!sp) return;
      if (s.draft.status) { // the current draft was already sent: start a new one
        const keep = { org: s.org.name, contact: s.org.person, contactRole: s.org.role };
        s.draft = { ...EF.defaultDraft(), ...keep, id: EF.cloud ? EF.cloud.newId() : "r-" + Math.random().toString(36).slice(2, 12) };
        s.draftStep = 0;
      }
      s.draft.sponsorId = sp.id; s.draft.sponsorName = sp.name;
      s.listing = sp.listing;
      termsFor(s.draft, sp.listing);
    }, { quiet: true });
  };
  /* keep each tier's asks within what this sponsor offers, and copy its in-kind item name and value */
  function termsFor(d, L) {
    const prods = EF.productsOf(L);
    for (const t of [d, ...(d.tiers || [])]) {
      if (!t.ask) continue;
      const a = t.ask;
      a.promo.services = EF.svcIds(a.promo).filter((x) => prods.includes(x));
      if (!a.promo.services.length && prods.length) a.promo.services = [prods[0]];
      a.subs.label = L.asks.subs.label || ""; a.subs.unit = L.asks.subs.unitValue || 10;
    }
  }
  store.termsFor = termsFor;
  store.newDraft = function () {
    store.set((s) => {
      const keep = { org: s.org.name, contact: s.org.person, contactRole: s.org.role, sponsorId: s.draft.sponsorId, sponsorName: s.draft.sponsorName };
      s.draft = { ...EF.defaultDraft(), ...keep, id: EF.cloud ? EF.cloud.newId() : "r-" + Math.random().toString(36).slice(2, 12) };
      s.draftStep = 0;
    });
  };
  /* tiers: the asked tier's asks and benefits live in draft.ask / draft.benefits (EF.tiersOf), so switching swaps them */
  store.askTier = function (id) {
    store.set((s) => {
      const d = s.draft, old = d.tiers.find((t) => t.id === d.tierFor), nw = d.tiers.find((t) => t.id === id);
      if (!nw || nw === old) return;
      if (old) Object.assign(old, { ask: d.ask, benefits: d.benefits });
      d.ask = nw.ask || EF.emptyAsk(); d.benefits = nw.benefits || {};
      delete nw.ask; delete nw.benefits; d.tierFor = id;
    });
  };
  store.sendDraft = function () {
    store.set((s) => {
      const r = clone(s.draft);
      if (s.requests.some((x) => x.id === r.id && x.ownerId !== (s.me && s.me.id))) r.id = EF.cloud.newId();
      r.ownerId = s.me && s.me.id;
      r.org = s.org.name || r.org;
      const sp = s.sponsors.find((x) => x.id === r.sponsorId);
      if (sp) { r.sponsorName = sp.name; termsFor(r, sp.listing); }
      const SN = r.sponsorName || "the sponsor";
      if (r.proposal && !r.proposal.path && EF.uploads) r.proposal.path = EF.uploads.get(r.proposal.name) || null;
      Object.assign(r, { sent: today(), status: "review", isNew: true, aiRead: false, thread: [], chat: [], offer: null, approval: null, agreement: null, report: null,
        history: [{ d: today(), t: r.proposal && (r.proposal.deck || r.proposal.slides) ? `Sent to ${SN} with your deck. RokSponsor put it in ${SN}’s format.` : `Sent to ${SN}. RokSponsor put it in ${SN}’s format.` }] });
      s.requests = s.requests.filter((x) => x.id !== r.id);
      s.requests.unshift(r);
      s.fc = Math.max(0, s.fc - EF.CREDITS.perApplication);
      s.ledger.unshift({ d: today(), t: `Applied to ${SN}: ${r.name || "Untitled event"}`, n: -EF.CREDITS.perApplication, bal: s.fc });
      store.log(`${r.name} arrived from ${r.org}.`, r.sponsorId);
    });
  };
  store.buyPack = function (id) {
    const p = EF.CREDITS.packs.find((x) => x.id === id);
    store.set((s) => {
      s.fc += p.fc;
      s.ledger.unshift({ d: today(), t: `Bought ${p.fc} FC for ${EF.score.money(p.price)}${p.bonus ? ` (includes ${p.bonus} bonus)` : ""}`, n: p.fc, bal: s.fc });
    });
    return p;
  };
  store.schedulePlan = function (id) { store.set((s) => { s.billing.next = id === s.billing.plan ? null : id; }); };

  /* ---------- negotiation ---------- */
  /* the sponsor sends a counter: the ticked items set the structured offer, the paragraph is what the organizer reads */
  store.grabCounter = function (id, text, items, summary) {
    store.set((s) => {
      const r = R(s, id);
      const base = clone(r.offer || EF.ai.recommend(r, s.listing).offer);
      for (const it of items) {
        if (it.key === "cash" || it.key === "cashmid") base.cash = { ...base.cash, on: it.amount > 0, amount: it.amount };
        if (it.key.startsWith("add:")) base.adds = [...new Set([...(base.adds || []), it.key.slice(4)])];
        if (it.key.startsWith("take:")) { r.benefits[it.key.slice(5)] = 1; }
      }
      if (!items.some((i) => i.key === "promo")) base.promo = { ...base.promo, on: false };
      if (!items.some((i) => i.key === "subs")) base.subs = { ...base.subs, on: false };
      r.offer = base;
      r.thread.push({ from: "grab", d: today(), t: now(), text, items: items.map(({ key, kind, label }) => ({ key, kind, label })), summary: summary || null });
      r.status = "negotiating"; r.turn = "org"; r.isNew = false; r.aiRead = true;
      hist(r, `${EF.SN(r)} sent a counter-proposal.`);
      store.log(`You sent a counter-proposal to ${r.org} on ${r.name}.`);
    });
  };
  store.orgCounter = function (id, text, live) {
    store.set((s) => {
      const r = R(s, id);
      const sum = EF.ai.summarizeOrg(text, r, store.listingFor(r));
      if (live && Array.isArray(live.bullets) && live.bullets.length) sum.bullets = live.bullets;
      if (live && live.parsed) sum.parsed = { ...sum.parsed, ...live.parsed };
      r.thread.push({ from: "org", d: today(), t: now(), text, summary: sum.bullets, parsed: sum.parsed });
      r.turn = "grab";
      hist(r, "You replied with a counter-proposal.");
      store.log(`${r.org} replied to your counter on ${r.name}.`, r.sponsorId);
    });
  };
  /* both sides agree: the request goes to the sponsor's internal approval */
  store.orgAccept = function (id) {
    store.set((s) => { const r = R(s, id); r.status = "approving"; r.turn = null; hist(r, `You accepted ${EF.SN(r)}’s offer.`); store.log(`${r.org} accepted your offer on ${r.name}.`, r.sponsorId); });
  };
  store.grabAccept = function (id, how) { // how: "asked" (accept the original ask) | "terms" (accept the organizer's last counter)
    store.set((s) => {
      const r = R(s, id);
      if (how === "asked" || !r.offer) {
        const a = r.ask, rec = EF.ai.recommend(r, s.listing).offer;
        r.offer = { promo: a.promo.on ? (EF.score.schemeComplete(a.promo) ? clone(a.promo) : rec.promo) : { ...rec.promo, on: false }, subs: clone(a.subs), cash: clone(a.cash), adds: [] };
      } else {
        const P = (EF.ai.lastOrg(r) || {}).parsed || {};
        if (P.cash) r.offer.cash = { ...r.offer.cash, on: true, amount: P.cash };
        for (const b of P.offers || []) r.benefits[b] = r.benefits[b] || 1;
      }
      r.status = "approving"; r.turn = null; r.isNew = false; r.aiRead = true;
      hist(r, how === "asked" ? `${EF.SN(r)} accepted the request as asked.` : `${EF.SN(r)} accepted your terms.`);
      store.log(`You accepted ${r.name}. It needs internal approval.`);
    });
  };
  store.decline = function (id, reasons, note) {
    store.set((s) => { const r = R(s, id); r.decline = { reasons, note }; r.status = "declined"; r.isNew = false; hist(r, `${EF.SN(r)} declined the request.`); store.log(`You declined ${r.name}.`); });
  };

  /* ---------- the sponsor's internal approval, then the agreement ---------- */
  store.approve = function (id) {
    store.set((s) => { const r = R(s, id); r.approval = { by: [s.me && s.me.name, s.me && s.me.title].filter(Boolean).join(", ") || `${EF.SN(r)} partnerships team`, d: today() }; store.log(`Approved the final offer for ${r.name}. The agreement is drafted.`); });
  };
  store.sendAgreement = function (id) {
    store.set((s) => { const r = R(s, id); r.agreement = { sentOn: today() }; r.status = "agreement"; hist(r, `${EF.SN(r)} sent the agreement.`); store.log(`Agreement sent to ${r.org}.`); });
  };
  store.sign = function (id, name) {
    store.set((s) => {
      const r = R(s, id);
      Object.assign(r.agreement, { signedBy: name, signedOn: today() });
      r.status = "ongoing";
      r.chat = r.chat || [];
      r.chat.push({ from: "system", d: today(), t: now(), text: `Agreement signed by ${name}. This chat is for updates until the report is approved.` });
      hist(r, "You signed the agreement. The partnership is on.");
      store.log(`${r.org} signed the agreement for ${r.name}.`, r.sponsorId);
    });
  };

  /* ---------- on-going: chat and the report ---------- */
  store.chat = function (id, from, text, file) {
    store.set((s) => { R(s, id).chat.push({ from, d: today(), t: now(), text, file: file || null }); });
  };
  store.reportItem = function (id, key, patch) {
    store.set((s) => { const r = R(s, id); r.report = r.report || { items: {}, attendance: "", note: "" }; r.report.items = r.report.items || {}; r.report.items[key] = { ...(r.report.items[key] || {}), ...patch }; }, { keepScroll: true });
  };
  store.reportField = function (id, k, v) {
    store.set((s) => { const r = R(s, id); r.report = r.report || { items: {}, attendance: "", note: "" }; r.report[k] = v; }, { quiet: true });
  };
  store.submitReport = function (id) {
    store.set((s) => { const r = R(s, id); r.report.submittedOn = today(); r.report.ask = null; r.status = "report"; hist(r, "You submitted the event report."); r.chat.push({ from: "system", d: today(), t: now(), text: `Report submitted for ${EF.SN(r)}’s review.` }); store.log(`${r.org} submitted the report for ${r.name}.`, r.sponsorId); });
  };
  store.approveReport = function (id) {
    store.set((s) => { const r = R(s, id); r.report.approvedOn = today(); r.status = "closed"; hist(r, `${EF.SN(r)} approved the report. Partnership closed.`); r.chat.push({ from: "system", d: today(), t: now(), text: `${EF.SN(r)} approved the report. The partnership is closed.` }); store.log(`Report approved. ${r.name} is closed.`); });
  };
  store.askMore = function (id, text) {
    store.set((s) => { const r = R(s, id); r.report.ask = text; r.report.submittedOn = null; r.status = "ongoing"; r.chat.push({ from: "grab", d: today(), t: now(), text }); hist(r, `${EF.SN(r)} asked for more in the report.`); });
  };

  EF.store = store;
})();

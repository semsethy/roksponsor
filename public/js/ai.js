/* js/ai.js */
/* Built-in AI (no network, no model). Everything here is rules over the request and the listing,
   plus prepared outputs for the two sample decks, so the platform works offline on any laptop.
   live.js upgrades these with a live model when the viewer can use one. */
(function () {
  const money = (n) => "$" + Number(n || 0).toLocaleString("en-US");
  const khr = (n) => Number(n || 0).toLocaleString("en-US") + " KHR";
  const num = (v) => Number(v) || 0;
  const r50 = (n) => Math.max(50, Math.round(n / 50) * 50);
  const r500 = (n) => Math.max(500, Math.round(n / 500) * 500);
  const lc = (t) => String(t || "").replace(/\b(?!Grab|RokSponsor|LED|VIP)([A-Z])(?=[a-z])/g, (c) => c.toLowerCase());
  const dayCount = (r) => (r.dateFrom && r.dateTo ? Math.max(1, EF.score.daysBetween(r.dateFrom, r.dateTo) + 1) : 1);

  const tierAsk = (cash) => { const a = EF.emptyAsk(); Object.assign(a.cash, { on: true, amount: cash, note: "Attire, cultural training and transport" }); return a; };

  /* ---------- sample decks: the in-app viewer, the "original" PDF and the reader's prepared result ---------- */
  EF.DECKS = {
    "youth-voyage": {
      file: "mekong-youth-voyage-2027-proposal.pdf",
      org: "Young Innovators Cambodia",
      slides: [
        { cover: true, t: "Mekong Youth Voyage 2027", l: ["Cambodia contingent · partnership proposal", "14–16 January 2027 · Phnom Penh"] },
        { t: "Who we are", l: ["20 young Cambodians and 1 national leader", "A regional youth exchange across 6 countries", "Cambodia hosts 240 delegates for 3 days"] },
        { t: "The programme", l: ["Pre-departure training, Oct–Dec 2026", "Country programme in Phnom Penh, 14–16 Jan", "Closing ceremony: 300 guests, ministries and partners", "Community projects after the voyage, Mar–Apr"] },
        { t: "Sponsorship tiers", l: ["Diamond $5,000", "Gold $2,500", "Silver $1,500", "Regular $1,000"] },
        { t: "What Gold partners get", l: ["Logo in the profile book (500 copies)", "Logo at the end of our intro video", "Logo on the closing-ceremony backdrop", "3 VIP seats and 2 X-stands at the ceremony", "A booth at the closing ceremony", "Thank-you speech and appreciation post"] },
        { t: "What we ask Grab", l: ["Gold tier: $2,500 for attire, cultural training and transport", "Rides for 240 delegates around Phnom Penh"] },
        { t: "Contact", l: ["Sokha Chan, Programme lead", "Young Innovators Cambodia"] },
      ],
      fill: {
        name: "Mekong Youth Voyage 2027", type: "Youth programme", dateFrom: "2027-01-14", dateTo: "2027-01-16", venue: "Koh Pich, Phnom Penh",
        description: "Twenty young Cambodians represent the country on a regional youth exchange. In January, Phnom Penh hosts 240 delegates from 6 countries for a 3-day programme of school visits, cultural shows and community projects, ending in a closing ceremony for 300 guests, ministries and partners.",
        guests: 300, audience: "Students", age: "18–24",
        benefits: { booklet: 1, videoend: 1, backdrop: 1, vip: 3, xstand: 2, booth: 1, speech: 1, thanks: 1 },
        ask: { promo: { on: true, services: ["ride"], pct: "", cap: "", codes: "", perUser: "" }, subs: { on: false, count: "", purpose: "" }, cash: { on: true, amount: 2500, purpose: "csr", note: "Attire, cultural training and transport" } },
        /* the deck's tier table (p.4), sorted by the reader; Gold is the tier asked of Grab (p.6) */
        tierFor: "gold",
        tiers: [
          { id: "diamond", name: "Diamond", ask: tierAsk(5000), benefits: { booklet: 1, videoend: 1, thanks: 1, promovideo: 1, backdrop: 1, vip: 5, tour: 1, ceremony: 1, xstand: 5, booth: 1, speech: 1, website: 1, merch: 1, giftpack: 1 } },
          { id: "gold", name: "Gold" },
          { id: "silver", name: "Silver", ask: tierAsk(1500), benefits: { booklet: 1, videoend: 1, thanks: 1, promovideo: 1, backdrop: 1, vip: 2, xstand: 1, speech: 1 } },
          { id: "regular", name: "Regular", ask: tierAsk(1000), benefits: { booklet: 1, videoend: 1, thanks: 1, vip: 1 } },
        ],
      },
      pages: { name: 1, dateFrom: 1, venue: 3, description: 2, guests: 3, audience: 2, benefits: 5, ask: 6, type: 2, tiers: 4 },
      extras: [
        { text: "Logo in a 500-copy profile book given to ministries and host families", page: 5 },
        { text: "Community projects after the voyage, Mar–Apr", page: 3 },
      ],
      flags: [],
    },
    "money-lab": {
      file: "youth-money-lab-2027-proposal.pdf",
      org: "Finance Club Phnom Penh",
      slides: [
        { cover: true, t: "Youth Money Lab 2027", l: ["Sponsorship proposal", "27 February 2027 · Innovation Hub, Phnom Penh"] },
        { t: "About the event", l: ["3 workshops and 1 panel on money skills", "150 students expected; 80 came in 2026", "Budgeting, digital payments, avoiding scams"] },
        { t: "What we ask", l: ["GrabFood codes for 150 participants’ lunch", "50% off, capped at 4,000 KHR each"] },
        { t: "What sponsors get", l: ["Logo on the booklet, tickets and certificates", "2 X-stands at the venue", "Logo on the master slide and in the email to delegates", "Announcement and appreciation posts", "Logo on the feedback form and photo recap"] },
        { t: "After the event", l: ["A report with photos of every placement, within 2 weeks"] },
      ],
      extras: [{ text: "A photo report of every placement within 2 weeks", page: 5 }],
      flags: [],
    },
  };
  EF.files = new Map(); // file name → object URL of a file uploaded this session
  EF.blobs = new Map(); // file name → the File itself, to save it again
  EF.deckFor = (name) => Object.keys(EF.DECKS).find((k) => EF.DECKS[k].file === name) || null;

  /* ---------- organizer: read a deck into the form ---------- */
  function analyzeDeck(key, L) {
    const D = EF.DECKS[key];
    const fill = JSON.parse(JSON.stringify(D.fill));
    return { fill, pages: D.pages, gaps: gaps({ ...EF.defaultDraft(), ...fill }, L) };
  }
  /* what's still worth adding: blanks the sponsor looks at, and benefits it rates High that aren't offered */
  function gaps(r, L) {
    const out = [];
    const p = r.ask && r.ask.promo;
    if (p && p.on && !EF.score.schemeComplete(p)) out.push({ id: "scheme", label: "A promo scheme", hint: "AI can suggest one", step: 3 });
    if (!num(r.lastYear)) out.push({ id: "lastYear", label: "Guests last time", hint: "Shows the number is real", step: 2 });
    const high = EF.allBenefits(L).filter((b) => EF.wantOf(b.id, L) === "high" && !(r.benefits || {})[b.id]);
    for (const b of high.slice(0, 2)) out.push({ id: "b-" + b.id, label: b.label, hint: `${L.sponsor || "The sponsor"} rates this highly`, step: 3, benefit: b.id });
    return out;
  }

  /* ---------- a promo scheme from the audience (used by both sides) ---------- */
  const SHARE = { Students: 0.85, "Young professionals": 0.7, Tourists: 0.6, Mixed: 0.5, Families: 0.4 };
  function suggestScheme(r, L) {
    const A = L.asks.promo;
    const days = dayCount(r);
    const perUser = days > 1 ? 2 : 1;
    const share = SHARE[r.audience] ?? 0.5;
    const asked = r.ask && r.ask.promo && r.ask.promo.on ? EF.svcIds(r.ask.promo) : [];
    const services = asked.length ? asked : EF.productsOf(L).slice(0, 1);
    let codes = r50(num(r.guests) * share * perUser);
    const maxCodes = Math.floor((A.maxValue * EF.KHR_PER_USD) / A.cap / 50) * 50;
    codes = Math.min(codes, maxCodes);
    const why = `About ${Math.round(share * 100)}% of ${num(r.guests).toLocaleString()} ${lc(r.audience)} are likely to use it${perUser > 1 ? `, ${perUser} times each over ${days} days` : ""}.`;
    return { on: true, services, pct: A.pct, cap: A.cap, codes, perUser, why };
  }

  /* ---------- sponsor: one standard read of any request ---------- */
  function read(r, L) {
    const p = r.proposal || null;
    const deck = p && p.deck && EF.DECKS[p.deck] ? EF.DECKS[p.deck] : null;
    const extras = deck ? deck.extras.map((x) => ({ ...x, src: "deck" })) : (p && Array.isArray(p.extras) ? p.extras.map((x) => ({ ...x, src: "deck" })) : []);
    const other = String(r.other || "").trim();
    if (other) extras.push({ text: other, src: "other" });
    const live = !deck && p && p.slides ? { file: p.name, slides: p.slides, extras: p.extras || [], flags: p.flags || [] } : null;
    return { source: deck || live ? "deck" : p ? "file" : "form", deck: deck || live, file: p, extras, flags: deck ? deck.flags : (live ? live.flags : []) };
  }

  /* ---------- sponsor: does the event match the sponsor's mission focus? ---------- */
  const FOCUS_KW = {
    youth: /\b(youth|young|students?|universit\w*|delegates)\b/i,
    education: /\b(workshops?|training|learn\w*|literacy|education|skills|schools?)\b/i,
    digital: /\b(digital|tech|online|apps?|coding|code|fintech|cashless|robotics)\b/i,
    safety: /\b(safe|safety|road|helmets?)\b/i,
    women: /\b(women|girls|female)\b/i,
    local: /\b(vendors?|merchants?|local business\w*|street food|stalls?)\b/i,
    health: /\b(health\w*|medical|wellness|fitness|mental)\b/i,
    environment: /\b(environment\w*|climate|green|recycl\w*|clean-?up|sustainab\w*)\b/i,
    culture: /\b(arts?|culture|cultural|music|film|heritage|dance|theatre)\b/i,
    sport: /\b(sports?|marathon|run|tournament|football|league|athlet\w*)\b/i,
  };
  function mission(r, L) {
    const text = `${r.name} ${r.description} ${r.audience}`;
    const hits = [];
    for (const f of L.focus.filter((x) => x.on)) {
      const re = FOCUS_KW[f.id] || new RegExp(`\\b(${f.label.split(/\s+/).filter((w) => w.length > 3).join("|") || "$^"})`, "i");
      const m = text.match(re);
      if (m) hits.push({ id: f.id, label: f.label, word: m[0] });
    }
    const level = hits.length >= 2 ? "high" : hits.length === 1 ? "med" : "low";
    return { level, hits };
  }

  /* ---------- sponsor: is the ask worth it? ---------- */
  function valueCheck(r, L, e) {
    const v = e.value, B = L.budget;
    const rows = [];
    rows.push({ id: "perGuest", label: "Value per guest", val: money(Math.round(e.perGuest * 100) / 100), of: `limit ${money(L.maxPerGuest)}`, ratio: e.perGuest / L.maxPerGuest, ...(() => { const top = Math.max(e.perGuest, L.maxPerGuest) / 0.8; return { fill: e.perGuest / top, mark: L.maxPerGuest / top }; })() });
    const p = r.ask.promo;
    if (p && p.on && EF.score.schemeComplete(p)) rows.push({ id: "codes", label: "Codes per guest", val: (num(p.codes) / Math.max(1, num(r.guests))).toFixed(1), of: `${num(p.codes).toLocaleString()} codes · ${num(r.guests).toLocaleString()} guests`, ratio: num(p.codes) / Math.max(1, num(r.guests)) / 2 });
    const per100 = v.total ? e.pts / (v.total / 100) : 0;
    rows.push({ id: "benefits", label: "Benefits for the money", val: v.total ? per100.toFixed(1) : "No ask yet", of: `weighted points per $100 asked (${e.pts} in all)`, ratio: v.total ? Math.max(0, 1.2 - per100 / 2) : 0, fill: Math.min(1, per100 / 2) });
    const leftK = B.inkind - B.usedInkind, leftC = B.cash - B.usedCash;
    if (v.inkind && leftK > 0) rows.push({ id: "inkind", label: "Share of in-kind left", val: `${Math.round((v.inkind / leftK) * 100)}%`, of: `${money(v.inkind)} of the ${money(leftK)} left`, ratio: (v.inkind / leftK) * 4, fill: v.inkind / leftK });
    if (v.cash && leftC > 0) rows.push({ id: "cash", label: "Share of cash left", val: `${Math.round((v.cash / leftC) * 100)}%`, of: `${money(v.cash)} of the ${money(leftC)} left`, ratio: (v.cash / leftC) * 2, fill: v.cash / leftC });
    return rows.map((x) => ({ ...x, tone: x.ratio > 1 ? "danger" : x.ratio > 0.75 ? "warn" : "ok" }));
  }

  /* ---------- sponsor: how should the sponsor support this event? (whatever the organizer asked for) ---------- */
  function recommend(r, L, e) {
    e = e || EF.score.evaluate(r, L);
    const a = r.ask, A = L.asks;
    const level = e.mission.level;
    const sug = suggestScheme(r, L);
    const offered = (ids) => ids.filter((id) => A.promo.services[id]);
    const askedSvc = a.promo.on ? offered(EF.svcIds(a.promo)) : [];
    const canPromo = !!(A.promo.on && EF.productsOf(L).length);
    const promo = { on: canPromo, services: askedSvc.length ? askedSvc : offered(EF.svcIds(sug)).length ? offered(EF.svcIds(sug)) : EF.productsOf(L).slice(0, 1),
      pct: Math.min(num(a.promo.pct) || A.promo.pct, A.promo.pctMax), cap: Math.min(num(a.promo.cap) || A.promo.cap, A.promo.cap), codes: num(a.promo.codes) || sug.codes, perUser: num(a.promo.perUser) || sug.perUser };
    if (level === "low") promo.codes = r50(promo.codes / 2);
    promo.codes = Math.min(promo.codes, Math.floor((A.promo.maxValue * EF.KHR_PER_USD) / promo.cap / 50) * 50);
    const cashAsk = a.cash.on ? num(a.cash.amount) : 0;
    const cash = cashAsk && A.cash.on ? (level === "high" ? Math.min(cashAsk, A.cash.max, r500(cashAsk * 0.4)) : 0) : 0;
    const subs = a.subs.on && A.subs.on ? Math.min(num(a.subs.count), A.subs.max) : 0;
    const offer = { promo, subs: { on: !!subs, count: subs, purpose: a.subs.purpose || "", label: A.subs.label || a.subs.label || "", unit: A.subs.unitValue || a.subs.unit || 10 }, cash: { on: !!cash, amount: cash, purpose: a.cash.purpose || "csr" }, adds: [] };
    if (r.recEdit) { // the sponsor edited the suggested package on the review screen
      Object.assign(promo, r.recEdit.promo);
      offer.cash = { ...offer.cash, on: num(r.recEdit.cash) > 0, amount: num(r.recEdit.cash) };
      offer.subs = { ...offer.subs, on: num(r.recEdit.subs) > 0, count: num(r.recEdit.subs) };
    }
    const cashOut = offer.cash.amount, subsOut = offer.subs.count;
    const pv = promo.on ? EF.score.promoValue(promo) : { usd: 0 };
    const days = dayCount(r);
    const svc = EF.svcLabel(promo);
    const reasons = e.mission.hits.map((h) => lc(h.label)).slice(0, 2).join(" and ");
    const parts = [];
    if (promo.on) parts.push(`in-kind ${money(pv.usd)}: ${svc} ${promo.pct}% off, capped at ${khr(promo.cap)}, for ${promo.codes.toLocaleString()} codes`);
    if (subsOut) parts.push(`${subsOut} ${EF.itemLabel(offer)}`);
    if (cashOut) parts.push(`${money(cashOut)} cash for CSR visibility${cashAsk > cashOut ? ` (of ${money(cashAsk)} asked)` : ""}`);
    const lead = `With ${num(r.guests).toLocaleString()} ${lc(r.audience)}, ${days > 1 ? `a ${days}-day` : "a one-day"} ${lc(r.type)} and a ${EF.WEIGHT_LABEL[level].toLowerCase()} match${reasons ? ` to ${reasons}` : " to your focus areas"}`;
    const sentence = parts.length ? `${lead}, you can consider ${join(parts)}${!cashOut && cashAsk ? `, instead of the ${money(cashAsk)} cash asked` : ""}.` : `${lead}, nothing they ask for matches what your listing offers. Consider declining, or counter with what you do offer.`;
    const asks = EF.allBenefits(L).filter((b) => EF.wantOf(b.id, L) === "high" && !(r.benefits || {})[b.id]).slice(0, 2);
    return { offer, inkind: pv.usd + subsOut * EF.itemUnit(offer), cash: cashOut, cashAsk, sentence, why: sug.why, asks, kind: cashOut ? "In-kind + cash" : "In-kind", edited: !!r.recEdit };
  }

  /* ---------- negotiation: the sponsor's counter ---------- */
  const schemeText = (p) => `${num(p.codes).toLocaleString()} ${EF.svcLabel(p)} codes, ${p.pct}% off, capped at ${khr(p.cap)}${num(p.perUser) > 1 ? `, up to ${p.perUser} per person` : ""}`;
  /* the checkboxes the sponsor ticks: what to offer and what to ask for, against the latest position */
  function counterItems(r, L) {
    const rec = recommend(r, L);
    const last = lastOrg(r);
    const items = [];
    const o = r.offer || rec.offer;
    const a = r.ask;
    if (!r.offer) {
      if (rec.offer.promo.on) items.push({ key: "promo", kind: "offer", label: `Offer ${schemeText(rec.offer.promo)}`, on: true });
      if (a.cash.on) items.push({ key: "cash", kind: "offer", label: rec.cash ? `Offer ${money(rec.cash)} cash instead of ${money(a.cash.amount)}` : `No cash: in-kind instead of ${money(a.cash.amount)}`, on: true, amount: rec.cash });
      if (rec.offer.subs.on) items.push({ key: "subs", kind: "offer", label: `Offer ${rec.offer.subs.count} ${EF.itemLabel(rec.offer)}`, on: true });
      rec.asks.forEach((b) => items.push({ key: "add:" + b.id, kind: "ask", label: `Ask for: ${art(lc(b.label))}`, on: true }));
    } else if (last && last.parsed) {
      const P = last.parsed;
      if (P.cash) { items.push({ key: "cash", kind: "offer", label: `Accept ${money(P.cash)} cash`, on: P.cash <= L.asks.cash.max, amount: P.cash }); items.push({ key: "cashmid", kind: "offer", label: `Meet halfway at ${money(r500((P.cash + num(o.cash.amount)) / 2))} cash`, on: false, amount: r500((P.cash + num(o.cash.amount)) / 2) }); }
      for (const id of P.offers) items.push({ key: "take:" + id, kind: "ask", label: `Accept their offer: ${lc(EF.benefitText(id, 1, L))}`, on: true });
      if (o.promo && o.promo.on) items.push({ key: "promo", kind: "offer", label: `Keep ${schemeText(o.promo)}`, on: true });
    } else if (o.promo && o.promo.on) {
      items.push({ key: "promo", kind: "offer", label: `Keep ${schemeText(o.promo)}`, on: true });
    }
    if (!items.some((i) => i.kind === "offer") && o.subs && o.subs.on) items.push({ key: "subs", kind: "offer", label: `Keep ${o.subs.count} ${EF.itemLabel(o)}`, on: true });
    if (!items.some((i) => i.kind === "offer") && o.cash && o.cash.on) items.push({ key: "cash", kind: "offer", label: `Keep ${money(o.cash.amount)} cash`, on: true, amount: num(o.cash.amount) });
    return items;
  }
  function lastOrg(r) { return [...(r.thread || [])].reverse().find((m) => m.from === "org"); }
  /* the formal-ish paragraph from the ticked items */
  function draftCounter(r, picked, L) {
    const first = r.contact ? r.contact.split(" ")[0] : "there";
    const offers = picked.filter((i) => i.kind === "offer").map((i) => i.label.replace(/^Offer /, "").replace(/^Keep /, "").replace(/^Accept /, "").replace(/^Meet halfway at /, ""));
    const asks = picked.filter((i) => i.kind === "ask").map((i) => i.label.replace(/^Ask for: /, "").replace(/^Accept their offer: /, ""));
    const round = (r.thread || []).length;
    const open = round ? `Dear ${first},\n\nThank you for your reply on ${r.name}.` : `Dear ${first},\n\nThank you for sending the ${r.name} proposal. We would be glad to support it.`;
    const mid = offers.length ? ` After reviewing it against our current priorities and budget, we would like to offer ${join(offers)}.` : "";
    const ask = asks.length ? ` In return, we would ask for ${join(asks)}.` : "";
    const close = round ? " If this works for you, we will prepare the agreement." : " We believe this gives your guests practical support and keeps the partnership within this quarter’s budget. Please let us know if this works for you, or reply with any changes.";
    return `${open}${mid}${ask}${close}\n\nKind regards,\n${(L && L.sponsor) || "The"} partnerships team`;
  }
  const join = (xs) => (xs.length <= 1 ? xs.join("") : xs.length === 2 ? `${xs[0]} and ${xs[1]}` : xs.slice(0, -1).join("; ") + "; and " + xs[xs.length - 1]);
  const art = (t) => (/^(a|an|the|\d)\b/i.test(t) ? t : (/^[aeiou]/i.test(t) ? "an " : "a ") + t);

  /* "What the sponsor wants" for the organizer: short bullets from the ticked items */
  function summarizeGrab(msg) {
    if (msg.summary && msg.summary.length) return msg.summary;
    if (msg.items && msg.items.length) return msg.items.map((i) => i.kind === "offer" ? i.label.replace(/^Offer /, "Offers ").replace(/^Keep /, "Keeps ").replace(/^Accept /, "Accepts ").replace(/^Meet halfway at /, "Meets halfway at ").replace(/^No cash: /, "No cash; ") : i.label.replace(/^Ask for: /, "Wants ").replace(/^Accept their offer: /, "Accepts your offer of ")).slice(0, 4);
    return keywordBullets(msg.text, "The sponsor");
  }

  /* ---------- negotiation: the organizer's reply ---------- */
  function draftReply(r, L) {
    const o = r.offer || {};
    const cashAsk = r.ask.cash.on ? num(r.ask.cash.amount) : 0;
    const asked = (r.thread[r.thread.length - 1] || {}).items || [];
    const adds = asked.filter((i) => i.key.startsWith("add:")).map((i) => art(lc(EF.benefitText(i.key.slice(4), 1, L))));
    const parts = [`Dear ${EF.SN(r)} team,\n\nThank you for the offer.`];
    if (o.promo && o.promo.on) parts.push(` The ${EF.svcLabel(o.promo)} codes are a great fit for our guests.`);
    if (adds.length) parts.push(` We are happy to add ${join(adds)}.`);
    if (cashAsk && num(o.cash && o.cash.amount) < cashAsk) {
      const want = r500((cashAsk + num(o.cash.amount)) / 2 + 250);
      parts.push(` Could you consider $${want.toLocaleString()} in cash? Some of our costs are fixed, and in return we would add your logo on our event T-shirts.`);
    }
    parts.push(`\n\nBest regards,\n${r.contact}, ${r.org}`);
    return parts.join("");
  }
  /* read a free-text reply into bullets and the changes it asks for */
  const BEN_KW = { merch: /\b(t-?shirts?|merch\w*|tumblers?|notebooks?)\b/i, pickup: /\b(pick-?up|drop-?off)\b/i, announce: /\b(announce\w*|post)\b/i, booth: /\bbooth\b/i, speak: /\b(speak\w*|talk|keynote)\b/i, backdrop: /\bbackdrop\b/i, vip: /\bvip\b/i };
  function parseOrg(text, r) {
    const t = String(text || "");
    const cash = (t.match(/\$\s?([\d,]{3,})/) || [])[1];
    const offers = [];
    for (const [id, re] of Object.entries(BEN_KW)) if (re.test(t) && !(r.benefits || {})[id] && !((r.offer || {}).adds || []).includes(id) && id !== "announce") offers.push(id);
    const accepts = /\b(happy|agree|accept|great fit|works for us|fine)\b/i.test(t);
    return { cash: cash ? Number(cash.replace(/,/g, "")) : 0, offers, accepts };
  }
  function summarizeOrg(text, r, L) {
    const P = parseOrg(text, r);
    const out = [];
    const o = r.offer || {};
    if (P.accepts && o.promo && o.promo.on) out.push(`Accepts the ${EF.svcLabel(o.promo)} codes`);
    const asked = ((r.thread.filter((m) => m.from === "grab").pop() || {}).items || []).filter((i) => i.key.startsWith("add:"));
    if (P.accepts && asked.length) out.push(`Agrees to ${join(asked.map((i) => art(lc(EF.benefitText(i.key.slice(4), 1, L)))))}`);
    if (P.cash) out.push(`Asks for ${money(P.cash)} cash instead of ${money(o.cash ? o.cash.amount : 0)}`);
    P.offers.forEach((id) => out.push(`Offers ${lc(EF.benefitText(id, 1, L))} in return`));
    return { bullets: out.length ? out : keywordBullets(text, r.org), parsed: P };
  }
  function keywordBullets(text, who) {
    const s = String(text || "").replace(/\s+/g, " ").split(/(?<=[.?!])\s+/).filter((x) => x.length > 20 && !/^(dear|kind regards|best regards|thank you)/i.test(x));
    return s.slice(0, 3).map((x) => x.length > 90 ? x.slice(0, 88) + "…" : x).concat(s.length ? [] : [`${who} replied; open the message to read it`]);
  }

  /* ---------- assistant: match sponsors, draft a request from four answers ---------- */
  function matchSponsors(d, sponsors) {
    return (sponsors || []).map((sp) => {
      const L = sp.listing;
      const has = d.name || d.description;
      const e = has ? mission({ name: d.name, description: d.description, audience: d.audience }, L) : { level: "med", hits: [] };
      const typeOk = !d.type || (L.eventTypes || {})[d.type] === true;
      const guestsOk = !num(d.guests) || num(d.guests) >= L.minGuests;
      const gives = [L.asks.promo.on && EF.productsOf(L).length ? `${EF.productsOf(L).slice(0, 3).join(", ")} codes` : "", L.asks.subs.on && L.asks.subs.label ? L.asks.subs.label : "", L.asks.cash.on ? `cash up to ${money(L.asks.cash.max)}` : ""].filter(Boolean);
      const focus = (L.focus || []).filter((f) => f.on).slice(0, 3).map((f) => lc(f.label));
      const fit = !typeOk || !guestsOk ? "Check the rules" : e.level === "high" ? "Good fit" : e.level === "med" ? "Possible fit" : "Weak fit";
      return { id: sp.id, name: sp.name, open: true, fit, rank: (typeOk && guestsOk ? 10 : 0) + { high: 3, med: 2, low: 1 }[e.level], why: `${gives.join(", ") || "Support on request"}.${focus.length ? ` Focus: ${focus.join(", ")}.` : ""}` };
    }).sort((x, y) => y.rank - x.rank);
  }
  function draftFromAnswers(ans, L) {
    const n = (s) => Number((String(s).match(/[\d,]{2,}/) || ["0"])[0].replace(/,/g, "")) || 0;
    const name = String(ans.event || "").replace(/^(a|an|the)\s+/i, "").replace(/\s+at\s+.*$/i, "").replace(/^\w/, (c) => c.toUpperCase()).trim() || "Untitled event";
    const venue = (String(ans.event || "").match(/\bat\s+(.+)$/i) || [])[1] || "";
    const when = parseDate(ans.when);
    const guests = n(String(ans.when || "").replace(/\d{1,2}\s+[A-Za-z]{3}[a-z]*\s+\d{4}/, ""));
    const audience = /student|universit/i.test(ans.when + ans.event) ? "Students" : /professional|founder/i.test(ans.when + ans.event) ? "Young professionals" : "Mixed";
    const need = lc(ans.need);
    const a = EF.emptyAsk();
    const prods = EF.productsOf(L);
    let svcs = prods.filter((p) => need.includes(lc(p)) || need.includes(String(p).toLowerCase()));
    if (!svcs.length && prods.length && /code|voucher|discount|promo|ride|food|transport|meal/.test(need)) svcs = prods.slice(0, 1);
    if (svcs.length && L.asks.promo.on) Object.assign(a.promo, { on: true, services: svcs });
    if (/prize|award/.test(need)) Object.assign(a.subs, { on: true, count: 5, purpose: "Prizes for the winners" });
    if (/cash|venue|money/.test(need)) Object.assign(a.cash, { on: true, amount: 1000, purpose: "brand", note: "Venue and stage" });
    const benefits = {};
    const give = lc(ans.give);
    for (const b of EF.allBenefits(L)) if (give.includes(lc(b.label).replace(/^logo on the /, "")) || (b.id === "backdrop" && /logo|backdrop/.test(give)) || (b.id === "announce" && /social|post/.test(give)) || (b.id === "booth" && /booth/.test(give)) || (b.id === "speak" && /speak|talk/.test(give))) benefits[b.id] = 1;
    const d = { name, venue: venue.replace(/^\w/, (c) => c.toUpperCase()), dateFrom: when, dateTo: when, guests, audience, benefits, ask: a, type: /forum|summit|conference/i.test(name) ? "Conference" : /workshop|camp/i.test(name) ? "Workshop" : /fair|club/i.test(name) ? "University event" : "Community event" };
    d.description = `${name} brings together about ${guests.toLocaleString()} ${lc(audience)}${venue ? ` at ${venue}` : ""}${when ? ` on ${EF.ui.date(when)}` : ""}. We are looking for a partner to ${/ride|transport|get there/.test(need) ? "help guests get there and home safely" : "support the day"}.`;
    if (a.promo.on) Object.assign(a.promo, suggestScheme({ ...d, ask: a }, L));
    return d;
  }
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  function parseDate(s) {
    const m = String(s || "").match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/);
    if (!m || !MONTHS[lc(m[2]).toLowerCase()]) return "";
    return `${m[3]}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
  }

  /* ---------- package tiers: one line per tier, and three tiers built around the one asked of the sponsor ---------- */
  function tierLine(t) {
    const v = EF.tierValue(t.ask), parts = [];
    if (v.cash) parts.push(`${money(v.cash)} cash`);
    if (t.ask.promo.on) parts.push(v.codes ? `${EF.svcLabel(t.ask.promo)} codes up to ${money(v.codes)}` : `${EF.svcLabel(t.ask.promo)} codes`);
    if (v.subs) parts.push(`${v.subs} ${EF.itemLabel(t.ask)}`);
    const n = Object.keys(t.benefits || {}).length;
    return `${t.name}: ${parts.join(" + ") || "no ask yet"} · ${n} benefit${n === 1 ? "" : "s"}`;
  }
  const BIG = ["booth", "display", "speak", "panel", "tour", "pickup", "led", "promovideo", "ceremony", "prize"]; // what a lighter tier drops first
  function suggestTiers(r, L) {
    const main = EF.mainTier(r), ben = main.benefits || {};
    const scale = (a, f) => {
      const x = JSON.parse(JSON.stringify(a));
      if (x.cash.on && num(x.cash.amount)) x.cash.amount = Math.max(100, Math.round((num(x.cash.amount) * f) / 100) * 100);
      if (x.promo.on && num(x.promo.codes)) x.promo.codes = Math.max(50, Math.round((num(x.promo.codes) * f) / 50) * 50);
      if (x.subs.on && num(x.subs.count)) x.subs.count = Math.max(1, Math.round(num(x.subs.count) * f));
      return x;
    };
    const adds = EF.allBenefits(L).filter((b) => !ben[b.id] && EF.wantOf(b.id, L) !== "low")
      .sort((a, b) => EF.WEIGHT[EF.wantOf(b.id, L)] - EF.WEIGHT[EF.wantOf(a.id, L)]).slice(0, 3);
    const up = {};
    for (const [id, q] of Object.entries(ben)) up[id] = EF.benefit(id, L)?.qty ? num(q) + (id === "vip" ? 2 : 1) : 1;
    for (const b of adds) up[b.id] = b.qty ? 2 : 1;
    const down = {};
    for (const [id, q] of Object.entries(ben)) if (!BIG.includes(id)) down[id] = EF.benefit(id, L)?.qty ? Math.max(1, num(q) - 1) : 1;
    const generic = /^(partner|tier ?\d*|package ?\d*|new tier)$/i.test(String(main.name).trim());
    const name = generic ? "Gold" : main.name;
    const id = () => "t" + Math.random().toString(36).slice(2, 8);
    return {
      mainName: name,
      tiers: [
        { id: id(), name: generic ? "Diamond" : `${name} Plus`, ask: scale(main.ask, 2), benefits: up },
        { id: main.id, name },
        { id: id(), name: generic ? "Silver" : `${name} Lite`, ask: scale(main.ask, 0.5), benefits: down },
      ],
      why: `Built around ${name}: a higher tier at about twice the ask${adds.length ? ` with ${adds.length} more benefit${adds.length > 1 ? "s" : ""} the sponsor rates highly` : ""}, and a lighter one at about half, without the booth, stage or video slots.`,
    };
  }

  /* ---------- the proposal as slides: the organizer's own deck, or one generated from the form ---------- */
  function proposalDeck(r, L) {
    const D = r.proposal && r.proposal.deck && EF.DECKS[r.proposal.deck];
    if (D) return { title: r.name, org: r.org, file: D.file, slides: D.slides, original: true };
    if (r.proposal && Array.isArray(r.proposal.slides) && r.proposal.slides.length) return { title: r.name, org: r.org, file: r.proposal.name, slides: r.proposal.slides, original: true };
    const when = r.dateFrom ? `${EF.ui.dateRange(r.dateFrom, r.dateTo)} · ${r.venue || ""}` : r.venue || "";
    const sentences = String(r.description || "").split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 4);
    const ben = Object.entries(r.benefits || {}).map(([id, q]) => EF.benefitText(id, q, L));
    if (String(r.other || "").trim()) ben.push(r.other.trim());
    const a = r.ask, asks = [];
    if (a.promo.on) asks.push(EF.score.schemeComplete(a.promo) ? `${schemeText(a.promo)}` : `${EF.svcLabel(a.promo)} promo codes for our guests`);
    if (a.subs.on) asks.push(`${num(a.subs.count)} ${EF.itemLabel(a)}${a.subs.purpose ? `: ${lc(a.subs.purpose)}` : ""}`);
    if (a.cash.on) asks.push(`${money(a.cash.amount)} cash${a.cash.note ? ` for ${lc(a.cash.note)}` : ""}`);
    const slides = [
      { cover: true, t: r.name || "Untitled event", l: [`Partnership proposal for ${EF.SN(r)}`, when] },
      { t: "About the event", l: sentences.length ? sentences : ["Description to come"] },
      { t: "Who comes", l: [`${num(r.guests).toLocaleString()} ${lc(r.audience)} expected, mostly ${r.age}`, num(r.lastYear) ? `${num(r.lastYear).toLocaleString()} came last time` : "First edition", r.type] },
      { t: EF.tiersOf(r).length > 1 ? `What ${EF.SN(r)} gets: ${EF.mainTier(r).name}` : `What ${EF.SN(r)} gets`, l: ben.length ? ben.slice(0, 8) : ["To be agreed"] },
      { t: "What we ask", l: asks.length ? asks : ["To be agreed"] },
      ...(EF.tiersOf(r).length > 1 ? [{ t: "Sponsorship tiers", l: EF.tiersOf(r).map((t) => `${tierLine(t)}${t.main ? " (what we ask for)" : ""}`) }] : []),
      { t: "Contact", l: [`${r.contact}${r.contactRole ? `, ${r.contactRole}` : ""}`, r.org] },
    ];
    const file = `${String(r.name || "proposal").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-proposal.pdf`;
    return { title: r.name, org: r.org, file, slides, original: false };
  }

  EF.ai = { proposalDeck, analyzeDeck, gaps, suggestScheme, read, mission, valueCheck, recommend, counterItems, draftCounter, summarizeGrab, draftReply, summarizeOrg, parseOrg, lastOrg, matchSponsors, draftFromAnswers, parseDate, schemeText, suggestTiers, tierLine, join, art, lc };
})();

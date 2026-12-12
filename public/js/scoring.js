/* js/scoring.js */
/* Screening. Sponsor side only: organizers never see a score.
   evaluate(request, listing) → { score, parts, flags, result, value, mission, read } for the sponsor's inbox and review.
     Fit score out of 100 = audience 30 + value 30 + benefits 25 + mission 15, minus 5 per soft flag.
     Extras (stars) never change the score.
   precheck(request, listing) → missing details + the listing's hard rules, as ticks and crosses, no number.
   Every threshold comes from the listing (data.js). */
(function () {
  const DAY = 86400000;
  const daysBetween = (a, b) => Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / DAY);
  const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const money = (n) => "$" + Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: n % 1 ? 2 : 0 });
  const khr = (n) => Number(n || 0).toLocaleString("en-US") + " KHR";
  const num = (v) => Number(v) || 0;

  /* ---------- money of an ask or an offer ---------- */
  const SUB_VALUE = 10; // USD per subscription prize, placeholder
  const schemeComplete = (p) => p && p.on && num(p.pct) > 0 && num(p.cap) > 0 && num(p.codes) > 0;
  function promoValue(p) {
    if (!schemeComplete(p)) return { khr: 0, usd: 0, people: 0 };
    const k = num(p.codes) * num(p.cap);
    return { khr: k, usd: Math.round(k / EF.KHR_PER_USD), people: Math.floor(num(p.codes) / Math.max(1, num(p.perUser) || 1)) };
  }
  function askValue(a) {
    const promo = a.promo && a.promo.on ? promoValue(a.promo).usd : 0;
    const subs = a.subs && a.subs.on ? num(a.subs.count) * EF.itemUnit(a) : 0;
    const cash = a.cash && a.cash.on ? num(a.cash.amount) : 0;
    return { promo, subs, cash, inkind: promo + subs, total: promo + subs + cash };
  }
  const anyAsk = (a) => !!(a && ((a.promo && a.promo.on) || (a.subs && a.subs.on) || (a.cash && a.cash.on)));

  /* ---------- organizer side: what's blank, and which hard rules break ---------- */
  const NEED = [
    ["name", "Event name", 1], ["dateFrom", "Event dates", 1], ["venue", "Venue", 1], ["description", "Event description", 1],
    ["contact", "Contact name", 1], ["guests", "Expected guests", 2],
  ];
  const blank = (v) => v === "" || v == null || (typeof v === "number" && !(v > 0));
  function rules(r, L, today = EF.DEMO_TODAY) {
    const A = L.asks, a = r.ask || {};
    const days = r.dateFrom ? daysBetween(today, r.dateFrom) : null;
    const guests = num(r.guests);
    const out = [
      { id: "notice", step: 1, label: `${L.minNoticeDays}+ days’ notice`, ok: days == null ? null : days >= L.minNoticeDays, now: days == null ? "" : `${days} days away` },
      { id: "type", step: 1, label: "An event type they sponsor", ok: r.type ? L.eventTypes[r.type] === true : null, now: r.type || "" },
      { id: "guests", step: 2, label: `${L.minGuests}+ guests`, ok: guests ? guests >= L.minGuests : null, now: guests ? `${guests.toLocaleString()} expected` : "" },
    ];
    if (a.promo && a.promo.on) {
      const ids = EF.svcIds(a.promo);
      out.push({ id: "service", step: 3, label: ids.length ? `${EF.svcLabel(a.promo)} codes are on offer` : "Pick a product for the codes", ok: ids.length ? ids.every((id) => A.promo.services[id]) : false, now: ids.length ? EF.svcLabel(a.promo) : "" });
      const v = promoValue(a.promo);
      if (v.usd) out.push({ id: "promomax", step: 3, label: `Promo codes up to ${money(A.promo.maxValue)}`, ok: v.usd <= A.promo.maxValue, now: money(v.usd) });
    }
    if (a.subs && a.subs.on) out.push({ id: "subs", step: 3, label: A.subs.on ? `Up to ${A.subs.max} ${A.subs.label || "in-kind items"}` : "In-kind items are on offer", ok: A.subs.on && num(a.subs.count) <= A.subs.max, now: `${num(a.subs.count)} asked` });
    if (a.cash && a.cash.on) out.push({ id: "cash", step: 3, label: A.cash.on ? `Cash up to ${money(A.cash.max)}` : "Cash is on offer", ok: A.cash.on && num(a.cash.amount) <= A.cash.max, now: money(a.cash.amount) });
    return out;
  }
  function precheck(r, L, today) {
    const missing = NEED.filter(([k]) => blank(r[k])).map(([key, label, step]) => ({ key, label, step }));
    if (!anyAsk(r.ask)) missing.push({ key: "ask", label: "What you ask the sponsor for", step: 3 });
    const rs = rules(r, L, today);
    const broken = rs.filter((x) => x.ok === false);
    return { missing, rules: rs, broken, todo: missing.length + broken.length, canSend: !missing.length && !broken.length };
  }

  /* ---------- sponsor side: the fit score ---------- */
  const FLAG_COST = 5;
  const AUD_FIT = { Students: 1, "Young professionals": 0.9, Tourists: 0.8, Mixed: 0.6, Families: 0.5 };
  function benefitPoints(r, L) {
    return Object.keys(r.benefits || {}).reduce((s, id) => s + EF.WEIGHT[EF.wantOf(id, L)], 0);
  }
  function evaluate(r, L, today = EF.DEMO_TODAY) {
    const rd = EF.ai.read(r, L);
    const v = askValue(r.ask || {});
    const guests = num(r.guests);
    const perGuest = guests ? v.total / guests : 0;
    const daysAway = r.dateFrom ? daysBetween(today, r.dateFrom) : null;
    const mission = r.aiMission || EF.ai.mission(r, L);
    const flags = [];
    for (const x of rules(r, L, today)) if (x.ok === false) flags.push({ id: x.id, kind: "dealbreaker", crit: x.id === "notice" || x.id === "type" ? "event" : x.id === "guests" ? "audience" : "ask", title: x.label.replace(/^(\d)/, "Needs $1"), body: x.now });
    const p = r.ask && r.ask.promo;
    if (p && p.on && !schemeComplete(p)) flags.push({ id: "noscheme", kind: "fix", crit: "ask", title: "No promo scheme yet", body: "Asks for codes without a discount, cap or number." });
    if (p && p.on && num(p.pct) > L.asks.promo.pctMax) flags.push({ id: "pct", kind: "fix", crit: "ask", title: `Discount above ${L.asks.promo.pctMax}%`, body: `${num(p.pct)}% asked` });
    if (p && p.on && num(p.cap) > L.asks.promo.capMax) flags.push({ id: "cap", kind: "fix", crit: "ask", title: `Cap above ${khr(L.asks.promo.capMax)}`, body: khr(p.cap) });
    if (guests && perGuest > L.maxPerGuest) flags.push({ id: "pervalue", kind: "fix", crit: "ask", title: "High value per guest", body: `${money(perGuest)} per guest; your limit is ${money(L.maxPerGuest)}` });
    rd.flags.forEach((it, i) => flags.push({ id: "deck-" + i, kind: "fix", crit: it.crit || "event", title: it.text, body: it.why || "", page: it.page, src: "deck" }));
    if (!num(r.lastYear)) flags.push({ id: "evidence", kind: "tip", crit: "audience", title: "No past attendance", body: "Guest numbers are an estimate." });

    const size = 20 * Math.min(1, guests / 500);
    const fit = 10 * (AUD_FIT[r.audience] ?? 0.6);
    const val = perGuest <= L.maxPerGuest ? 30 : 30 * Math.max(0, 1 - (perGuest - L.maxPerGuest) / L.maxPerGuest);
    const pts = benefitPoints(r, L);
    const need = Math.min(24, 6 + v.total / 200);
    const ben = 25 * Math.min(1, pts / need);
    const mis = { high: 15, med: 9, low: 3 }[mission.level] ?? 9;
    const soft = flags.filter((f) => f.kind === "fix" && f.id !== "pervalue").length;
    const penalty = FLAG_COST * soft;
    const score = Math.max(0, Math.round(size + fit + val + ben + mis) - penalty);
    const parts = [
      { id: "audience", label: "Audience", got: Math.round(size + fit), max: 30, note: `${guests.toLocaleString()} ${String(r.audience || "guests").toLowerCase()}` },
      { id: "value", label: "Value per guest", got: Math.round(val), max: 30, note: `${money(perGuest)} per guest · limit ${money(L.maxPerGuest)}` },
      { id: "benefits", label: "Benefits", got: Math.round(ben), max: 25, note: `${pts} weighted points for a ${money(v.total)} ask` },
      { id: "mission", label: "Mission match", got: mis, max: 15, note: EF.WEIGHT_LABEL[mission.level] },
    ];
    const dealbreakers = flags.filter((f) => f.kind === "dealbreaker");
    const fixes = flags.filter((f) => f.kind === "fix");
    const result = dealbreakers.length ? "notfit" : score >= 70 && !fixes.length ? "ready" : score >= 40 ? "changes" : "notfit";
    return { score, parts, flags, result, value: v, perGuest, daysAway, mission, read: rd, penalty, pts };
  }

  const RESULT = {
    ready: { label: "Strong fit", cls: "ready", icon: "circle-check" },
    changes: { label: "Worth a counter", cls: "warn", icon: "triangle-alert" },
    notfit: { label: "Breaks a rule", cls: "danger", icon: "circle-x" },
  };

  EF.score = { evaluate, precheck, rules, promoValue, askValue, schemeComplete, anyAsk, RESULT, money, khr, daysBetween, addDays, FLAG_COST, SUB_VALUE };
})();

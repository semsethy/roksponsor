/* js/tiers.js */
/* Package tiers, compared side by side like a deck's tier table: tiers across, what the sponsor gives
   (cash, codes, in-kind items) then what it gets (benefits) down. The tier asked for is marked (askLabel).
   Used by the organizer's form, Review and send, and the sponsor's review. Money in KHR or USD (cur). */
(function () {
  const { esc, icon, money, khr } = EF.ui;
  const n = (v) => Number(v) || 0;
  const fmt = (usd, cur) => (cur === "USD" ? money(usd) : khr(Math.round(usd * EF.KHR_PER_USD)));

  /* askLabel names the tier asked for, from the reader's side: "Your ask" for the organizer, "Asked for" for the sponsor */
  function table(r, L, cur, askLabel = "Your ask") {
    const ts = EF.tiersOf(r);
    const cell = (inner, main, sr) => `<td class="${main ? "is-main" : ""}">${inner}${sr ? `<span class="sr-only">${sr}</span>` : ""}</td>`;
    const none = (main) => cell(`<span class="tt-none" aria-hidden="true">–</span>`, main, "No");
    const head = ts.map((t) => {
      const v = EF.tierValue(t.ask);
      return `<th scope="col" class="${t.main ? "is-main" : ""}"><span class="tt-name">${esc(t.name || "Untitled tier")}</span>
        <span class="tt-total num">${v.total ? fmt(v.total, cur) : "No ask yet"}</span>${t.main ? `<span class="tt-ask">${icon("star", "icon-xs")}${askLabel}</span>` : ""}</th>`;
    }).join("");
    const gives = [];
    if (ts.some((t) => t.ask.cash.on)) gives.push(`<tr><th scope="row">Cash</th>${ts.map((t) => (t.ask.cash.on && n(t.ask.cash.amount) ? cell(`<b class="num">${fmt(n(t.ask.cash.amount), cur)}</b>`, t.main) : none(t.main))).join("")}</tr>`);
    if (ts.some((t) => t.ask.promo.on)) gives.push(`<tr><th scope="row">Promo codes</th>${ts.map((t) => {
      if (!t.ask.promo.on) return none(t.main);
      const v = EF.tierValue(t.ask);
      return cell(`<b class="num">${n(t.ask.promo.codes) ? `${n(t.ask.promo.codes).toLocaleString()} codes` : "Codes"}</b><span class="tt-sub">${esc(EF.svcLabel(t.ask.promo))}${v.codes ? ` · up to ${fmt(v.codes, cur)}` : ""}</span>`, t.main);
    }).join("")}</tr>`);
    if (ts.some((t) => t.ask.subs.on)) gives.push(`<tr><th scope="row">${esc(EF.itemLabel(r.ask).replace(/^\w/, (c) => c.toUpperCase()))}</th>${ts.map((t) => (t.ask.subs.on ? cell(n(t.ask.subs.count) ? `<b class="num">${n(t.ask.subs.count)}</b>` : `<span class="tt-sub">Not set</span>`, t.main) : none(t.main))).join("")}</tr>`);
    const ids = new Set(ts.flatMap((t) => Object.keys(t.benefits || {})));
    const bens = EF.allBenefits(L).filter((b) => ids.has(b.id));
    const gets = bens.map((b) => `<tr><th scope="row">${esc(b.label)}</th>${ts.map((t) => {
      const q = (t.benefits || {})[b.id];
      if (!q) return none(t.main);
      return b.qty && n(q) ? cell(`<b class="num">${n(q)}</b> <span class="tt-sub-i">${esc(n(q) === 1 ? b.qty.replace(/s$/, "") : b.qty)}</span>`, t.main) : cell(icon("check", "icon-sm tt-yes"), t.main, "Yes");
    }).join("")}</tr>`).join("");
    const other = String(r.other || "").trim(); /* the one free-text extra, always with the asked tier */
    const otherRow = other ? `<tr><th scope="row">Other</th>${ts.map((t) => (t.main ? cell(`<span class="tt-other">${esc(other)}</span>`, true) : none(false))).join("")}</tr>` : "";
    const span = ts.length + 1;
    return `${ts.length > 2 ? `<p class="tier-swipe" aria-hidden="true">Swipe to see every tier${icon("arrow-right", "icon-xs")}</p>` : ""}<div class="tier-scroll" role="region" aria-label="Compare tiers" tabindex="0">
      <table class="tier-table" style="--tiers:${ts.length}">
        <thead><tr><th scope="col" class="tt-lead"><span class="sr-only">Item</span></th>${head}</tr></thead>
        <tbody>
          ${gives.length ? `<tr class="tt-sec"><th scope="colgroup" colspan="${span}">${esc(EF.SN(r))} gives</th></tr>${gives.join("")}` : ""}
          <tr class="tt-sec"><th scope="colgroup" colspan="${span}">${esc(EF.SN(r))} gets</th></tr>
          ${gets || otherRow ? gets + otherRow : `<tr><td colspan="${span}" class="muted small">No benefits yet.</td></tr>`}
        </tbody>
      </table></div>`;
  }

  EF.tiers = { table, fmt };
})();

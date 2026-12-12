/* js/screens/o-start.js */
/* O2 Find sponsors (every published listing), O3 one sponsor's listing with the free eligibility check. */
(function () {
  const { esc, icon, money, route, toast } = EF.ui;
  const st = () => EF.store.get();
  const initials = (n) => esc(EF.ui.initials(n || "?"));

  /* what a listing offers, in a few words */
  const givesOf = (L) => [
    EF.productsOf(L).length ? `${EF.productsOf(L).slice(0, 3).join(", ")} codes` : "",
    L.asks.subs.on && L.asks.subs.label ? L.asks.subs.label : "",
    L.asks.cash.on ? `cash up to ${money(L.asks.cash.max)}` : "",
  ].filter(Boolean);
  const searchText = (sp) => { const L = sp.listing; return [sp.name, L.title, L.description, L.cities, ...givesOf(L), ...EF.typesOf(L).filter((t) => L.eventTypes[t]), ...(L.focus || []).filter((f) => f.on).map((f) => f.label)].join(" ").toLowerCase(); };

  /* ---------- O2 Find sponsors ---------- */
  function sponsorsView() {
    const list = st().sponsors;
    const card = (sp) => {
      const L = sp.listing;
      return `<article class="card sponsor-card" data-sponsor="${esc(searchText(sp))}">
        <div class="sponsor-main">
          <div class="row"><span class="avatar">${initials(sp.name)}</span><div><h2>${esc(sp.name)}</h2><p class="small muted">${esc(L.cities || "Cambodia")} · usually replies in ${L.replyDays} days</p></div></div>
          <h3>${esc(L.title)}</h3>
          <p class="muted clamp">${esc(L.description)}</p>
          <ul class="chips" aria-label="Headline rules" style="padding:0">
            ${givesOf(L).length ? `<li class="chip static">${icon("gift", "icon-sm")}${esc(givesOf(L).join(", "))}</li>` : ""}
            <li class="chip static">${L.minGuests}+ guests</li>
            <li class="chip static">${L.minNoticeDays} days’ notice</li>
          </ul>
        </div>
        <div class="sponsor-cta"><span class="status ready">Open to requests</span><a class="btn btn-primary" href="#/o/listing/${esc(sp.id)}">View listing${icon("arrow-right", "icon-sm")}</a></div>
      </article>`;
    };
    return `<div class="page">
      <div class="page-head"><div><h1>Find sponsors</h1><p class="lead">See a sponsor’s rules before you apply.</p></div>${list.length ? `<button type="button" class="btn" data-act="assist" data-flow="match">${icon("sparkles", "icon-sm")}Which sponsors fit my event?</button>` : ""}</div>
      ${list.length ? `<div class="field search-field"><label class="sr-only" for="q">Search sponsors</label><div class="prefix">${icon("search", "icon-sm")}<input class="input" id="q" type="search" placeholder="Search by sponsor, product, city or event type…"></div></div>
      ${list.map(card).join("")}
      <p class="empty-q small muted" hidden>No sponsors match that search. Try a city, a product or an event type.</p>`
      : `<section class="card"><div class="empty"><span class="badge">${icon("building-2", "icon-lg")}</span><h2>No sponsors yet</h2><p>Sponsors appear here as soon as they publish their listing. Check back soon.</p></div></section>`}
    </div>`;
  }
  route(/^#\/o\/sponsors$/, () => {
    if (!st().signedUp) return { redirect: "#/o/signup" };
    return { role: "o", page: "sponsors", title: "Find sponsors", tip: "sponsors", html: sponsorsView(),
      mount(app) {
        const q = app.querySelector("#q");
        if (q) q.addEventListener("input", () => { const v = q.value.trim().toLowerCase(); let any = false; app.querySelectorAll("[data-sponsor]").forEach((c) => { const hit = !v || c.dataset.sponsor.includes(v); c.hidden = !hit; any = any || hit; }); app.querySelector(".empty-q").hidden = any; });
      } };
  });

  /* ---------- O3 one sponsor's listing ---------- */
  let check = null, checkFor = null; // { date, guests, type, rows, ok }
  function runCheck(v, L) {
    const days = v.date ? EF.score.daysBetween(EF.DEMO_TODAY, v.date) : null;
    const rows = [
      [days != null && days >= L.minNoticeDays, `At least ${L.minNoticeDays} days’ notice`, days == null ? "Add a date" : `${days} days away`],
      [Number(v.guests) >= L.minGuests, `At least ${L.minGuests} guests`, v.guests ? `${Number(v.guests).toLocaleString()} expected` : "Add guests"],
      [L.eventTypes[v.type] === true, "An event type they sponsor", v.type],
    ];
    return { ...v, rows, ok: rows.every((r) => r[0]) };
  }
  function listingView(sp) {
    const L = sp.listing, d = st().draft, N = esc(sp.name);
    const c = checkFor === sp.id ? check : null;
    const stat = (k, v) => `<div><dt class="small muted">${k}</dt><dd class="strong">${v}</dd></div>`;
    const wants = EF.allBenefits(L).filter((b) => EF.wantOf(b.id, L) === "high");
    const focus = (L.focus || []).filter((f) => f.on);
    const other = d.sponsorId && d.sponsorId !== sp.id && !d.status && (d.name || d.description) ? EF.SN(d) : "";
    return `<div class="page">
      <a class="backlink" href="#/o/sponsors">${icon("arrow-left", "icon-sm")}All sponsors</a>
      <section class="card card-pad stack">
        <div class="row"><span class="avatar">${initials(sp.name)}</span><div class="grow"><p class="small muted">${N}${L.cities ? ` · ${esc(L.cities)}` : ""}</p><h1>${esc(L.title)}</h1></div></div>
        <p class="lead">${esc(L.description)}</p>
        <dl class="cols-4 facts">
          ${stat("They give", esc(givesOf(L).join(", ") || "On request"))}
          ${stat("Up to", [EF.productsOf(L).length ? `${money(L.asks.promo.maxValue)} in codes` : "", L.asks.subs.on && L.asks.subs.label ? `${L.asks.subs.max} ${esc(L.asks.subs.label)}` : "", L.asks.cash.on ? `${money(L.asks.cash.max)} cash` : ""].filter(Boolean).join(" · ") || "—")}
          ${stat("Minimum guests", L.minGuests)}${stat("Notice needed", L.minNoticeDays + " days")}</dl>
      </section>
      <div class="layout-aside">
        <div class="stack-6">
          <section class="card card-pad stack-3" aria-labelledby="ev-h"><h2 id="ev-h">Events ${N} supports</h2>
            <ul class="chips" style="padding:0">${EF.typesOf(L).map((t) => `<li class="chip static ${L.eventTypes[t] ? "yes" : "no"}">${icon(L.eventTypes[t] ? "check" : "x", "icon-sm")}${esc(t)}<span class="sr-only">${L.eventTypes[t] ? "supported" : "not supported"}</span></li>`).join("")}</ul></section>
          ${wants.length ? `<section class="card card-pad stack-3" aria-labelledby="ben-h"><h2 id="ben-h">What ${N} often asks for</h2>
            <ul class="chips" style="padding:0">${wants.map((b) => `<li class="chip static">${icon("gift", "icon-sm")}${esc(b.label)}</li>`).join("")}</ul></section>` : ""}
          ${focus.length ? `<section class="card card-pad stack-3" aria-labelledby="fo-h"><h2 id="fo-h">${N}’s focus</h2>
            <ul class="chips" style="padding:0">${focus.map((f) => `<li class="chip static">${icon("target", "icon-sm")}${esc(f.label)}</li>`).join("")}</ul></section>` : ""}
        </div>
        <aside class="sticky">
          <form class="card card-pad stack" id="elig" novalidate aria-labelledby="ch-h">
            <div><h2 id="ch-h">Quick eligibility check</h2><p class="small muted">Free. It doesn’t use any credits.</p></div>
            <div class="field"><label for="c-date">Event date</label><input class="input" id="c-date" name="date" type="date" value="${esc(c ? c.date : d.dateFrom)}"></div>
            <div class="field"><label for="c-guests">Expected guests</label><input class="input" id="c-guests" name="guests" type="number" min="0" inputmode="numeric" value="${esc(c ? c.guests : d.guests)}"></div>
            <div class="field"><label for="c-type">Event type</label><select class="select" id="c-type" name="type">${EF.typesOf(L).map((t) => `<option ${(c ? c.type : d.type) === t ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
            <button class="btn btn-block" type="submit">${icon("list-checks", "icon-sm")}Check for free</button>
            <div aria-live="polite">${c ? `<div class="stack-3">
              <ul class="stack-2" style="padding:0;list-style:none">${c.rows.map(([ok, t, v]) => `<li class="row-2 small check-${ok ? "ok" : "no"}">${icon(ok ? "circle-check" : "circle-x", "icon-sm")}<span class="grow">${t}</span><span class="muted">${esc(v)}</span></li>`).join("")}</ul>
              <div class="callout ${c.ok ? "ready" : "danger"}">${icon(c.ok ? "circle-check" : "circle-x")}<span>${c.ok ? "<b>You pass the basics.</b>" : `<b>Not eligible yet.</b> ${N} can’t bend these rules.`}</span></div></div>` : ""}</div>
            <hr class="divider">
            ${other ? `<p class="small muted">Your draft “${esc(d.name || "Untitled event")}” is for ${esc(other)}. Starting here moves it to ${N}.</p>` : ""}
            <button class="btn btn-primary btn-block" type="button" data-act="start">${d.sponsorId === sp.id && !d.status && (d.name || d.description) ? "Continue your request" : "Start a request"}${icon("arrow-right", "icon-sm")}</button>
            <p class="small muted">Sending costs ${EF.CREDITS.perApplication} FC. You have ${EF.ui.fc(st().fc)}. <a href="#/o/credits">${st().fc < EF.CREDITS.perApplication ? "Top up" : "About credits"}</a></p>
          </form>
        </aside>
      </div>
    </div>`;
  }
  route(/^#\/o\/listing(?:\/([\w-]+))?$/, (id) => {
    if (!st().signedUp) return { redirect: "#/o/signup" };
    const sp = EF.store.sponsorById(id || st().draft.sponsorId);
    if (!sp) return { redirect: "#/o/sponsors" };
    return { role: "o", page: "listing", title: `${sp.name}’s listing`, tip: "listing", html: listingView(sp),
      mount(app) {
        const f = app.querySelector("#elig");
        f.addEventListener("submit", (e) => { e.preventDefault(); check = runCheck(Object.fromEntries(new FormData(f)), sp.listing); checkFor = sp.id; EF.ui.render({ sameRoute: true, keepScroll: true }); });
      },
      actions: {
        start: () => {
          const f = document.querySelector("#elig"); const v = Object.fromEntries(new FormData(f));
          const moved = st().draft.sponsorId && st().draft.sponsorId !== sp.id && !st().draft.status && (st().draft.name || st().draft.description);
          EF.store.draftFor(sp.id);
          EF.store.set((s) => { if (v.date && !s.draft.dateFrom) { s.draft.dateFrom = v.date; s.draft.dateTo = v.date; } if (v.guests && !s.draft.guests) s.draft.guests = Number(v.guests); if (v.type && !s.draft.source) s.draft.type = v.type; s.draftStep = s.draft.source ? Math.max(1, s.draftStep) : 0; }, { quiet: true });
          location.hash = "#/o/request";
          if (moved) toast(`Your draft now goes to ${esc(sp.name)}. Check the asks: they follow ${esc(sp.name)}’s listing.`);
        },
      } };
  });
})();

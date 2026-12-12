/* js/ui.js */
/* Shared renderers, app shell, demo dock, toasts and the hash router. */
(function () {
  const S = () => EF.store.get();
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icon = (n, cls = "icon") => `<svg class="${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const date = (iso) => { if (!iso) return "—"; const [y, m, d] = iso.split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
  const dateRange = (a, b) => { if (!a) return "No dates"; if (!b || a === b) return date(a); const [y1, m1] = a.split("-"), [y2, m2] = b.split("-"); return y1 === y2 && m1 === m2 ? `${Number(a.slice(8))}–${date(b)}` : `${date(a)} – ${date(b)}`; };
  const dateShort = (iso) => { if (!iso) return "—"; const [, m, d] = iso.split("-").map(Number); return `${d} ${MONTHS[m - 1]}`; };
  const money = (n) => EF.score.money(n);
  const appsLeft = (fc) => { const n = EF.apps(fc); return n ? `Enough for ${n} application${n > 1 ? "s" : ""}` : `Not enough for an application`; };
  const fc = (n) => `<span class="num">${n}</span> FC`;
  const usd2 = (n) => "$" + n.toFixed(2);
  const initials = (s) => String(s).split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  function ring(score, cls, size = "", label = "out of 100") {
    const r = 52, c = 2 * Math.PI * r, off = c * (1 - Math.max(0, Math.min(100, score)) / 100);
    return `<div class="ring ${size} ${cls}" role="img" aria-label="Fit score ${score} out of 100">
      <svg viewBox="0 0 120 120"><circle class="track" cx="60" cy="60" r="${r}" fill="none" stroke-width="12"/>
      <circle class="val" cx="60" cy="60" r="${r}" fill="none" stroke-width="12" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/></svg>
      <div class="lbl"><b>${score}</b><span>${label}</span></div></div>`;
  }
  function result(res) {
    const R = EF.score.RESULT[res];
    return `<span class="result ${R.cls}">${icon(R.icon, "icon-sm")}${R.label}</span>`;
  }
  /* one workflow status per request, worded for whoever is looking */
  const STATUS = {
    draft: { o: ["Draft", ""], g: ["Draft", ""] },
    review: { o: ["In review", "info"], g: ["New", "info"] },
    "negotiating-org": { o: ["Your turn", "warn"], g: ["Waiting for organizer", "neutral"] },
    "negotiating-grab": { o: ["Waiting for sponsor", "info"], g: ["Their reply", "warn"] },
    approving: { o: ["Agreement in preparation", "info"], g: ["Needs approval", "warn"] },
    agreement: { o: ["Sign the agreement", "warn"], g: ["Waiting for signature", "info"] },
    ongoing: { o: ["On-going", "ready"], g: ["On-going", "ready"] },
    "ongoing-more": { o: ["Report: more needed", "warn"], g: ["More asked", "neutral"] },
    report: { o: ["Report in review", "info"], g: ["Report to review", "warn"] },
    closed: { o: ["Closed", "ready"], g: ["Closed", "ready"] },
    declined: { o: ["Declined", "danger"], g: ["Declined", "danger"] },
  };
  const statusKey = (r) => (r.status === "negotiating" ? `negotiating-${r.turn || "org"}` : r.status === "ongoing" && r.report && r.report.ask ? "ongoing-more" : r.status || "draft");
  const statusOf = (r, role) => { const x = STATUS[statusKey(r)] || STATUS.draft; return { label: x[role][0], cls: x[role][1] }; };
  const status = (r, role = "o") => { const x = statusOf(r, role); return `<span class="status ${x.cls}">${x.label}</span>`; };
  /* whose move it is: drives the nav badges */
  const needsOrg = (r) => (r.status === "negotiating" && r.turn === "org") || r.status === "agreement" || (r.status === "ongoing" && r.report && r.report.ask);
  const needsGrab = (r) => r.status === "review" || (r.status === "negotiating" && r.turn === "grab") || r.status === "approving" || r.status === "report";
  /* every AI block says which AI made it: the live model, or the built-in one */
  const aiTag = (t) => `<span class="ai-tag">${icon("sparkles", "icon-xs")}${t || (EF.live && EF.live.on() ? "AI" : "AI")}</span>`;
  function meter(p) {
    if (!p.max) return `<p class="small"><b class="num">${p.got}</b> ${p.label}</p>`;
    const pct = Math.round((p.got / p.max) * 100);
    const cls = pct >= 70 ? "" : pct >= 40 ? "warn" : "danger";
    return `<div class="meter"><div class="meter-top"><span>${p.label}</span><b class="num">${p.got}/${p.max}</b></div>
      <div class="bar ${cls}" role="meter" aria-label="${p.label}" aria-valuemin="0" aria-valuemax="${p.max}" aria-valuenow="${p.got}"><i style="width:${pct}%"></i></div></div>`;
  }
  const evalOf = (r) => EF.score.evaluate(r, S().listing);

  /* ---------- toasts ---------- */
  function toast(msg, undo) {
    const host = document.getElementById("toasts");
    const el = document.createElement("div");
    el.className = "toast"; el.setAttribute("role", "status"); el.dataset.role = location.hash.split("/")[1] || "";
    el.innerHTML = `<span class="grow">${msg}</span>${undo ? `<button class="btn btn-sm" type="button">Undo</button>` : ""}`;
    host.appendChild(el);
    const kill = () => el.remove();
    if (undo) el.querySelector("button").onclick = () => { undo(); kill(); };
    setTimeout(kill, undo ? 7000 : 4000);
  }

  /* ---------- shell ---------- */
  const mineOrg = () => EF.store.own();
  const NAV = {
    o: [
      { href: "#/o/sponsors", label: "Find sponsors", icon: "search", match: ["sponsors", "listing"] },
      { href: "#/o/request", label: "New request", icon: "clipboard-list", match: ["request", "check"] },
      { href: "#/o/requests", label: "My requests", icon: "inbox", match: ["requests"], count: () => mineOrg().filter((r) => needsOrg(r) && r.status !== "ongoing").length },
      { href: "#/o/events", label: "On-going events", icon: "messages-square", match: ["events"], count: () => mineOrg().filter((r) => r.status === "ongoing" && r.report && r.report.ask).length },
      { href: "#/o/credits", label: "Credits", icon: "wallet", match: ["credits"] },
    ],
    g: [
      { href: "#/g/dashboard", label: "Dashboard", icon: "layout-dashboard", match: ["dashboard"] },
      { href: "#/g/listing", label: "My listing", icon: "sliders-horizontal", match: ["listing"] },
      { href: "#/g/inbox", label: "Request inbox", icon: "inbox", match: ["inbox", "review"], count: () => S().requests.filter((r) => r.status === "review").length },
      { href: "#/g/negotiations", label: "Pending negotiations", icon: "scale", match: ["negotiations", "negotiate", "approve"], count: () => S().requests.filter((r) => (r.status === "negotiating" && r.turn === "grab") || r.status === "approving").length },
      { href: "#/g/events", label: "On-going events", icon: "messages-square", match: ["events"], count: () => S().requests.filter((r) => r.status === "report").length },
      { href: "#/g/plan", label: "Plan and billing", icon: "receipt", match: ["plan"] },
    ],
  };
  function shell(role, page, content) {
    const s = S();
    const me = s.me || {};
    const who = role === "o" ? { name: s.org.name, sub: `${s.org.person} · Organizer`, av: s.org.person } : { name: (s.sponsor && s.sponsor.name) || "Sponsor", sub: `${me.name || "Partnerships team"} · Sponsor`, av: me.name || (s.sponsor && s.sponsor.name) || "S" };
    const links = NAV[role].map((n) => {
      const cur = n.match.includes(page);
      const c = n.count ? n.count() : 0;
      return `<a class="nav-link" href="${n.href}" ${cur ? 'aria-current="page"' : ""}>${icon(n.icon)}<span>${n.label}</span>${c ? `<span class="count" aria-label="${c} need attention">${c}</span>` : ""}</a>`;
    }).join("");
    const plan = EF.plan(s.billing.plan);
    const foot = role === "o"
      ? ""
      : `<div class="nav-foot"><p class="small strong">${plan.name} plan</p><p class="small muted">${money(plan.price)}/month · renews ${dateShort(s.billing.renews)}</p>${page === "plan" ? "" : `<a class="small strong" href="#/g/plan">Manage plan</a>`}</div>`;
    const tools = role === "o"
      ? `<div class="top-tools"><a class="fc-pill ${s.fc < EF.CREDITS.perApplication ? "low" : ""}" href="#/o/credits" aria-label="${s.fc} FlowCredits. ${appsLeft(s.fc)}. Open credits">${icon("wallet", "icon-sm")}<b class="num">${s.fc}</b> FC</a></div>`
      : "";
    return `<div class="app">
      <a class="skip-link" href="#main" data-act="skipmain">Skip to content</a>
      <header class="topbar">
        <a class="brand" href="#/">${brandMark()}<span>RokSponsor</span></a>
        ${tools}
        <div class="org"><div><b>${esc(who.name)}</b><span>${esc(who.sub)}</span></div><span class="avatar" aria-hidden="true">${esc(initials(who.av || "?"))}</span><button type="button" class="btn btn-sm btn-ghost signout" data-act="signout" title="Sign out">${icon("log-out", "icon-sm")}<span class="so-l">Sign out</span></button></div>
      </header>
      <nav class="sidenav" aria-label="${role === "o" ? "Organizer" : "Sponsor"} menu"><button type="button" class="nav-more prev" data-act="navscroll" data-d="-1" tabindex="-1" aria-label="Scroll the menu left" hidden>${icon("chevron-left", "icon-sm")}</button>${links}<button type="button" class="nav-more next" data-act="navscroll" data-d="1" tabindex="-1" aria-label="More pages: scroll the menu right" hidden>${icon("chevron-right", "icon-sm")}</button>${foot}</nav>
      <main class="main" id="main" tabindex="-1">${content}</main>
    </div>`;
  }
  const brandMark = () => `<span class="brand-mark" aria-hidden="true">${icon("navigation", "icon")}</span>`;

  const demoDock = () => "";

  /* ---------- router ---------- */
  const routes = [];
  const route = (re, fn) => routes.push([re, fn]);
  let current = null;
  /* Phones/tablets: the side nav becomes a horizontal scroller. Show a faded chevron on whichever side has more,
     keep the scroll position across renders, and bring the current page into view so the next one peeks out. */
  let navX = 0;
  function navCue(app) {
    const nav = app.querySelector(".sidenav");
    if (!nav) return;
    const prev = nav.querySelector(".nav-more.prev"), next = nav.querySelector(".nav-more.next");
    const update = () => {
      const scrolls = getComputedStyle(nav).overflowX !== "visible" && nav.scrollWidth > nav.clientWidth + 2;
      prev.hidden = !scrolls || nav.scrollLeft < 4;
      next.hidden = !scrolls || nav.scrollLeft + nav.clientWidth > nav.scrollWidth - 4;
      navX = nav.scrollLeft;
    };
    nav.scrollLeft = navX;
    const cur = nav.querySelector('[aria-current="page"]');
    if (cur && getComputedStyle(nav).flexDirection === "row") {
      const l = cur.offsetLeft, r = l + cur.offsetWidth, pad = 56;
      if (l - pad < nav.scrollLeft) nav.scrollLeft = Math.max(0, l - pad);
      else if (r + pad > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = r + pad - nav.clientWidth;
    }
    update();
    nav.addEventListener("scroll", update, { passive: true });
    if (!navCue.bound) { navCue.bound = true; addEventListener("resize", () => { const n = document.querySelector(".sidenav"); if (n) navCue(document.getElementById("app")); }); }
  }

  /* who may see what: signed-out people get the public pages; each role stays on its own side */
  const PUBLIC = /^#\/?$|^#\/(login|signup(\/[og])?|setup)$/;
  function guard(hash) {
    const C = EF.cloud;
    if (!C || !C.ready) return null;
    if (!C.configured) return hash === "#/setup" ? null : "#/setup";
    if (/^#\/o\/signup$/.test(hash)) return "#/signup/o";
    if (!C.me) return PUBLIC.test(hash) ? null : "#/login";
    if (/^#\/(login|signup)/.test(hash) || hash === "#/setup") return C.home();
    if (C.me.role === "sponsor" && /^#\/o\//.test(hash)) return "#/g/dashboard";
    if (C.me.role === "organizer" && /^#\/g\//.test(hash)) return "#/o/requests";
    return null;
  }
  function render(opts = {}) {
    const hash = location.hash || "#/";
    if (EF.cloud && !EF.cloud.ready) { document.getElementById("app").innerHTML = `<div class="boot" role="status"><span class="brand-mark">${icon("navigation")}</span><span class="sr-only">Loading RokSponsor</span></div>`; return; }
    const go = guard(hash);
    if (go && go !== hash) { location.replace(go); return; }
    for (const [re, fn] of routes) {
      const m = hash.match(re);
      if (!m) continue;
      const view = fn(...m.slice(1));
      if (view.redirect) { location.replace(view.redirect); return; }
      const app = document.getElementById("app");
      const keepY = opts.keepScroll ? window.scrollY : 0;
      const active = document.activeElement && document.activeElement.id && app.contains(document.activeElement) ? document.activeElement.id : null;
      const caret = active && document.activeElement.selectionStart != null ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
      app.innerHTML = (["o", "g"].includes(view.role) ? shell(view.role, view.page, view.html) : view.html) + demoDock((view.role || "")[0] || "", view.tip) + (view.role === "o" && EF.assistant ? EF.assistant.html() : "");
      document.title = `${view.title} · RokSponsor`;
      current = view;
      if (view.mount) view.mount(app);
      if (view.role === "o" && EF.assistant) EF.assistant.mount(app);
      navCue(app);
      if (opts.keepScroll) {
        window.scrollTo(0, keepY);
        if (active && opts.sameRoute) { const el = document.getElementById(active); if (el) { el.focus({ preventScroll: true }); if (caret) try { el.setSelectionRange(caret[0], caret[1]); } catch (e) {} } }
      }
      else if (!opts.sameRoute) { window.scrollTo(0, 0); const h = app.querySelector("h1"); if (h && opts.focus !== false) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); } }
      return;
    }
    location.replace("#/");
  }
  let lastHash = null;
  window.addEventListener("hashchange", () => {
    // A toast belongs to the role that caused it: switching role clears it so it never covers the next person's buttons.
    const role = location.hash.split("/")[1] || "";
    document.querySelectorAll("#toasts .toast").forEach((t) => { if (t.dataset.role !== role) t.remove(); });
    render({}); lastHash = location.hash;
  });
  EF.store.on((o) => render({ keepScroll: true, sameRoute: true, ...o }));

  /* global actions via data-act */
  const actions = {
    skipmain: () => document.getElementById("main")?.focus(),
    navscroll: (el) => { const nav = el.closest(".sidenav"); nav.scrollBy({ left: Number(el.dataset.d) * nav.clientWidth * 0.7, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); },
    signout: async () => { await EF.cloud.signOut(); location.hash = "#/"; EF.ui.toast("Signed out."); },
  };
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    if (el.disabled || el.getAttribute("aria-disabled") === "true") return;
    const fn = actions[el.dataset.act] || (current && current.actions && current.actions[el.dataset.act]);
    if (fn) { e.preventDefault(); fn(el, e); }
  });

  EF.ui = {
    lcFirst: (t) => (/^[A-Z][a-z]/.test(t) && !/^(Grab|Telegram|RokSponsor)\b/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t), esc, icon, date, dateShort, dateRange, money, ring, result, status, statusOf, needsOrg, needsGrab, aiTag, meter, evalOf, toast, route, render, actions, initials, brandMark, appsLeft, fc, usd2, khr: (n) => EF.score.khr(n) };
})();

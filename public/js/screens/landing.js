/* js/screens/landing.js */
/* Landing: what RokSponsor is, and a way in for each role. */
(function () {
  const { icon, route, brandMark } = EF.ui;
  const STEPS = [
    ["Send one proposal", "Upload the deck, or let AI draft it.", "Organizer"],
    ["AI reads it the way the sponsor does", "One view: OK, flag or extra, plus a value check.", "RokSponsor"],
    ["AI suggests how to sponsor it", "A package the sponsor edits. A person decides.", "Sponsor"],
    ["Counter, approve, sign", "AI drafts the counters and the agreement.", "Both"],
    ["Deliver, chat, report", "The sponsor approves the report. Closed.", "Both"],
  ];
  const GLANCE = [["ok", "Event", "34 days’ notice"], ["ok", "Audience", "300 students"], ["flag", "Ask", "No promo scheme yet"], ["ok", "Mission", "Youth, education"], ["star", "Extra", "500-copy profile book"]];
  const MK = { ok: ["circle-check", "OK"], flag: ["flag", "Flag"], star: ["star", "Extra"] };
  function view() {
    const s = EF.store.get(), C = EF.CREDITS, me = EF.cloud && EF.cloud.me;
    const orgHref = me ? EF.cloud.home() : "#/signup/o", grabHref = me ? EF.cloud.home() : "#/login";
    return `<div class="landing">
      <header class="l-top"><a class="brand" href="#/">${brandMark()}<span>RokSponsor</span></a>
        <nav class="row" aria-label="Start">${me ? `<a class="btn btn-primary" href="${EF.cloud.home()}">Open RokSponsor${icon("arrow-right", "icon-sm")}</a>` : `<a class="btn btn-ghost" href="#/login">Log in</a><a class="btn" href="#/signup">Sign up</a>`}</nav></header>
      <main id="main" tabindex="-1">
        <section class="l-hero">
          <div class="l-copy">
            <h1>Event partnerships that don’t die waiting</h1>
            <p class="l-lead">Organizers find the right sponsor and send one proposal. AI puts it in the sponsor’s format and suggests how to support it. Counters, the agreement and the report happen in one place.</p>
            <div class="row-wrap">
              <a class="btn btn-primary l-cta" href="${orgHref}">I’m organizing an event${icon("arrow-right", "icon-sm")}</a>
              <a class="btn l-cta" href="${me && me.role === "sponsor" ? grabHref : me ? orgHref : "#/signup/g"}">I’m a sponsor</a>
            </div>
            <p class="small muted">Browsing, checks and the assistant are free. New organizers get their first 3 requests free.</p>
          </div>
          <div class="l-demo" aria-hidden="true">
            <div class="card l-req">
              <div class="stack-2"><span class="small muted row-2">${icon("sparkles", "icon-sm")}What the sponsor sees · form and deck</span><b class="l-ev">Mekong Youth Voyage 2027</b></div>
              <ul class="l-glance">${GLANCE.map(([m, k, v]) => `<li class="m-${m}">${icon(MK[m][0], "icon-sm")}<b>${k}</b><span class="grow">${v}</span><span class="mark-pill m-${m}">${MK[m][1]}</span></li>`).join("")}</ul>
            </div>
            <div class="l-pass"><span class="xs">Suggested package</span><b>$500</b><span class="small">in-kind: 500 promo codes, 50% off, capped at 4,000 KHR</span></div>
          </div>
        </section>
        <section class="l-how" aria-labelledby="how-h">
          <h2 id="how-h">How it works</h2>
          <ol class="l-steps">${STEPS.map(([t, d, who], i) => `<li class="${i === 2 ? "hl" : ""}"><span class="l-n">${i + 1}</span><span class="l-who">${who}</span><h3>${t}</h3><p>${d}</p></li>`).join("")}</ol>
          <p class="small muted">AI drafts. A person at the sponsor always decides.</p>
        </section>
        <section class="l-pay" aria-labelledby="pay-h">
          <div class="row-wrap between"><h2 id="pay-h">How each side pays</h2><span class="tag sample">Proposed pricing</span></div>
          <div class="l-pay-cols">
            <div class="l-pay-col">
              <span class="l-pay-icon" aria-hidden="true">${icon("wallet")}</span>
              <h3>Organizers pay per request</h3>
              <p>${C.welcome} free FlowCredits on sign-up, enough for ${EF.apps(C.welcome)} requests. After that, packs start at ${EF.ui.money(C.packs[0].price)} for ${EF.apps(C.packs[0].fc)} requests. Checks and screening never cost credits.</p>
            </div>
            <div class="l-pay-col">
              <span class="l-pay-icon" aria-hidden="true">${icon("receipt")}</span>
              <h3>Sponsors pay monthly</h3>
              <p>Start free with one open listing. Automated screening comes with Starter at ${EF.ui.money(EF.plan("starter").price)} a month; Enterprise starts at ${EF.ui.money(EF.plan("enterprise").price)}.</p>
            </div>
          </div>
        </section>
      </main>
      <footer class="l-foot small muted"><span>RokSponsor</span><span>Sponsorship requests between event organizers and sponsors in Cambodia.</span></footer>
    </div>`;
  }
  route(/^#\/?$/, () => ({ role: "", page: "landing", title: "Event partnerships that don’t die waiting", tip: "landing", html: view() }));
})();

/* js/screens/billing.js */
/* O9 Credits (organizer FlowCredits) and G7 Plan and billing (sponsor subscription).
   Pricing is the business model's PROPOSAL (EF.CREDITS, EF.PLANS); payment and plan changes are simulated. */
(function () {
  const { icon, esc, money, date, dateShort, toast, route, fc, appsLeft, usd2 } = EF.ui;
  const st = () => EF.store.get();
  const PER = () => EF.CREDITS.perApplication;

  /* ---------- O9 Credits ---------- */
  let pick = "p50", confirming = false;
  const pack = (id) => EF.CREDITS.packs.find((p) => p.id === id);

  function creditsView(from) {
    const s = st(), low = s.fc < PER(), p = pack(pick);
    const packs = EF.CREDITS.packs.map((k) => `<label class="opt-card pack">
        <input type="radio" name="pack" value="${k.id}" ${k.id === pick ? "checked" : ""}>
        <span class="pack-main">
          <span class="pack-top"><b class="pack-fc">${fc(k.fc)}</b>${k.bonus ? `<span class="tag bonus">+${k.bonus} bonus</span>` : ""}<b class="pack-price num">${money(k.price)}</b></span>
          <span class="small muted">${EF.apps(k.fc)} applications · ${usd2(k.price / EF.apps(k.fc))} each</span>
        </span>
      </label>`).join("");
    const foot = confirming
      ? `<div class="stack-3 grow">
          <p><b>Buy ${p.fc} FC for ${money(p.price)}?</b> You’ll have ${s.fc + p.fc} FC.</p>
          <p class="small muted">Payment is simulated. No card or bank details are collected.</p>
          <div class="row-wrap"><button type="button" class="btn btn-primary" data-act="pay">${icon("credit-card", "icon-sm")}Pay ${money(p.price)} (simulated)</button><button type="button" class="btn" data-act="cancelbuy">Cancel</button></div>
        </div>`
      : `<span class="small muted">After buying you’ll have ${s.fc + p.fc} FC.</span><button type="button" class="btn btn-primary" data-act="buy">Buy ${p.fc} FC for ${money(p.price)}</button>`;
    const rows = s.ledger.map((l) => `<tr><td class="num nowrap c-date">${dateShort(l.d)}</td><td>${esc(l.t)}<span class="small muted sm-date">${dateShort(l.d)}</span></td><td class="num r ${l.n > 0 ? "plus" : ""}">${l.n > 0 ? "+" : "−"}${Math.abs(l.n)}</td><td class="num r">${l.bal}</td></tr>`).join("");
    return `<div class="page">
      ${from ? `<a class="backlink" href="#/o/check">${icon("arrow-left", "icon-sm")}Back to your request</a>` : ""}
      <div class="page-head"><div><h1>Credits</h1><p class="lead">FlowCredits (FC) pay for sending requests. Everything else is free.</p></div></div>
      <div class="layout-aside">
        <div class="stack-6">
          <section class="card card-pad balance" aria-labelledby="bal-h">
            <span class="balance-icon" aria-hidden="true">${icon("wallet")}</span>
            <div class="grow"><h2 id="bal-h" class="balance-line">You have ${fc(s.fc)}</h2><p class="muted">${appsLeft(s.fc)}. Each request costs ${PER()} FC.</p></div>
            ${from && !low ? `<a class="btn btn-primary" href="#/o/check">${icon("send", "icon-sm")}Back to send</a>` : ""}
          </section>
          ${low ? `<div class="callout warn" role="status">${icon("triangle-alert")}<span><b>Not enough credits to send a request.</b> Pick a pack below.${from ? " Your request is saved." : ""}</span></div>` : ""}
          <section class="card" aria-labelledby="buy-h">
            <div class="card-head"><div><h2 id="buy-h">Top up</h2><p class="small muted">Bigger packs include bonus credits.</p></div><span class="tag sample">Proposed pricing</span></div>
            <fieldset class="card-body packs"><legend class="sr-only">Credit pack</legend>${packs}</fieldset>
            <div class="card-foot buy-foot">${foot}</div>
          </section>
          <section class="card" aria-labelledby="hist-h">
            <div class="card-head"><h2 id="hist-h">History</h2></div>
            <div class="table-wrap"><table class="table"><thead><tr><th scope="col" class="c-date">Date</th><th scope="col">What happened</th><th scope="col" class="r">FC</th><th scope="col" class="r">Balance</th></tr></thead><tbody>${rows}</tbody></table></div>
          </section>
        </div>
        <aside class="stack">
          <section class="card card-pad stack-3" aria-labelledby="how-h">
            <h2 id="how-h" class="h3">How credits work</h2>
            <ul class="facts">
              <li>${icon("send", "icon-sm")}<span>Sending one request costs <b>${PER()} FC</b>.</span></li>
              <li>${icon("list-checks", "icon-sm")}<span>Checks, screening and fixes are free.</span></li>
              <li>${icon("message-square-reply", "icon-sm")}<span>Accepting a sponsor’s changes or countering costs nothing extra.</span></li>
              <li>${icon("info", "icon-sm")}<span>1 FC = ${usd2(EF.CREDITS.fcPrice)}. Bonus credits come on top.</span></li>
            </ul>
          </section>
          <section class="panel stack-2">
            <p class="small"><b>Credits don’t buy approval.</b> They pay for sending, and aren’t refunded if a sponsor declines.</p>
            <p class="small muted">FlowCredits only work inside RokSponsor. They aren’t cash, cryptocurrency or vouchers, and can’t be withdrawn.</p>
          </section>
        </aside>
      </div>
    </div>`;
  }
  const rerender = (sel) => { EF.ui.render({ sameRoute: true, keepScroll: true }); const el = sel && document.querySelector(sel); if (el) el.focus(); };

  route(/^#\/o\/credits(\/check)?$/, (from) => {
    if (!st().signedUp) return { redirect: "#/o/signup" };
    return {
      role: "o", page: "credits", title: "Credits", tip: "credits", html: creditsView(!!from),
      mount(app) {
        app.querySelector(".packs").addEventListener("change", (e) => { pick = e.target.value; confirming = false; rerender(`input[name=pack][value=${pick}]`); });
      },
      actions: {
        buy: () => { confirming = true; rerender("[data-act=pay]"); },
        cancelbuy: () => { confirming = false; rerender("[data-act=buy]"); },
        pay: () => {
          confirming = false; const p = EF.store.buyPack(pick);
          const h = document.querySelector("#bal-h"); if (h) { h.setAttribute("tabindex", "-1"); h.focus(); }
          toast(`Added ${p.fc} FC. You have ${st().fc} FC.`);
        },
      },
    };
  });

  /* ---------- G7 Plan and billing ---------- */
  const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const monthOf = (iso) => { const [y, m] = iso.split("-").map(Number); return `${MONTHS_LONG[m - 1]} ${y}`; };
  let pending = null;
  const idx = (id) => EF.PLANS.findIndex((p) => p.id === id);
  function lostOn(target, cur) {
    const higher = EF.PLANS.slice(idx(target) + 1, idx(cur) + 1).flatMap((p) => p.features).filter((f) => !/active opportunit/.test(f));
    return higher.map(EF.ui.lcFirst);
  }
  function tierCard(p, i) {
    const s = st(), b = s.billing, cur = b.plan, isCur = p.id === cur, prev = EF.PLANS[i - 1];
    const price = p.price ? `<b class="tier-price num">${money(p.price)}${p.from ? "+" : ""}</b><span class="small muted">/month</span>` : `<b class="tier-price">Free</b>`;
    let act;
    if (isCur) act = `<p class="small strong current-note">${icon("circle-check", "icon-sm")}Your plan</p>`;
    else if (b.next === p.id) act = `<p class="small strong">${icon("calendar", "icon-sm")} Starts ${date(b.renews)}</p>`;
    else if (pending === p.id) {
      const down = idx(p.id) < idx(cur), lost = down ? lostOn(p.id, cur) : [];
      act = `<div class="panel stack-2" role="group" aria-label="Confirm switch to ${p.name}">
        <p class="small"><b>Switch to ${p.name} on ${date(b.renews)}?</b> You keep ${EF.plan(cur).name} until then.</p>
        ${lost.length ? `<p class="small">You’d lose ${esc(lost.join(", "))}.</p>` : ""}
        <p class="small muted">Simulated. Nothing switches off here.</p>
        <div class="row-wrap"><button type="button" class="btn btn-primary btn-sm" data-act="confirmplan" data-id="${p.id}">Schedule switch</button><button type="button" class="btn btn-sm" data-act="cancelplan">Cancel</button></div></div>`;
    } else act = `<button type="button" class="btn btn-block" data-act="pickplan" data-id="${p.id}">Switch to ${p.name}</button>`;
    return `<article class="card card-pad tier ${isCur ? "current" : ""}" aria-labelledby="t-${p.id}">
      <div class="tier-tags">${p.recommended ? '<span class="tag new">Recommended</span>' : ""}${isCur ? '<span class="tag cur">Current</span>' : ""}</div>
      <h3 id="t-${p.id}">${p.name}</h3>
      <p class="tier-cost">${price}</p>
      <p class="small muted">${p.who}</p>
      <ul class="tier-list">${prev ? `<li class="muted">Everything in ${prev.name}, plus:</li>` : ""}${p.features.map((f) => `<li>${icon("check", "icon-sm")}<span>${f}</span></li>`).join("")}</ul>
      <div class="tier-act">${act}</div>
    </article>`;
  }
  function planView() {
    const s = st(), b = s.billing, cur = EF.plan(b.plan), next = b.next && EF.plan(b.next);
    const R = EF.REVIEW_SAMPLE, before = (R.proposals * R.minutesBefore) / 60, after = (R.proposals * R.minutesAfter) / 60;
    const value = (before - after) * R.hourly, net = value - cur.price;
    const screened = s.requests.filter((r) => (r.sent || "").startsWith(EF.DEMO_TODAY.slice(0, 7))).length;
    return `<div class="page">
      <div class="page-head"><div><h1>Plan and billing</h1><p class="lead">What you pay, and whether it pays for itself.</p></div><span class="tag sample">Proposed pricing</span></div>
      ${next ? `<div class="callout info" role="status">${icon("calendar")}<span class="grow"><b>Your plan changes to ${next.name} on ${date(b.renews)}.</b> You keep ${cur.name} until then.</span><button type="button" class="btn btn-sm" data-act="keepplan">Keep ${cur.name}</button></div>` : ""}
      <div class="plan-top">
        <section class="card card-pad stack" aria-labelledby="cur-h">
          <div class="row between"><h2 id="cur-h">${cur.name} plan</h2><span class="status ready">Active</span></div>
          <p class="tier-cost"><b class="plan-price num">${money(cur.price)}</b><span class="muted">/month</span></p>
          <dl class="kv kv-plan">
            <dt>Renews</dt><dd>${date(b.renews)}</dd>
            <dt>Requests screened</dt><dd><span class="num">${screened}</span> this month</dd>
            <dt>Active opportunities</dt><dd>1, your listing</dd>
            <dt>Billed to</dt><dd>${esc(st().sponsor.name)}</dd>
          </dl>
        </section>
        <section class="card card-pad stack" aria-labelledby="val-h">
          <div class="row between"><h2 id="val-h">Does it pay for itself?</h2><span class="tag sample">sample</span></div>
          <p class="small muted">The business model’s example: ${R.proposals} proposals a month, about an hour each by hand, ${R.minutesAfter} minutes once RokSponsor has screened them.</p>
          <div class="hbars" role="img" aria-label="Review time a month: ${before} hours by hand, ${after} hours with RokSponsor">
            <div class="hbar"><span>By hand</span><i style="--w:100%"></i><b class="num">${before} h</b></div>
            <div class="hbar ef"><span>With RokSponsor</span><i style="--w:${(after / before) * 100}%"></i><b class="num">${after} h</b></div>
          </div>
          <dl class="kv kv-plan">
            <dt>Staff time saved</dt><dd><span class="num">${before - after} h × ${money(R.hourly)} = ${money(value)}</span></dd>
            <dt>${cur.name} plan</dt><dd class="num">−${money(cur.price)}</dd>
            <dt>Value left over</dt><dd><b class="num">${net >= 0 ? "" : "−"}${money(Math.abs(net))}</b> a month</dd>
          </dl>
        </section>
      </div>
      <section class="stack" aria-labelledby="tiers-h">
        <div class="row-wrap between"><h2 id="tiers-h">Compare plans</h2><p class="small muted">Changes take effect on your renewal date.</p></div>
        <div class="tiers">${EF.PLANS.map(tierCard).join("")}</div>
      </section>
      <section class="card" aria-labelledby="inv-h">
        <div class="card-head"><h2 id="inv-h">Invoices</h2><span class="tag sim">Simulated</span></div>
        <div class="table-wrap"><table class="table invoices"><thead><tr><th scope="col" class="c-date">Date</th><th scope="col" class="c-desc">Description</th><th scope="col" class="r">Total</th><th scope="col" class="c-status">Status</th><th scope="col" class="c-act"><span class="act-label">Actions</span></th></tr></thead>
        <tbody>${b.invoices.map((v) => `<tr><td class="num nowrap c-date">${date(v.d)}</td><td class="c-desc">${EF.plan(v.plan).name} plan · ${monthOf(v.d)}<span class="small muted sm-date">${date(v.d)} · Paid</span></td><td class="num r strong">${money(v.amt)}</td><td class="c-status"><span class="status ready">Paid</span></td><td class="c-act"><button type="button" class="btn btn-ghost btn-sm dl" data-act="pdf" data-d="${v.d}" aria-label="Download PDF, ${monthOf(v.d)} invoice">${icon("download", "icon-sm")}<span class="dl-label">Download PDF</span></button></td></tr>`).join("") || `<tr><td colspan="5" class="muted small">No invoices yet.</td></tr>`}</tbody></table></div>
      </section>
    </div>`;
  }
  route(/^#\/g\/plan$/, () => ({
    role: "g", page: "plan", title: "Plan and billing", tip: "plan", html: planView(),
    actions: {
      pickplan: (el) => { pending = el.dataset.id; rerender(`[data-act=confirmplan][data-id=${pending}]`); },
      cancelplan: () => { const id = pending; pending = null; rerender(`[data-act=pickplan][data-id=${id}]`); },
      confirmplan: (el) => {
        const snap = EF.store.snapshot(), id = el.dataset.id; pending = null; EF.store.schedulePlan(id);
        toast(`Switch to ${EF.plan(id).name} scheduled for ${date(st().billing.renews)}.`, () => EF.store.undo(snap));
      },
      pdf: (el) => {
        const v = st().billing.invoices.find((x) => x.d === el.dataset.d), [y, m] = v.d.split("-").map(Number);
        const last = new Date(y, m, 0).getDate(), ym = v.d.slice(0, 7), name = `RokSponsor-invoice-${ym}.pdf`;
        EF.pdf.download(name, EF.pdf.invoice({
          number: `RS-${ym}-001`, issued: date(v.d), paidOn: date(v.d), plan: EF.plan(v.plan).name, amount: "$" + v.amt.toFixed(2),
          period: `${date(v.d)} - ${date(`${ym}-${String(last).padStart(2, "0")}`)}`, billedTo: [st().sponsor.name, st().me.name || "Partnerships team"],
        }));
        toast(`Downloaded ${name}. It’s marked as a sample.`);
      },
      keepplan: () => { const snap = EF.store.snapshot(); EF.store.schedulePlan(st().billing.plan); toast(`You’ll stay on ${EF.plan(st().billing.plan).name}.`, () => EF.store.undo(snap)); },
    },
  }));
})();

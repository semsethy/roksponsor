/* Org-credits: FlowCredits for organizers. Balance, packs (with bonus credits), a simulated checkout, the history,
   and how credits work. Sending a request costs PRICING.credits.perRequest; unopened requests are refunded.
   ?back=<hash> returns to where the organizer came from (e.g. Review and send) after buying. */
import * as api from "../api/index.js";
import { esc, int, fmtTs } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { infoNote, demoTag } from "../ui/components.js";
import { dialog, toast } from "../ui/overlay.js";
import { fmtMoney } from "../lib/format.js";
import { PRICING, CURRENCY } from "../config.js";

export default async function orgCredits({ query, session, rerender, go }) {
  const w = await api.getWallet();
  const C = PRICING.credits;
  const cur = session.user.currency || CURRENCY.default;
  const back = query.get("back");
  const safeBack = back && back.startsWith("#/") ? back : null;
  const best = C.packs.reduce((a, p) => ((p.fc + p.bonus) / p.price > (a.fc + a.bonus) / a.price ? p : a), C.packs[0]);

  return {
    title: "Credits",
    html: `
    <main class="page">
      ${safeBack ? `<a class="back" href="${esc(safeBack)}">← Back to your request</a>` : ""}
      <div class="page-head"><h1 class="h1">Credits</h1><p class="lead">You pay only to send a request: ${C.perRequest} FlowCredits (FC) each. Finding sponsors, AI help and talking to sponsors are free.</p></div>
      <div class="cols">
        <div class="col-main">
          <section class="panel balance-card">
            <span class="stack gap-4"><span class="muted small">Your balance</span><b class="big-num">${int(w.fc)} FC</b><span class="muted">${w.requestsLeft ? `Enough for ${w.requestsLeft} request${w.requestsLeft === 1 ? "" : "s"}` : `Not enough to send a request (${C.perRequest} FC)`}</span></span>
            ${icon("wallet", 40, "green")}
          </section>
          ${safeBack && w.fc >= C.perRequest ? `<p class="next-box">${icon("check", 20)}<span>You have enough to send it. <a href="${esc(safeBack)}">Go back to your request →</a></span></p>` : ""}
          <section class="panel">
            <div class="stack gap-6"><h2 class="h2">Top up</h2><p class="muted">Bigger packs come with bonus credits. Credits don't expire.</p></div>
            <div class="pack-grid">${C.packs.map((p) => `
              <button type="button" class="pack ${p.id === best.id ? "best" : ""}" data-pack="${p.id}">
                ${p.id === best.id ? `<span class="pack-flag">Best value</span>` : ""}
                <b class="pack-fc">${int(p.fc)} FC</b>
                ${p.bonus ? `<span class="pack-bonus">+${int(p.bonus)} bonus</span>` : `<span class="pack-bonus none">No bonus</span>`}
                <span class="muted small">${Math.floor((p.fc + p.bonus) / C.perRequest)} requests</span>
                <span class="pack-price">${fmtMoney(p.price, cur)}</span>
              </button>`).join("")}</div>
            <span class="row gap-8">${demoTag()}<span class="muted xs">Payment is simulated in this demo. No card details are asked for or stored.</span></span>
          </section>
          <section class="panel">
            <h2 class="h2">History</h2>
            ${w.ledger.length ? `<div class="table-wrap"><table class="ledger"><thead><tr><th scope="col">When</th><th scope="col">What</th><th scope="col" class="num">FC</th><th scope="col" class="num">Balance</th></tr></thead><tbody>
              ${w.ledger.map((l) => `<tr><td class="muted small">${fmtTs(l.at)}</td><td>${esc(l.text)}</td><td class="num ${l.n > 0 ? "pos" : "neg"}">${l.n > 0 ? "+" : ""}${int(l.n)}</td><td class="num">${int(l.bal)}</td></tr>`).join("")}
            </tbody></table></div>` : `<p class="muted">Nothing yet.</p>`}
          </section>
        </div>
        <aside class="col-side">
          <div class="panel panel-sm">
            <b class="h4" style="margin:0">How credits work</b>
            <ul class="checklist">
              <li>${icon("check", 18, "ic-ok")}<span>${C.welcome} free FC when you sign up: ${Math.floor(C.welcome / C.perRequest)} requests.</span></li>
              <li>${icon("check", 18, "ic-ok")}<span>${C.perRequest} FC to send one request to one sponsor.</span></li>
              <li>${icon("check", 18, "ic-ok")}<span>If the sponsor doesn't open it within ${C.unopenedRefundDays} days, the ${C.perRequest} FC come back by themselves.</span></li>
              <li>${icon("info", 18, "ic-q")}<span>Credits pay for sending, not for a yes. Sponsors decide on fit.</span></li>
            </ul>
          </div>
          ${infoNote("1 FC = " + fmtMoney(C.fcPriceUsd, cur).replace(/\.00$/, ""), `Roughly. Bonus credits make bigger packs cheaper per request.`)}
        </aside>
      </div>
    </main>`,
    mount(root) {
      root.addEventListener("click", (e) => {
        const b = e.target.closest("[data-pack]");
        if (!b) return;
        const p = C.packs.find((x) => x.id === b.dataset.pack);
        const { el, close } = dialog("Confirm your top-up", `
          <div class="agree-card"><b>${int(p.fc)} FC${p.bonus ? ` + ${int(p.bonus)} bonus` : ""}</b><span class="muted small">${Math.floor((p.fc + p.bonus) / C.perRequest)} requests · ${fmtMoney(p.price, cur)}</span></div>
          <p class="muted small">Your balance becomes ${int(w.fc + p.fc + p.bonus)} FC.</p>
          <span class="row gap-8">${demoTag()}<span class="muted xs">Payment is simulated: no money moves and no card is asked for.</span></span>
          <div class="dlg-actions"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-green" data-ok>Pay ${fmtMoney(p.price, cur)} (simulated)</button></div>`);
        el.querySelector("[data-ok]").onclick = async (ev) => {
          ev.currentTarget.disabled = true; ev.currentTarget.innerHTML = `<span class="spinner"></span>Paying…`;
          await api.buyPack(p.id); close();
          toast(`Added ${int(p.fc + p.bonus)} FC.`);
          if (safeBack) go(safeBack); else rerender();
        };
      });
    },
  };
}

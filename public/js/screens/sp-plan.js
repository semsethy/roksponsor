/* Sp-plan: Plan and billing for sponsors. The current plan, "Does it pay for itself?" (time saved screening
   requests against the plan price), the plans to compare (a switch is scheduled for the renewal date, with undo),
   and past invoices. Payment is simulated; limits are shown, not enforced, in this prototype. */
import * as api from "../api/index.js";
import { esc, int, fmtDay, fmtTs } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { demoTag, infoNote } from "../ui/components.js";
import { toast } from "../ui/overlay.js";
import { fmtMoney } from "../lib/format.js";
import { PRICING, CURRENCY } from "../config.js";

export default async function spPlan({ session, rerender }) {
  const b = await api.getBilling();
  const cur = session.user.currency || CURRENCY.default;
  const M = (usd) => fmtMoney(usd, cur);
  const S = PRICING.reviewSample;
  const hoursBefore = (S.proposals * S.minutesBefore) / 60, hoursAfter = (S.proposals * S.minutesAfter) / 60;
  const saved = (hoursBefore - hoursAfter) * S.hourly;
  const price = b.current.price;
  const max = Math.max(hoursBefore * S.hourly, 1);
  const vbar = (label, usd, cls) => `<div class="vbar-row"><span class="small">${label}</span><div class="bar ${cls}"><span style="width:${Math.round((usd / max) * 100)}%"></span></div><b class="small">${M(usd)}</b></div>`;

  return {
    title: "Plan and billing",
    html: `
    <main class="page">
      <div class="page-head"><h1 class="h1">Plan and billing</h1><p class="lead">Receiving requests is included in every plan. Paid plans add AI that drafts your listing and scores each request, and tools for your team.</p></div>
      <div class="cols">
        <div class="col-main">
          <section class="panel plan-current">
            <div class="row between wrap gap-8">
              <span class="stack gap-4"><span class="muted small">Your plan</span><b class="h2" style="margin:0">${esc(b.current.name)}</b><span class="muted">${price ? `${M(price)} a month · renews ${fmtDay(b.renews)}` : "Free"}</span></span>
              <span class="stack gap-4" style="text-align:right"><span class="muted small">This month</span><b class="h3" style="margin:0">${int(b.screened)} request${b.screened === 1 ? "" : "s"}</b><span class="muted small">screened</span></span>
            </div>
            ${b.upcoming ? `<p class="next-box grey">${icon("calendar", 20)}<span>Switching to <b>${esc(b.upcoming.name)}</b> on ${fmtDay(b.renews)}. <button type="button" class="link-btn" data-action="cancel-switch">Keep ${esc(b.current.name)}</button></span></p>` : ""}
          </section>
          <section class="panel">
            <div class="stack gap-6"><h2 class="h2">Does it pay for itself?</h2><p class="muted">Example: ${S.proposals} proposals a month. Reading each one by hand takes about ${S.minutesBefore} minutes; with rule checks and an AI summary, about ${S.minutesAfter}. Staff time at ${M(S.hourly)} an hour.</p></div>
            ${vbar(`By hand · ${int(hoursBefore)} h`, hoursBefore * S.hourly, "grey")}
            ${vbar(`With RokSponsor · ${int(hoursAfter)} h`, hoursAfter * S.hourly, "")}
            <p class="small"><b>${M(saved)} of time saved a month</b>${price ? `, against ${M(price)} for ${esc(b.current.name)}.` : "."} Your numbers will differ; this is a worked example, not a promise.</p>
          </section>
          <section class="stack gap-14">
            <h2 class="h2">Compare plans</h2>
            <div class="plan-grid">${PRICING.plans.map((p) => {
              const isCur = p.id === b.plan, isNext = p.id === b.next;
              return `<div class="plan-card ${p.recommended ? "rec" : ""} ${isCur ? "cur" : ""}">
                ${p.recommended ? `<span class="pack-flag">Recommended</span>` : ""}
                <b class="h3" style="margin:0">${esc(p.name)}</b>
                <span class="plan-price">${p.price ? `${p.from ? "From " : ""}${M(p.price)}<span class="muted small"> / month</span>` : "Free"}</span>
                <span class="muted small">${esc(p.who)}</span>
                <ul class="plan-feat">${p.features.map((f) => `<li>${icon("check", 14, "ic-ok")}<span>${esc(f)}</span></li>`).join("")}</ul>
                ${isCur ? `<span class="btn btn-ghost btn-block" aria-disabled="true">Your plan</span>` : isNext ? `<button type="button" class="btn btn-ghost btn-block" data-action="cancel-switch">Scheduled · cancel</button>` : p.id === "enterprise" ? `<button type="button" class="btn btn-ghost btn-block" data-plan="${p.id}">Talk to us</button>` : `<button type="button" class="btn ${p.recommended ? "btn-dark" : "btn-ghost"} btn-block" data-plan="${p.id}">Switch to ${esc(p.name)}</button>`}
              </div>`;
            }).join("")}</div>
            <span class="row gap-8">${demoTag()}<span class="muted xs">Payment is simulated. A switch starts on your renewal date; until then nothing changes.</span></span>
          </section>
          <section class="panel">
            <h2 class="h2">Invoices</h2>
            ${b.invoices.length ? `<div class="table-wrap"><table class="ledger"><thead><tr><th scope="col">Date</th><th scope="col">Plan</th><th scope="col" class="num">Amount</th><th scope="col">Status</th></tr></thead><tbody>
              ${b.invoices.map((i) => `<tr><td>${typeof i.at === "number" ? fmtTs(i.at) : fmtDay(i.at)}</td><td>${esc(PRICING.plans.find((p) => p.id === i.plan)?.name || i.plan)}</td><td class="num">${M(i.amount)}</td><td><span class="pill-sm fit-strong">Paid</span></td></tr>`).join("")}
            </tbody></table></div>` : `<p class="muted">No invoices. You're on the free plan.</p>`}
          </section>
        </div>
        <aside class="col-side">
          ${infoNote("Organizers pay per request", `Organizers spend ${PRICING.credits.perRequest} credits to send you a request, so what reaches you is considered. You never pay to receive or answer one.`, "green")}
          ${infoNote("Cancel any time", "Switch down to Explorer and it starts at your next renewal. Your listing and history stay.")}
        </aside>
      </div>
    </main>`,
    mount(root) {
      root.addEventListener("click", async (e) => {
        const p = e.target.closest("[data-plan]"), a = e.target.closest("[data-action]");
        if (p) {
          const plan = PRICING.plans.find((x) => x.id === p.dataset.plan);
          if (plan.id === "enterprise") { toast("We'd set up Enterprise with you directly. In the demo, pick another plan."); return; }
          const before = b.next;
          await api.schedulePlan(plan.id);
          toast(`Switching to ${esc(plan.name)} on ${fmtDay(b.renews)}.`, { undo: async () => { await api.schedulePlan(before || b.plan); rerender(); } });
          rerender();
        }
        if (a && a.dataset.action === "cancel-switch") { await api.schedulePlan(b.plan); toast(`You'll stay on ${esc(b.current.name)}.`); rerender(); }
      });
    },
  };
}

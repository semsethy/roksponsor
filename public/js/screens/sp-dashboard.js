/* Sp-dashboard: the sponsor's home and workspace. Company header, a "Set up" checklist until the listing is live,
   the pipeline (To decide → Talking → On-going → Closed), "Your move", budget bars (cash and in kind, used by agreed
   deals), the plan and the team, and the Telegram desk card. The desk connects the company's staff group to the RokSponsor bot with a
   t.me/<bot>?startgroup=<token> link. Three states: not connected → waiting → connected. */
import * as api from "../api/index.js";
import { matchesPanel, bindAgents } from "../ui/agents.js";
import { esc, attr, fmtDay, ago, copyText, fmtShort, int } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { infoNote, demoTag } from "../ui/components.js";
import { toast, dialog } from "../ui/overlay.js";
import { TELEGRAM, CURRENCY } from "../config.js";
import { fmtMoney, toUsd } from "../lib/format.js";

function deskCard(org, link) {
  const d = org.desk || { status: "none" };
  if (d.status === "connected") return `
    <div class="panel tg-desk ok">
      <div class="row between wrap"><span class="row gap-12"><span class="tg-ic">${icon("telegram", 22)}</span><span class="stack gap-4"><h2 class="h3">Telegram desk</h2><span class="tg-ok">${icon("check", 16)} Desk connected · ${esc(d.groupName)}</span></span></span><button type="button" class="btn btn-ghost btn-sm" data-action="desk-off">Disconnect</button></div>
      <p class="small">When you press “I'm interested”, the RokSponsor bot opens a topic for that request in this group and adds the organizer, so your whole team sees the conversation. New requests and reports are posted here too.</p>
      <span class="muted xs">Connected ${d.connectedAt ? ago(d.connectedAt) : ""}. Anyone in the group can reply to organizers.</span>
    </div>`;
  if (d.status === "waiting") return `
    <div class="panel tg-desk">
      <div class="row gap-12"><span class="tg-ic">${icon("telegram", 22)}</span><span class="stack gap-4"><h2 class="h3">Telegram desk</h2><span class="muted small"><span class="spinner"></span> Waiting for the bot to join your group…</span></span></div>
      <p class="small">Pick your staff group in Telegram and add <b>@${esc(TELEGRAM.botUsername)}</b>. This page updates by itself once it has joined.</p>
      <div class="row wrap gap-8"><a class="btn btn-tg" href="${attr(link || "#")}" target="_blank" rel="noopener" ${link ? "" : 'data-action="desk-start"'}>${icon("telegram", 18)}Open Telegram again</a><button type="button" class="btn btn-ghost" data-action="desk-copy">${icon("copy", 16)}Copy link</button><button type="button" class="btn btn-link" data-action="desk-off">Cancel</button></div>
      <div class="demo-only"><span class="row gap-8">${demoTag()}<span class="muted xs">There's no bot in this demo yet.</span></span><button type="button" class="btn btn-ghost btn-sm demo-btn" data-action="desk-sim">Pretend the bot joined “${esc(org.name)} · Event partnerships”</button></div>
    </div>`;
  return `
    <div class="panel tg-desk">
      <div class="row gap-12"><span class="tg-ic">${icon("telegram", 22)}</span><span class="stack gap-4"><h2 class="h3">Telegram desk</h2><span class="muted small">Not connected</span></span></div>
      <p class="small">Answer organizers together from your team's Telegram group. When you're interested in a request, the bot opens a topic for it in the group and adds the organizer.</p>
      <ol class="num-list small"><li>Press the button. Telegram opens.</li><li>Pick your staff group (or make one) and add the RokSponsor bot.</li><li>Done. This card shows “Desk connected”.</li></ol>
      <button type="button" class="btn btn-tg" style="align-self:flex-start" data-action="desk-start">${icon("telegram", 18)}Connect a Telegram group</button>
      <span class="muted xs">Without a desk, “I'm interested” opens a private chat with the organizer from your own Telegram.</span>
    </div>`;
}

let deskLink = null;

export default async function spDashboard({ session, rerender }) {
  const org = session.org;
  const cur = session.user.currency || CURRENCY.default;
  const M = (usd) => fmtMoney(usd, cur);
  const [reqs, listing, budget, billing, matches] = await Promise.all([api.listMyRequests(), api.getMyListing(), api.getBudget(), api.getBilling(), api.listSuggestions().catch(() => [])]);
  const by = (...st) => reqs.filter((r) => st.includes(r.status));
  const stages = [
    ["To decide", by("sent", "opened"), "#/inbox?tab=decide", "Decide: interested or not a fit"],
    ["Talking", by("talking"), "#/inbox?tab=talking", "Agree the details on Telegram"],
    ["On-going", by("agreed"), "#/inbox?tab=ongoing", "Send what you agreed; wait for the report"],
    ["Closed", by("done", "not_a_fit", "withdrawn"), "#/inbox?tab=closed", "Done, not a fit, or withdrawn"],
  ];
  const moves = [
    ...by("sent").map((r) => ({ r, text: `New request from ${r.organizer.name}`, href: `#/inbox/${r.id}`, cta: "Decide" })),
    ...by("opened").map((r) => ({ r, text: `You opened this ${ago((r.history.slice().reverse().find((h) => h.to === "opened") || {}).at)}; ${r.organizer.name} is waiting`, href: `#/inbox/${r.id}`, cta: "Decide" })),
    ...by("talking").map((r) => ({ r, text: `Talking with ${r.organizer.name}. Agreed? Press “We've agreed”.`, href: `#/inbox/${r.id}`, cta: "Open" })),
  ].slice(0, 5);
  const setup = [
    ["Company profile", !!(org.about || org.kindLabel), "edit"],
    ["Listing drafted", !!listing, "#/my-listing"],
    ["Listing published", !!listing?.published, "#/my-listing"],
    ["Telegram desk (optional)", org.desk?.status === "connected", "#desk"],
  ];
  const bar = (label, used, total) => { const pct = total ? Math.min(100, Math.round((used / total) * 100)) : 0; return `<div class="budget-row"><div class="row between gap-8"><b class="small">${label}</b><span class="muted small">${M(used)} of ${M(total)} used</span></div><div class="bar ${pct >= 90 ? "hot" : ""}" role="progressbar" aria-label="${attr(label)} used" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></div><span class="muted xs">${M(Math.max(0, total - used))} left</span></div>`; };
  const team = org.team?.length ? org.team : [{ name: session.user.name, role: "Admin", mark: session.user.name.split(" ").map((w) => w[0]).join("").slice(0, 2) }];

  return {
    title: org.name,
    html: `
    <main class="page">
      <section class="panel dash-head">
        <div class="row wrap gap-14">
          <span class="logo logo-lg" style="background:${esc(org.color)}">${esc(org.mark)}</span>
          <span class="stack gap-4 grow"><h1 class="h1 sm">${esc(org.name)}</h1><span class="muted">${esc([org.size && `${org.size} sponsor`, org.kindLabel, org.city].filter(Boolean).join(" · "))}${org.replyDays ? ` · usually replies in ${org.replyDays} days` : ""}</span></span>
          <span class="row wrap gap-8"><button type="button" class="btn btn-ghost" data-action="edit">Edit company</button><a class="btn btn-dark" href="#/my-listing">${listing ? "Edit my listing" : "Set up my listing"}</a></span>
        </div>
        <div class="pipe-strip" aria-label="Your requests by stage">${stages.map(([k, list, href, hint]) => `<a class="pipe-seg ${list.length && k === "To decide" ? "hot" : ""}" href="${href}"><b>${list.length}</b><span class="stack gap-2"><span class="small strong">${k}</span><span class="muted xs">${hint}</span></span></a>`).join("")}</div>
      </section>
      ${setup.every((x) => x[1] || /optional/.test(x[0])) ? "" : `<section class="panel setup-card"><div class="stack gap-4"><h2 class="h3">Set up your workspace</h2><span class="muted small">Organizers can find you once your listing is published. Upload your sponsorship policy and AI fills the listing for you.</span></div>
        <ol class="setup-list">${setup.map(([k, ok, href]) => `<li class="${ok ? "ok" : ""}">${icon(ok ? "check" : "info", 16, ok ? "ic-ok" : "ic-q")}<span>${k}</span>${ok ? "" : href === "edit" ? `<button type="button" class="link-btn" data-action="edit">Add →</button>` : `<a class="link-btn" href="${href}">${href === "#desk" ? "Connect" : "Go"} →</a>`}</li>`).join("")}</ol></section>`}
      ${matchesPanel(matches, { role: "sponsor" })}
      <div class="cols">
        <div class="col-main">
          <section class="panel">
            <div class="row between wrap gap-8"><h2 class="h3">Your move</h2><a class="btn btn-link btn-sm" href="#/inbox">All requests →</a></div>
            ${moves.length ? `<div class="stack">${moves.map((m) => `<a class="move-row" href="${m.href}"><img class="thumb-sm" src="${esc(m.r.event.cover)}" alt=""><span class="grow stack gap-2"><b>${esc(m.r.event.name)}</b><span class="muted small">${esc(m.text)} · ${fmtShort(m.r.event.start, m.r.event.end)} · ${int(m.r.event.guests)} guests</span></span><span class="btn btn-ghost btn-sm">${m.cta}</span></a>`).join("")}</div>` : `<p class="muted">Nothing needs you right now. ${listing?.published ? "New requests land here first." : "Publish your listing so organizers can find you."}</p>`}
          </section>
          <div id="desk">${deskCard(org, deskLink)}</div>
        </div>
        <aside class="col-side">
          <section class="panel panel-sm" id="budget">
            <div class="row between wrap gap-8"><span class="stack gap-2"><h2 class="h3">Sponsorship budget</h2><span class="muted small">${esc(budget.period || "Not set yet")} · agreed deals count against it</span></span><button type="button" class="btn btn-ghost btn-sm" data-action="budget">${budget.total ? "Edit budget" : "Set budget"}</button></div>
            ${budget.total ? `${bar("In kind", budget.usedInkind, budget.inkind)}${bar("Cash", budget.usedCash, budget.cash)}` : `<p class="muted small">Add how much you can give this period, in cash and in kind. Agreed deals fill the bars, so you can see what's left before saying yes.</p>`}
          </section>
          <div class="panel panel-sm">
            <a class="row between gap-8 plan-line" href="#/plan"><span class="stack gap-2"><b>${esc(billing.current.name)} plan</b><span class="muted xs">${billing.current.price ? `${M(billing.current.price)}/month · renews ${fmtDay(billing.renews)}` : "Free"}${billing.upcoming ? ` · switching to ${esc(billing.upcoming.name)}` : ""}</span></span><span class="link-btn small">Manage →</span></a>
            <div class="hr"></div>
            <div class="row between"><h2 class="h3">Team</h2><button type="button" class="btn btn-link btn-sm" data-action="invite">+ Invite</button></div>
            ${team.map((m) => `<div class="person"><span class="logo logo-md round" style="background:${esc(org.color)}">${esc(m.mark)}</span><span><b>${esc(m.name)}</b><span class="muted small">${esc(m.role)}</span></span></div>`).join("")}
          
          </div>
        </aside>
      </div>
    </main>`,
    mount(root) {
      bindAgents(root, rerender);
      root.addEventListener("click", async (e) => {
        const a = e.target.closest("[data-action]");
        if (!a) return;
        const act = a.dataset.action;
        if (act === "desk-start") {
          e.preventDefault();
          const { url } = await api.createTelegramLink("desk");
          deskLink = url;
          window.open(url, "_blank", "noopener");
          rerender();
        }
        if (act === "desk-copy") { if (!deskLink) deskLink = (await api.createTelegramLink("desk")).url; toast((await copyText(deskLink)) ? "Link copied. Send it to whoever manages your Telegram group." : esc(deskLink)); }
        if (act === "desk-sim") { await api.demoSimulateBot("desk"); deskLink = null; toast("Desk connected (demo). New requests will open topics in your group."); rerender(); }
        if (act === "desk-off") { await api.cancelDesk(); deskLink = null; toast("Telegram desk disconnected."); rerender(); }
        if (act === "budget") {
          const { el, close } = dialog("Sponsorship budget", `
            <p class="muted small">What you can give this period. Agreed deals are counted against it automatically.</p>
            <label class="mini-label">Period<input class="input" name="period" value="${attr(budget.period || "Jan–Mar 2027")}" placeholder="e.g. Jan–Mar 2027"></label>
            <div class="grid-2"><label class="mini-label">In kind (${cur})<input class="input" name="inkind" inputmode="numeric" value="${attr(cur === "KHR" ? Math.round(budget.inkind * CURRENCY.khrPerUsd) : budget.inkind || "")}"></label><label class="mini-label">Cash (${cur})<input class="input" name="cash" inputmode="numeric" value="${attr(cur === "KHR" ? Math.round(budget.cash * CURRENCY.khrPerUsd) : budget.cash || "")}"></label></div>
            <div class="dlg-actions"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-dark" data-ok>Save</button></div>`);
          el.querySelector("[data-ok]").onclick = async () => {
            try { await api.setBudget({ period: el.querySelector("[name=period]").value, cash: toUsd(el.querySelector("[name=cash]").value, cur), inkind: toUsd(el.querySelector("[name=inkind]").value, cur) }); close(); toast("Budget saved."); rerender(); }
            catch (ex) { toast(esc(ex.userMessage || ex.message)); }
          };
        }
        if (act === "invite") toast("Team invites come with the real accounts. In the demo, use Switch account.");
        if (act === "edit") {
          const { el, close } = dialog("Edit company", `
            <label class="mini-label">Company name<input class="input" name="name" value="${attr(org.name)}"></label>
            <label class="mini-label">What you do<input class="input" name="kindLabel" value="${attr(org.kindLabel || "")}" placeholder="e.g. Rides and delivery"></label>
            <div class="grid-2"><label class="mini-label">City<input class="input" name="city" value="${attr(org.city || "")}"></label><label class="mini-label">Size<select class="input" name="size">${["Small", "Medium", "Large"].map((s) => `<option ${org.size === s ? "selected" : ""}>${s}</option>`).join("")}</select></label></div>
            <label class="mini-label">About<textarea class="textarea" name="about" rows="3">${esc(org.about || "")}</textarea></label>
            <div class="dlg-actions"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-dark" data-ok>Save</button></div>`);
          el.querySelector("[data-ok]").onclick = async () => {
            const patch = {}; el.querySelectorAll("[name]").forEach((i) => (patch[i.name] = i.value.trim()));
            if (!patch.name) return;
            await api.updateMyOrg(patch); close(); toast("Saved."); rerender();
          };
        }
      });
    },
  };
}

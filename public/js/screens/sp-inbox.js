/* Sp-inbox: requests sorted by fit, tabs To decide / Talking / On-going (agreed, until the report) / Closed. Requests that miss a requirement
   are listed last and marked, never rejected automatically. */
import * as api from "../api/index.js";
import * as ai from "../ai-client.js";
import { esc, ago, money, int, fmtShort } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { empty, statusPill, fitPill } from "../ui/components.js";
import { fmtMoney } from "../lib/format.js";
import { CURRENCY } from "../config.js";
import { ongoingTab } from "./ongoing.js";

let tab = "decide";
const TABS = [["decide", "To decide", ["sent", "opened"]], ["talking", "Talking", ["talking"]], ["ongoing", "On-going", ["agreed"]], ["closed", "Closed", ["done", "not_a_fit", "withdrawn"]]];

export default async function spInbox({ session, query, go }) {
  if (query.get("tab") && TABS.some((t) => t[0] === query.get("tab"))) tab = query.get("tab");
  const cur = session.user.currency || CURRENCY.default;
  const [reqs, listing] = await Promise.all([api.listMyRequests(), api.getMyListing()]);
  if (!listing) { go("#/my-listing"); return null; }
  const counts = Object.fromEntries(TABS.map(([id, , st]) => [id, reqs.filter((r) => st.includes(r.status)).length]));
  const toDecide = counts.decide;

  return {
    title: "Requests",
    html: `
    <main class="page page-narrow">
      <div class="page-head-row">
        <div class="page-head"><h1 class="h1">Requests</h1><p class="lead">${toDecide ? `${toDecide} to decide, best fit with your listing first.` : "Nothing to decide right now."} Each one has an AI summary, and organizers are told when you open it.</p></div>
        <a class="btn btn-ghost" href="#/my-listing">Edit my listing</a>
      </div>
      ${!listing.published ? `<p class="next-box warn">${icon("alert", 20)}<span>Your listing isn't published, so organizers can't find you. <a href="#/my-listing">Finish and publish it</a>.</span></p>` : ""}
      <div class="seg" role="tablist" aria-label="Request groups">${TABS.map(([id, label]) => `<button type="button" role="tab" data-tab="${id}" aria-selected="${tab === id}">${label}<span class="n">${counts[id]}</span></button>`).join("")}</div>
      <div id="list"></div>
      <p class="muted small">Requests that miss a requirement are listed last and marked, never rejected automatically. Closed holds the ones you said aren't a fit and the ones that are done.</p>
    </main>`,
    async mount(root) {
      const scores = Object.fromEntries(reqs.filter((r) => r.screening).map((r) => [r.id, r.screening]));   // screened by the backend when it arrived
      const paint = () => {
        if (tab === "ongoing") { root.querySelector("#list").innerHTML = `<div class="stack gap-14">${ongoingTab(reqs, { sponsor: true, cur })}</div>`; return; }
        const st = TABS.find((t) => t[0] === tab)[2];
        let list = reqs.filter((r) => st.includes(r.status));
        const misses = (r) => r.eval.misses.filter((m) => !m.warn).length;
        list.sort((a, b) => (misses(a) > 0) - (misses(b) > 0) || (scores[b.id]?.total ?? 0) - (scores[a.id]?.total ?? 0) || b.createdAt - a.createdAt);
        root.querySelector("#list").innerHTML = list.length ? `<div class="stack gap-10">${list.map((r) => {
          const sc = scores[r.id], m = misses(r), isNew = r.status === "sent";
          return `<a class="inbox-row ${isNew ? "new" : ""}" href="#/inbox/${r.id}">
            <img class="thumb" src="${esc(r.event.cover)}" alt="">
            <span class="main"><span class="row gap-8">${isNew ? '<span class="new-dot" aria-label="New"></span>' : ""}<b>${esc(r.event.name)}</b></span><span class="muted small">${esc(r.organizer.name)} · ${fmtShort(r.event.start, r.event.end)} · ${esc(r.event.city)} · ${int(r.event.guests)} guests</span></span>
            <span class="ask"><span class="muted xs">Asks for</span><b>${fmtMoney(r.total, cur)}</b>${r.tiers.length > 1 ? `<span class="muted xs">${r.tiers.length} tiers</span>` : ""}</span>
            <span class="fit">${m ? `<span class="pill-sm fit-partial">Misses ${m} requirement${m > 1 ? "s" : ""}</span>` : sc ? `${fitPill(sc.band)}<span class="muted xs">${sc.total}/100</span>` : `<span class="spinner"></span>`}<span class="muted xs">${tab === "decide" ? `sent ${ago(r.createdAt)}` : ""}</span></span>
            ${tab === "decide" ? `<span class="btn btn-ghost btn-sm">Open</span>` : statusPill(r.status)}
          </a>`;
        }).join("")}</div>` : `<div class="panel">${empty(tab === "decide" ? "No requests to decide" : "Nothing here yet", tab === "decide" ? "New requests from organizers arrive here, checked against your listing. You can also find events and invite them." : "Requests move here as you talk, agree and close them.", tab === "decide" ? `<a class="btn btn-dark" href="#/find-events">Find events</a>` : "", "telegram")}</div>`;
      };
      root.addEventListener("click", (e) => { const t = e.target.closest("[data-tab]"); if (t) { tab = t.dataset.tab; root.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab))); paint(); } });
      paint();
      await Promise.all(reqs.filter((r) => ["sent", "opened", "talking", "agreed"].includes(r.status)).map(async (r) => { try { scores[r.id] = (await ai.scoreRequest(r.id)).data; } catch { /* the row shows without a score */ } }));
      if (root.isConnected) paint();
    },
  };
}

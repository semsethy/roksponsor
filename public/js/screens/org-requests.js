/* Org-requests: My requests in tabs. Your turn (talking) · Waiting (sent, opened) · On-going (agreed, until the
   report) · Drafts (saved, not sent) · Done. The open tab is kept in the address (?tab=). */
import * as api from "../api/index.js";
import { esc, ago, fmtMonth, int } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { logo, statusPill, empty } from "../ui/components.js";
import { toast } from "../ui/overlay.js";
import { fmtMoney } from "../lib/format.js";
import { PRICING, CURRENCY } from "../config.js";
import { atOf, spName } from "./_request-common.js";
import { ongoingTab } from "./ongoing.js";
import { followUpsPanel, bindAgents } from "../ui/agents.js";

const TABS = [
  ["turn", "Your turn", ["talking"], "Nothing needs you right now. When a sponsor messages you, the request shows up here."],
  ["waiting", "Waiting", ["sent", "opened"], "No requests waiting for a sponsor."],
  ["ongoing", "On-going", ["agreed"], ""],
  ["drafts", "Drafts", null, "No drafts. A request you start is saved here until you send it."],
  ["done", "Done", ["done", "not_a_fit", "withdrawn"], "Finished requests show up here."],
];

function nextLine(r) {
  const sp = spName(r);
  switch (r.status) {
    case "talking": return `${sp} messaged you on Telegram. Agree the details, then press “We've agreed”.`;
    case "opened": return `${sp} opened it ${ago(atOf(r, "opened"))}. They usually reply in ${r.sponsor.replyDays || 3} days.`;
    case "sent": return r.noReply ? `Not opened in ${PRICING.credits.unopenedRefundDays} days, so your ${r.paidFc || PRICING.credits.perRequest} FC came back. Try another sponsor.` : `Sent ${ago(r.createdAt)}. You'll be told when ${sp} opens it.`;
    case "done": return `Report sent ${r.report ? fmtMonth(r.report.sentAt) : ""}${r.report?.guests ? ` · ${int(r.report.guests)} guests` : ""}`;
    case "not_a_fit": return `${sp} said it's not a fit this time.`;
    case "withdrawn": return "You withdrew this request.";
    default: return "";
  }
}

export default async function orgRequests({ query, session, rerender, go }) {
  const [reqs, drafts, followUps] = await Promise.all([api.listMyRequests(), api.listMyDrafts(), api.listApprovals().catch(() => [])]);
  const cur = session.user.currency || CURRENCY.default;
  const lists = Object.fromEntries(TABS.map(([id, , st]) => [id, st ? reqs.filter((r) => st.includes(r.status)) : drafts]));
  let tab = query.get("tab");
  if (!TABS.some((t) => t[0] === tab)) tab = lists.turn.length ? "turn" : lists.waiting.length ? "waiting" : drafts.length ? "drafts" : "turn";

  const row = (r) => `
    <a class="list-row req-row" href="#/requests/${r.id}">
      ${logo(r.sponsor, "md")}
      <span class="main"><b>${esc(r.event.name)}</b><span class="muted small">${esc(r.sponsor.name)} · asks ${fmtMoney(r.total, cur)}${r.tiers.length > 1 ? ` · ${r.tiers.length} tiers` : ""} · sent ${ago(r.createdAt)}</span><span class="small next-line">${esc(nextLine(r))}</span></span>
      ${statusPill(r.status, { noReply: r.noReply })}
      ${icon("chevron-right", 20, "muted")}
    </a>`;
  const draftRow = (d) => `
    <div class="list-row req-row">
      ${logo(d.listing.org, "md")}
      <span class="main"><b>${esc(d.event.name)}</b><span class="muted small">To ${esc(d.listing.org.name)} · ${d.total ? fmtMoney(d.total, cur) : "nothing asked yet"} · ${(d.tiers || []).length} tier${(d.tiers || []).length === 1 ? "" : "s"}</span><span class="small next-line">${d.manualAt ? `Saved ${ago(d.manualAt)}` : `Saved automatically ${ago(d.savedAt)}`}. Not sent yet.</span></span>
      <span class="row gap-8 wrap"><button type="button" class="btn btn-ghost btn-sm" data-del="${esc(d.eventId)}|${esc(d.listingId)}">Delete</button><a class="btn btn-dark btn-sm" href="#/ask/${d.listingId}?event=${d.eventId}">Continue</a></span>
    </div>`;
  const list = lists[tab];
  const [, , , emptyText] = TABS.find((t) => t[0] === tab);

  return {
    title: "My requests",
    html: `
    <main class="page page-narrow">
      <div class="page-head-row">
        <div class="page-head"><h1 class="h1">My requests</h1><ol class="flow" aria-label="How a request moves"><li>Sent</li><li aria-hidden="true">→</li><li>Opened</li><li aria-hidden="true">→</li><li>Talking</li><li aria-hidden="true">→</li><li>Agreed</li><li aria-hidden="true">→</li><li>Done</li></ol></div>
        <a class="btn btn-dark" href="#/find">Find a sponsor</a>
      </div>
      ${followUpsPanel(followUps)}
      ${reqs.length || drafts.length ? `
      <div class="seg" role="tablist" aria-label="Request groups">${TABS.map(([id, label]) => `<a role="tab" href="#/requests?tab=${id}" aria-selected="${tab === id}">${label}<span class="n">${lists[id].length}</span></a>`).join("")}</div>
      ${tab === "ongoing" ? ongoingTab(reqs, { sponsor: false, cur }) : list.length ? `<div class="panel panel-flush">${(tab === "drafts" ? list.map(draftRow) : list.map(row)).join("")}</div>` : `<p class="muted">${emptyText}</p>`}`
      : `<div class="panel">${empty("No requests yet", `Find a sponsor that fits and AI writes the request for you. You start with ${PRICING.credits.welcome} free credits: that's ${Math.floor(PRICING.credits.welcome / PRICING.credits.perRequest)} requests.`, `<a class="btn btn-dark btn-lg" href="#/find">Find sponsors</a>`, "telegram")}</div>`}
    </main>`,
    mount(root) {
      bindAgents(root, rerender);
      root.addEventListener("click", async (e) => {
        const del = e.target.closest("[data-del]");
        if (!del) return;
        const [eventId, listingId] = del.dataset.del.split("|");
        const d = drafts.find((x) => x.eventId === eventId && x.listingId === listingId);
        await api.deleteDraft(eventId, listingId);
        toast("Draft deleted.", { undo: async () => { await api.saveRequestDraft(eventId, listingId, d); rerender(); } });
        rerender();
      });
    },
  };
}

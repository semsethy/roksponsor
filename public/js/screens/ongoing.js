/* On-going (a tab in My requests and Requests): agreed sponsorships from the handshake until the report.
   Two groups: Before the event (countdown, what to prepare) and Report due (event passed, no report yet). */
import { esc, ago, fmtShort, daysUntil, int } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { logo, empty } from "../ui/components.js";
import { fmtMoney } from "../lib/format.js";
import { mainTier, tierTotal } from "../lib/tiers.js";
import { CURRENCY } from "../config.js";
import { atOf, spName } from "./_request-common.js";

/* the On-going tab of My requests / Requests: agreed deals until the report, in two groups */
export function ongoingTab(all, { sponsor, cur = CURRENCY.default }) {
  const reqs = all.filter((r) => r.status === "agreed");
  const passed = (r) => { const d = daysUntil(r.event.end || r.event.start); return d != null && d < 0; };
  const before = reqs.filter((r) => r.status === "agreed" && !passed(r)).sort((a, b) => new Date(a.event.start) - new Date(b.event.start));
  const due = reqs.filter((r) => r.status === "agreed" && passed(r));
  const href = (r) => (sponsor ? `#/inbox/${r.id}` : `#/requests/${r.id}`);

  const card = (r, kind) => {
    const other = sponsor ? r.organizer : r.sponsor;
    const t = mainTier(r), d = daysUntil(r.event.start);
    const prep = sponsor
      ? `Send ${esc((t?.items || []).map((i) => (i.qty ? `${int(i.qty)} ${i.label.replace(/^GrabCar \/ GrabTuk /, "").toLowerCase()}` : i.label.toLowerCase())).join(", "))} before ${fmtShort(r.event.start)}.`
      : `Deliver ${esc((t?.returns || []).map((x) => x.label.toLowerCase()).join(", ") || "what you offered")}, and take a photo of each for the report.`;
    const line = kind === "before" ? `${d === 0 ? "Today" : `${d} day${d === 1 ? "" : "s"} to go`} · ${prep}`
      : kind === "due" ? (sponsor ? `The event is over. ${esc(r.organizer.name)} owes you a short report with photos.` : `The event is over. Send ${esc(spName(r))} the report to close it.`)
      : `Report ${r.report?.sentAt ? ago(r.report.sentAt) : "sent"}${r.report?.guests ? ` · ${int(r.report.guests)} guests came` : ""}.`;
    const action = kind === "due" && !sponsor ? `<a class="btn btn-dark btn-sm" href="${href(r)}">Send report</a>` : kind === "done" ? `<a class="btn btn-ghost btn-sm" href="${href(r)}">${sponsor ? "Read report" : "View"}</a>` : `<a class="btn btn-ghost btn-sm" href="${href(r)}">Open</a>`;
    return `<div class="list-row og-row">
      ${logo(other, "md")}
      <span class="main"><b>${esc(r.event.name)}</b><span class="muted small">${esc(other.name)} · ${esc(r.agreed?.tierName || t?.name || "")} · ${fmtMoney(r.agreed?.total ?? tierTotal(t), cur)} · agreed ${ago(atOf(r, "agreed"))}</span><span class="small next-line">${line}</span></span>
      ${action}
    </div>`;
  };
  const group = (title, hint, list, kind, emptyText) => `<section class="stack gap-10"><div class="row between wrap gap-8"><h2 class="h3">${title} <span class="count-pill">${list.length}</span></h2><span class="muted small">${hint}</span></div>${list.length ? `<div class="panel panel-flush">${list.map((r) => card(r, kind)).join("")}</div>` : `<p class="muted">${emptyText}</p>`}</section>`;

  if (!reqs.length) return `<div class="panel">${empty("Nothing agreed yet", sponsor ? "When you and an organizer press “We've agreed”, the deal shows here until the report arrives." : "When you and a sponsor press “We've agreed”, the deal shows here until you send the report.", "", "calendar")}</div>`;
  return `${group("Before the event", sponsor ? "Send what you agreed in time" : "Get ready", before, "before", "Nothing coming up.")}
    ${group("Report due", sponsor ? "Waiting for the organizer" : "Your turn", due, "due", "No reports due.")}`;
}
export const ongoingCount = (all) => all.filter((r) => r.status === "agreed").length;

/* the old #/ongoing address opens the tab */
export default async function ongoing({ session, go }) {
  go(session.user.role === "sponsor" ? "#/inbox?tab=ongoing" : "#/requests?tab=ongoing");
  return null;
}

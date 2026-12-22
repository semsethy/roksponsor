/* Sp-event: one event, seen by a sponsor. What it needs (★ = matches what you give), what sponsors get
   (★ = what you want back), "Against your listing" with evidence, why it fits (AI), and
   "Invite them to ask [sponsor]". Inviting never sends a request: the organizer still applies under your rules. */
import * as api from "../api/index.js";
import * as ai from "../ai-client.js";
import { esc, int, daysUntil, fmtRange } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { fitPill, empty, aiNote, statusPill, cover, demoTag } from "../ui/components.js";
import { toast } from "../ui/overlay.js";
import { evaluate } from "../lib/fit.js";

export default async function spEvent({ params, session, rerender }) {
  const [ev, listing, reqs, invites] = await Promise.all([api.getEvent(params.id), api.getMyListing(), api.listMyRequests(), api.listMyInvites()]);
  if (!ev || ev.past) return { title: "Event", html: `<main class="page page-narrow">${empty("Event not found", "It may have ended or been removed.", `<a class="btn btn-dark" href="#/find-events">All events</a>`, "calendar")}</main>` };
  const org = session.org, sp = org.short || org.name;
  const organizer = ev.org || (await api.getOrg(ev.orgId));
  const d = daysUntil(ev.start);
  const e = listing ? evaluate(ev, listing) : null;
  const req = reqs.find((r) => r.eventId === ev.id && r.status !== "withdrawn");
  const invited = invites.some((i) => i.eventId === ev.id);
  const gives = listing?.gives || [], wants = listing?.wants || [];
  const needStar = (label) => gives.some((g) => g.match && new RegExp(g.match, "i").test(label));
  const offerStar = (label) => wants.some((w) => w.match && new RegExp(w.match, "i").test(label));
  const needs = (ev.needs || []).filter((n) => n.on !== false).map((n) => n.label);
  const offers = ev.offers || [];

  const action = req
    ? `<p class="small">${esc(organizer.name)} already sent you a request for this event.</p><a class="btn btn-dark btn-lg btn-block" href="#/inbox/${req.id}">Open their request</a>`
    : invited
      ? `<p class="small">You invited ${esc(organizer.name)}. They see your listing and can send a request in a few clicks.</p><button type="button" class="btn btn-ghost btn-lg btn-block" disabled>${icon("check", 18)}Invited</button>`
      : `<p class="small">Like this event? Invite the organizer to send you a request. They see your listing and can apply in a few clicks.</p><button type="button" class="btn btn-dark btn-lg btn-block" data-action="invite" ${listing?.published ? "" : "disabled"}>${icon("mail", 18)}Invite them to ask ${esc(sp)}</button>${listing?.published ? "" : `<span class="muted xs">Publish your listing first.</span>`}`;

  return {
    title: ev.name,
    html: `
    <main class="page">
      <a class="back" href="#/find-events">← All events</a>
      ${cover(ev.cover, ev.name, "cover-hero")}
      <div class="cols">
        <div class="col-main">
          <div class="stack gap-8">
            <span class="small"><b>${esc(organizer.name)}</b> · ${esc(ev.type || "Event")} · ${organizer.delivered || 0} sponsorships delivered ${ev.demo ? demoTag() : ""}</span>
            <h1 class="h1">${esc(ev.name)}</h1>
            <p class="lead">${esc(ev.description)}</p>
          </div>
          <div class="facts">
            <div><span>Dates</span><b>${fmtRange(ev.start, ev.end, { weekday: true })}</b><span>${d != null && d >= 0 ? `${d} days away` : ""}</span></div>
            <div><span>Venue</span><b>${esc((ev.venue || "").split(",")[0] || ev.city)}</b><span>${esc(ev.city)}</span></div>
            <div><span>Guests</span><b>${int(ev.guests)}</b><span>${ev.guestsLast ? `${int(ev.guestsLast)} last time` : "first time"}</span></div>
            <div><span>Audience</span><b>${esc(ev.audience || "Mixed")}</b><span>${ev.age ? `mostly ${esc(ev.age)}` : ""}</span></div>
          </div>
          ${(ev.extra || []).filter((x) => x.label && x.value).length ? `<div class="chips">${ev.extra.filter((x) => x.label && x.value).map((x) => `<span class="tag">${esc(x.label)}: ${esc(x.value)}</span>`).join("")}</div>` : ""}
          <div id="why">${aiNote(`<b>Why it fits ${esc(sp)}:</b> <span class="muted">reading the event…</span>`)}</div>
          <section class="give-want">
            <div class="panel panel-sm"><h2 class="h3">What they need</h2><ul class="want-list">${needs.map((n) => `<li class="${needStar(n) ? "star" : ""}">${needStar(n) ? "★ " : ""}${esc(n)}</li>`).join("") || `<li class="muted">Not listed</li>`}</ul><span class="muted xs">★ = matches what you give</span></div>
            <div class="panel panel-sm"><h2 class="h3">What sponsors get</h2><ul class="want-list">${offers.map((o) => `<li class="${offerStar(o) ? "star" : ""}">${offerStar(o) ? "★ " : ""}${esc(o)}</li>`).join("") || `<li class="muted">Not listed</li>`}</ul><span class="muted xs">★ = what you want back</span></div>
          </section>
          ${e ? `<section class="panel">
            <div class="row between wrap"><h2 class="h3">Against your listing</h2><span class="row gap-8">${fitPill(e.band)}<span class="muted small">Meets ${e.meets} of ${e.total}</span></span></div>
            <ul class="evidence">${e.rows.map((x) => `<li><span class="${x.ok === true ? "ev-ok" : x.ok === false ? "ev-miss" : "ev-check"}">${x.ok === true ? "OK" : x.ok === false ? "Misses" : "Check"}</span><b>${esc(x.req.label)}</b><span class="ev-text">${esc(x.evidence)}</span></li>`).join("")}</ul>
            <p class="muted xs">Questions in your listing are answered when they send a request.</p>
          </section>` : ""}
        </div>
        <aside class="col-side sticky">
          <div class="panel panel-sm">
            <div class="row between wrap">${e ? fitPill(e.band) : ""}${req ? statusPill(req.status) : `<span class="muted small">${invited ? "Invited" : "Not asked you yet"}</span>`}</div>
            ${action}
            <span class="muted xs">Inviting is free. Their request still goes through your rules like any other.</span>
          </div>
          <div class="panel panel-sm">
            <b>Organizer</b>
            <div class="person"><span class="logo logo-md round" style="background:${esc(organizer.color)}">${esc(organizer.mark)}</span><span><b>${esc(organizer.name)}</b><span class="muted small">${organizer.delivered || 0} sponsorships delivered</span></span></div>
            <span class="muted small">Their contact details show once they send you a request.</span>
          </div>
        </aside>
      </div>
    </main>`,
    async mount(root) {
      if (listing) {
        try {
          const { data } = await ai.rankEvents(listing.id);
          const mine = data.find((x) => x.id === ev.id);
          const w = root.querySelector("#why");
          if (w && mine) w.innerHTML = aiNote(`<b>Why it fits ${esc(sp)}:</b> ${esc(mine.reason)}`);
        } catch { root.querySelector("#why")?.remove(); }
      } else root.querySelector("#why")?.remove();
      root.querySelector('[data-action="invite"]')?.addEventListener("click", async () => {
        try { await api.inviteOrganizer(ev.id); toast(`Invite sent. ${esc(organizer.name)} sees it in their notifications.`); rerender(); }
        catch (ex) { toast(esc(ex.userMessage || ex.message)); }
      });
    },
  };
}

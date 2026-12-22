/* Org-events: My events, the organizer's first screen. Add each event once; every request reuses it. */
import * as api from "../api/index.js";
import { esc, fmtRange, int, fmtMonth } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { empty, reqCountLine, statusPill, logo, demoTag } from "../ui/components.js";

export default async function orgEvents() {
  const [events, requests, invites, listings] = await Promise.all([api.listMyEvents(), api.listMyRequests(), api.listMyInvites(), api.listPublishedListings()]);
  const upcoming = events.filter((e) => !e.past);
  const done = requests.filter((r) => r.status === "done");
  const invited = invites.map((i) => ({ i, ev: events.find((e) => e.id === i.eventId), l: listings.find((l) => l.orgId === i.sponsorOrgId) })).filter((x) => x.ev && x.l && !requests.some((r) => r.eventId === x.ev.id && r.listingId === x.l.id));

  const row = (e) => `
    <div class="list-row">
      <img class="thumb" src="${esc(e.cover || "img/hackathon.jpg")}" alt="">
      <span class="main"><b>${esc(e.name)} ${e.demo ? "" : ""}</b><span class="muted small">${fmtRange(e.start, e.end)} · ${esc(e.venue || e.city || "Venue to be confirmed")} · ${int(e.guests)} guests</span><span class="small green strong">${reqCountLine(e.statuses)}</span></span>
      <span class="actions"><a class="btn btn-ghost" href="#/events/${e.id}/check">Edit</a><a class="btn btn-dark" href="#/find?event=${e.id}">Find a sponsor</a></span>
    </div>`;

  return {
    title: "My events",
    html: `
    <main class="page page-narrow">
      ${invited.length ? `<section class="panel panel-sm panel-green">${invited.map(({ ev, l }) => `<div class="row wrap">${logo(l.org, "sm")}<span class="grow"><b>${esc(l.org.name)} invited you</b> to send a request for <b>${esc(ev.name)}</b>.</span><a class="btn btn-dark btn-sm" href="#/listing/${l.id}?event=${ev.id}">See their listing</a></div>`).join("")}</section>` : ""}
      <section class="stack gap-14">
        <div class="page-head-row">
          <div class="page-head"><h1 class="h1">My events</h1><p class="lead">Pick an event to find sponsors for it. Add each event once; every request reuses it.</p></div>
          <a class="btn btn-dark" href="#/events/new">${icon("plus", 16)}Add event</a>
        </div>
        ${upcoming.length ? `<div class="panel panel-flush">${upcoming.map(row).join("")}</div>` : `<div class="panel">${empty("Add your first event", "Upload your sponsorship proposal and AI fills in the event for you: dates, venue, guests and what you need. You check it, then find sponsors that fit.", `<a class="btn btn-dark btn-lg" href="#/events/new">${icon("upload", 18)}Add an event</a>`, "calendar")}</div>`}
      </section>
      ${done.length ? `<section class="stack gap-14">
        <h2 class="h2">Past sponsorships</h2>
        <div class="panel panel-flush">${done.map((r) => `<a class="list-row" href="#/requests/${r.id}"><img class="thumb-sm" src="${esc(r.event.cover)}" alt=""><span class="main"><b>${esc(r.event.name)} with ${esc(r.sponsor.name)}</b><span class="muted small">${r.report?.guests ? `${int(r.report.guests)} guests · ` : ""}report sent ${r.report ? fmtMonth(r.report.sentAt) : ""}</span></span>${statusPill("done")}</a>`).join("")}</div>
      </section>` : ""}
    </main>`,
  };
}

/* Sp-find: events looking for sponsors, ranked by fit with the sponsor's listing (AI ranking plus rule checks).
   Search, city/time/size filters and sort. Each card shows whether that organizer has already asked. */
import * as api from "../api/index.js";
import * as ai from "../ai-client.js";
import { esc, attr, int, daysUntil, fmtShort } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { fitPill, empty, errorBox, demoTag } from "../ui/components.js";

let q = "", filter = "all", sort = "fit";
const FILTERS = [["all", "All"], ["Phnom Penh", "Phnom Penh"], ["Siem Reap", "Siem Reap"], ["month", "Next 30 days"], ["big", "500+ guests"]];

export default async function spFind() {
  const listing = await api.getMyListing();
  if (!listing || !listing.published) return { title: "Find events", html: `<main class="page page-narrow"><div class="page-head"><h1 class="h1">Find events</h1></div><div class="panel">${empty("Publish your listing first", "Events are ranked by how well they fit your listing, so set it up first. It takes a few minutes with your policy file.", `<a class="btn btn-dark" href="#/my-listing">Set up my listing</a>`, "search")}</div></main>` };
  const [events, reqs, invites] = await Promise.all([api.listOpenEvents(), api.listMyRequests(), api.listMyInvites()]);

  const statusFor = (ev) => {
    const r = reqs.find((x) => x.eventId === ev.id && x.status !== "withdrawn");
    if (r) return { text: r.status === "agreed" || r.status === "done" ? "Agreed" : r.status === "talking" ? "Talking" : r.status === "not_a_fit" ? "Not a fit" : "Asked you", href: `#/inbox/${r.id}`, cls: "asked" };
    if (invites.some((i) => i.eventId === ev.id)) return { text: "Invited", cls: "invited" };
    return { text: "Not asked yet", cls: "" };
  };

  const card = (ev, rank) => {
    const st = statusFor(ev);
    const needs = (ev.needs || []).filter((n) => n.on !== false).slice(0, 2).map((n) => n.label.toLowerCase()).join(", ");
    return `
    <a class="ev-card" href="#/event/${ev.id}">
      <span class="ev-img">${ev.cover ? `<img src="${esc(ev.cover)}" alt="" loading="lazy">` : ""}<span class="date-chip">${fmtShort(ev.start, ev.end)}</span></span>
      <span class="ev-body">
        <span class="muted small">${esc(ev.org.name)}</span>
        <span class="ev-title">${esc(ev.name)}</span>
        <span class="small">${esc(ev.city)} · ${int(ev.guests)} ${esc((ev.audience || "guests").toLowerCase())}</span>
        ${needs ? `<span class="small"><b>Needs:</b> ${esc(needs)}</span>` : ""}
        <span class="row between wrap gap-8 sp-foot"><span class="row gap-8">${rank ? fitPill(rank.band) + `<span class="muted xs">meets ${rank.meets} of ${rank.total}</span>` : `<span class="spinner"></span>`}</span><span class="asked-tag ${st.cls}">${esc(st.text)}</span></span>
      </span>
    </a>`;
  };

  return {
    title: "Find events",
    html: `
    <main class="page">
      <div class="page-head-row">
        <div class="page-head"><h1 class="h1">Find events</h1><p class="lead">Events that fit your listing best come first. Open one to see what it needs and invite the organizer.</p></div>
        <label class="sort">Sort by <select class="input" id="sort"><option value="fit">Best fit</option><option value="soon">Soonest</option><option value="guests">Most guests</option></select></label>
      </div>
      <div class="filters">
        <div class="search">${icon("search", 18)}<label class="sr-only" for="q">Search events</label><input id="q" class="input" placeholder="Search: “hackathon”, “run”, “Siem Reap”" value="${attr(q)}"></div>
        <div class="chips" role="group" aria-label="Filter">${FILTERS.map(([k, l]) => `<button type="button" class="chip" data-f="${attr(k)}" aria-pressed="${filter === k}">${l}</button>`).join("")}</div>
      </div>
      <p class="muted small row gap-8" id="count"></p>
      <div class="ev-grid" id="grid"></div>
    </main>`,
    async mount(root) {
      const grid = root.querySelector("#grid"), count = root.querySelector("#count");
      root.querySelector("#sort").value = sort;
      let ranks = null;
      const paint = () => {
        const term = q.trim().toLowerCase();
        let list = events.filter((ev) => {
          if (term && ![ev.name, ev.type, ev.city, ev.org.name, ev.description, ev.audience].join(" ").toLowerCase().includes(term)) return false;
          if (filter === "month") { const d = daysUntil(ev.start); return d != null && d >= 0 && d <= 30; }
          if (filter === "big") return (ev.guests || 0) >= 500;
          if (filter !== "all") return ev.city === filter;
          return true;
        });
        const rk = (ev) => ranks?.find((r) => r.id === ev.id);
        if (sort === "soon") list.sort((a, b) => String(a.start).localeCompare(String(b.start)));
        else if (sort === "guests") list.sort((a, b) => (b.guests || 0) - (a.guests || 0));
        else if (ranks) list.sort((a, b) => (rk(b)?.score || 0) - (rk(a)?.score || 0));
        count.innerHTML = `${list.length} ${list.length === 1 ? "event" : "events"} looking for sponsors ${events.some((e) => e.demo) ? demoTag() : ""}`;
        grid.innerHTML = list.length ? list.map((ev) => card(ev, rk(ev))).join("") : `<div class="panel span-all">${empty("No events match", "Try another search or filter.", `<button type="button" class="btn btn-ghost" data-f="all">Show all</button>`, "search")}</div>`;
      };
      paint();
      root.querySelector("#q").addEventListener("input", (e) => { q = e.target.value; paint(); });
      root.querySelector("#sort").addEventListener("change", (e) => { sort = e.target.value; paint(); });
      root.addEventListener("click", (e) => {
        const f = e.target.closest("[data-f]"); if (!f) return;
        filter = f.dataset.f; root.querySelectorAll(".chips [data-f]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.f === filter)); paint();
      });
      try { ranks = (await ai.rankEvents(listing.id)).data; if (root.isConnected) paint(); }
      catch (ex) { if (root.isConnected) grid.insertAdjacentHTML("beforebegin", errorBox("Couldn't rank events by fit right now. They're shown by date.")); sort = "soon"; paint(); }
    },
  };
}

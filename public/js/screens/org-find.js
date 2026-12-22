/* Org-find: the organizer's home. Sponsor listings ranked by fit for the selected event, with search and filters.
   Works before there's an event too: listings show unranked, with a prompt to add the event and see the fit. */
import * as api from "../api/index.js";
import * as ai from "../ai-client.js";
import { esc, attr } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { fitPill, empty, errorBox, skeleton, demoTag } from "../ui/components.js";
import { givesLine, daysLeftText } from "../lib/format.js";
import { CATEGORY_FILTERS } from "../config.js";
import { matchesPanel, bindAgents } from "../ui/agents.js";

let filter = "all", q = "";

export default async function orgFind({ query, go, rerender }) {
  const events = (await api.listMyEvents()).filter((e) => !e.past);
  const noEvent = !events.length;
  const eventId = noEvent ? null : query.get("event") && events.some((e) => e.id === query.get("event")) ? query.get("event") : events[0].id;
  const [listings, requests, matches] = await Promise.all([api.listPublishedListings(), api.listMyRequests(), api.listSuggestions().catch(() => [])]);

  const card = (l, rank) => {
    const asked = requests.find((r) => r.listingId === l.id && r.eventId === eventId && r.status !== "withdrawn");
    return `
    <a class="sp-card" href="#/listing/${l.id}${eventId ? `?event=${eventId}` : ""}">
      <span class="sp-banner">${l.org.cover ? `<img src="${esc(l.org.cover)}" alt="" loading="lazy">` : ""}<span class="logo logo-md sp-logo" style="background:${esc(l.org.color)}">${esc(l.org.mark)}</span>${asked ? `<span class="pill-sm st-talking asked">Asked · ${esc(asked.status === "sent" ? "sent" : asked.status.replace("_", " "))}</span>` : ""}</span>
      <span class="sp-body">
        <span class="small"><b>${esc(l.org.name)}</b> · ${esc(l.org.kindLabel || "Sponsor")}</span>
        <span class="sp-title">${esc(l.title)}</span>
        <span class="muted small">${esc(givesLine(l))}</span>
        <span class="row between wrap gap-8 sp-foot"><span class="row gap-8">${noEvent ? `<span class="muted xs">Add your event to see your fit</span>` : rank ? fitPill(rank.band) + `<span class="muted xs">meets ${rank.meets} of ${rank.total}</span>` : `<span class="spinner"></span>`}</span><span class="muted xs">${daysLeftText(l.closes)}</span></span>
      </span>
    </a>`;
  };

  return {
    title: "Find sponsors",
    html: `
    <main class="page">
      <div class="page-head-row">
        <div class="page-head"><h1 class="h1">Find sponsors</h1><p class="lead">${noEvent ? "Every sponsor taking requests right now. Add your event and they're ranked by how well they fit it." : "Listings that fit your event best come first. Open one to see everything it offers."}</p></div>
        ${noEvent ? "" : `<label class="mini-label ev-pick">Your event<select class="select" id="ev-pick">${events.map((e) => `<option value="${e.id}" ${e.id === eventId ? "selected" : ""}>${esc(e.name)}</option>`).join("")}</select></label>`}
      </div>
      ${noEvent ? `<section class="panel panel-green"><div class="row wrap gap-14 between"><span class="stack gap-4" style="flex:1 1 320px"><b class="h3">See who fits your event</b><span class="muted">Upload your proposal, or describe your event in a few lines. AI fills in the details and ranks every sponsor for you.</span></span><a class="btn btn-green btn-lg" href="#/events/new">Add your event</a></div></section>` : ""}
      ${matchesPanel(matches, { role: "organizer" })}
      <div class="filters">
        <div class="search">${icon("search", 18)}<label for="q" class="sr-only">Search sponsors</label><input id="q" class="input" placeholder="Search: “coffee”, “cash”, “Siem Reap”" value="${attr(q)}"></div>
        <div class="chips" role="group" aria-label="What they give">${CATEGORY_FILTERS.map((c) => `<button type="button" class="chip" data-f="${c.id}" aria-pressed="${filter === c.id}">${c.label}</button>`).join("")}</div>
      </div>
      <p class="muted small" id="count" aria-live="polite">${noEvent ? `${listings.length} sponsors` : `Ranking ${listings.length} sponsors for your event…`}</p>
      ${noEvent ? "" : `<div class="ai-working" id="ranking">${icon("sparkle", 18)}<span>AI is checking each listing against your event…</span></div>`}
      <div class="grid-cards" id="results">${listings.map(() => `<div class="sp-card">${skeleton(4)}</div>`).join("")}</div>
    </main>`,
    async mount(root) {
      let ranks = null;
      const paint = () => {
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        let list = listings.filter((l) => (filter === "all" || l.gives.some((g) => g.category === filter)) && words.every((w) => [l.org.name, l.org.kindLabel, l.title, l.about, ...l.gives.map((g) => g.label), ...l.requirements.map((r) => r.label)].join(" ").toLowerCase().includes(w) || (w === "cash" && l.gives.some((g) => g.category === "cash"))));
        if (ranks) list = list.sort((a, b) => ranks.findIndex((r) => r.id === a.id) - ranks.findIndex((r) => r.id === b.id));
        root.querySelector("#results").innerHTML = list.length ? list.map((l) => card(l, ranks && ranks.find((r) => r.id === l.id))).join("") : `<div class="panel" style="grid-column:1/-1">${empty("No sponsors match", "Try another word, or clear the filter.", `<button type="button" class="btn btn-ghost" data-f="all">Show all sponsors</button>`, "search")}</div>`;
        root.querySelector("#count").textContent = ranks ? `${list.length} sponsor${list.length === 1 ? "" : "s"}` : root.querySelector("#count").textContent;
      };
      bindAgents(root, rerender);
      root.querySelector("#ev-pick")?.addEventListener("change", (e) => go(`#/find?event=${e.target.value}`));
      root.querySelector("#q").addEventListener("input", (e) => { q = e.target.value; paint(); });
      root.addEventListener("click", (e) => { const f = e.target.closest("[data-f]"); if (f) { filter = f.dataset.f; root.querySelectorAll(".filters [data-f]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.f === filter))); paint(); } });
      paint();
      if (noEvent) return;
      try {
        ranks = (await ai.rankListings(eventId)).data;
        root.querySelector("#ranking")?.remove();
        paint();
      } catch (e) {
        root.querySelector("#ranking").outerHTML = errorBox("Couldn't rank the sponsors. They're shown in a plain list.", "");
        ranks = []; paint();
      }
    },
  };
}

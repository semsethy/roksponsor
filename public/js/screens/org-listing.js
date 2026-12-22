/* Org-listing: one sponsor listing, seen for one of your events. "Why [sponsor] fits", what they give and want back
   (★ = what they want most), "Does your event qualify? meets X of Y", past events, and "Ask [sponsor] to sponsor". */
import * as api from "../api/index.js";
import * as ai from "../ai-client.js";
import { esc, money } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { fitPill, aiTag, empty, contactCard, demoTag } from "../ui/components.js";
import { evaluate, bandLabel } from "../lib/fit.js";
import { giveDetail, givesUpTo, daysLeftText } from "../lib/format.js";
import { fixFor } from "../ui/rules.js";
import { PRICING } from "../config.js";

export default async function orgListing({ params, query, go }) {
  const listing = await api.getListing(params.id);
  if (!listing || !listing.published) return { title: "Listing", html: `<main class="page page-narrow">${empty("This listing isn't available", "The sponsor may have unpublished it.", `<a class="btn btn-dark" href="#/find">Find other sponsors</a>`)}</main>` };
  const events = (await api.listMyEvents()).filter((e) => !e.past);
  const ev = events.find((e) => e.id === query.get("event")) || events[0] || null;
  const [wallet, existing] = await Promise.all([api.getWallet(), ev ? api.findRequestFor(ev.id, listing.id) : null]);
  const self = `#/listing/${listing.id}${ev ? `?event=${ev.id}` : ""}`;
  const sp = listing.org.short || listing.org.name;
  const e = ev ? evaluate(ev, listing) : null;
  const rows = e ? e.rows : [];
  const upTo = givesUpTo(listing);
  const canAsk = ev && !existing;
  const fixLink = (r) => { const f = fixFor(r, { ev, listing, onAsk: false, back: self }); return f && f.href ? ` <a class="link-btn" href="${esc(f.href)}">${esc(f.label)} →</a>` : ""; };

  return {
    title: listing.org.name,
    html: `
    <main class="page">
      <a class="back" href="#/find${ev ? `?event=${ev.id}` : ""}">← All sponsors${ev ? ` for ${esc(ev.name)}` : ""}</a>
      <div class="hero-banner">${listing.org.cover ? `<img src="${esc(listing.org.cover)}" alt="">` : ""}<span class="logo logo-xl" style="background:${esc(listing.org.color)}">${esc(listing.org.mark)}</span></div>
      <div class="cols">
        <div class="col-main">
          <div class="stack gap-10">
            <span class="muted"><b class="ink">${esc(listing.org.name)}</b> · ${esc(listing.org.kindLabel || "Sponsor")} · ${esc(listing.org.city || "Cambodia")} ${listing.demo ? demoTag() : ""}</span>
            <h1 class="h1">${esc(listing.title)}</h1>
            <p class="body-2">${esc(listing.about)}</p>
          </div>
          ${ev ? `<div class="ai-note" id="why">${icon("sparkle", 20)}<span><span class="skeleton-inline">Checking why ${esc(sp)} fits ${esc(ev.name)}…</span></span></div>` : ""}
          <section class="panel">
            <div class="grid-2 give-want">
              <div class="stack gap-10"><h3 class="h3">What ${esc(sp)} gives</h3>${listing.gives.map((g) => `<div class="give"><b>${esc(g.label)}</b><span class="muted small">${esc(giveDetail(g))}</span></div>`).join("")}</div>
              <div class="stack gap-10"><h3 class="h3">What ${esc(sp)} wants back</h3><ul class="want-list">${listing.wants.map((w) => `<li class="${w.starred ? "star" : ""}">${w.starred ? "★ " : ""}${esc(w.label)}</li>`).join("")}</ul><span class="muted xs">★ = what they want most</span></div>
            </div>
          </section>
          ${ev ? `<section class="panel">
            <div class="row between wrap"><h3 class="h3">Does ${esc(ev.name)} qualify?</h3><span class="pill-sm ${e.misses.length ? "fit-partial" : "fit-strong"}">${e.misses.length ? `Meets ${e.meets} of ${e.total}` : `Yes · meets ${e.meets} of ${e.total}`}</span></div>
            <ul class="checklist">${rows.map((r) => `<li>${r.ok ? icon("check", 18, "ic-ok") : icon("x", 18, "ic-no")}<span>${esc(r.req.label)} <span class="ev">· ${esc(r.evidence)}</span>${r.ok ? "" : ` <span class="tag-missing">You can still ask</span>${fixLink(r)}`}</span></li>`).join("")}
            ${listing.requirements.filter((r) => r.type !== "rule").map((r) => `<li>${icon("info", 18, "ic-q")}<span>${esc(r.label)} <span class="ev">· you'll answer this in the request</span></span></li>`).join("")}</ul>
            <p class="muted xs">Rules decide these checks, from your event's details. Missing one doesn't stop you asking; the sponsor sees it marked.</p>
          </section>` : `<section class="panel">${empty("Add an event to check if you qualify", "We compare your event with this sponsor's rules, then AI suggests what to ask for.", `<a class="btn btn-dark" href="#/events/new">Add an event</a>`, "calendar")}</section>`}
          ${listing.past?.length ? `<section class="stack gap-14"><h2 class="h2">Events ${esc(sp)} backed before</h2>${listing.past.map((p) => `<div class="panel panel-sm row-card"><img class="thumb-sm" src="${esc(p.img)}" alt=""><span class="stack"><b>${esc(p.name)}</b><span class="muted small">${esc(p.meta)}</span></span></div>`).join("")}</section>` : ""}
        </div>
        <aside class="col-side sticky">
          <div class="panel panel-sm">
            ${e ? `<div class="row gap-8">${fitPill(e.band)}<span class="muted small">meets ${e.meets} of ${e.total} requirements</span></div>` : ""}
            <div class="stack"><span class="muted small">Gives up to</span><b class="big-num">${money(upTo)}</b><span class="muted small">in ${listing.gives.map((g) => (g.category === "cash" ? "cash" : g.category === "promo" ? "codes" : g.category === "services" ? "services" : "products")).filter((v, i, a) => a.indexOf(v) === i).join(", ")}</span></div>
            ${existing ? `<a class="btn btn-dark btn-lg btn-block" href="#/requests/${existing.id}">View your request</a><span class="muted small">You already asked ${esc(sp)} for ${esc(ev.name)}.</span>`
              : canAsk ? `<a class="btn btn-dark btn-lg btn-block" href="#/ask/${listing.id}?event=${ev.id}">${icon("telegram", 18)}Ask ${esc(sp)} to sponsor</a>`
              : `<button class="btn btn-dark btn-lg btn-block" disabled>${icon("telegram", 18)}Ask ${esc(sp)} to sponsor</button>`}
            <span class="muted small">${!ev ? "Add an event first." : `Listing closes in ${listing.closes} days. ${existing ? "" : `Sending costs ${PRICING.credits.perRequest} FC; you have ${wallet.fc} FC.${wallet.fc < PRICING.credits.perRequest ? ` You can write it now and <a href="#/credits">top up</a> before sending.` : ""}`}`}</span>
          </div>
          <div class="panel panel-sm">
            <b>Who reads your request</b>
            ${contactCard(listing.org.contact.name, "", listing.org.color, listing.org.contact.role)}
            <span class="muted small">Usually replies in ${listing.org.replyDays || 3} days. If interested, ${esc(sp)} messages you on Telegram.</span>
          </div>
        </aside>
      </div>
    </main>`,
    async mount(root) {
      if (!ev) return;
      const why = root.querySelector("#why");
      try {
        const { data } = await ai.rankListings(ev.id);
        const r = data.find((x) => x.id === listing.id);
        why.innerHTML = `${icon("sparkle", 20)}<span><b>Why ${esc(sp)} ${r && r.band === "Partial" ? "may not fit" : "fits"}:</b> ${esc(r ? r.reason : "")}</span>${aiTag("AI summary")}`;
      } catch { why.remove(); }
    },
  };
}

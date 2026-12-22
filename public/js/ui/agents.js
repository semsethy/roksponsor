/* js/ui/agents.js: what the backend's AI agents found, shown where people already look.
   - matchesPanel: proactive matching. "New matches" on Find sponsors (organizers) and the dashboard (sponsors).
   - followUpsPanel: the follow-up agent. Drafts that wait for the organizer's OK, on My requests and the request page.
   Nothing here acts on its own: a match is a link to open, and a follow-up is sent only when the organizer presses Send. */
import * as api from "../api/index.js";
import { esc, ago } from "../lib/util.js";
import { icon } from "./icons.js";
import { logo, fitPill, aiTag } from "./components.js";
import { toast } from "./overlay.js";

export function matchesPanel(list, { role, limit = 3 } = {}) {
  if (!list.length) return "";
  const rows = list.slice(0, limit).map((s) => {
    const org = role === "organizer" ? s.listing.org : s.organizer;
    const href = role === "organizer" ? `#/listing/${s.listingId}?event=${s.eventId}` : `#/event/${s.eventId}`;
    const title = role === "organizer" ? `${esc(s.listing.org?.name || "")} <span class="muted">for</span> ${esc(s.event.name)}` : esc(s.event.name);
    return `
      <div class="match-row${s.status === "new" ? " is-new" : ""}">
        ${logo(org, "md")}
        <a class="match-main" href="${href}" data-sug-open="${esc(s.id)}">
          <span class="row gap-8 wrap"><b>${title}</b>${fitPill(s.band)}${s.status === "new" ? `<span class="tag tag-green">New</span>` : ""}</span>
          <span class="muted small">${esc(s.reason)}</span>
        </a>
        <button type="button" class="icon-btn" data-sug-dismiss="${esc(s.id)}" aria-label="Not interested" title="Not interested">${icon("x", 18)}</button>
      </div>`;
  }).join("");
  const more = list.length > limit ? `<span class="muted small">+${list.length - limit} more</span>` : "";
  return `
    <section class="panel agent-panel" aria-labelledby="matches-h">
      <div class="row between wrap gap-8">
        <div class="stack gap-4"><h2 class="h3" id="matches-h">${role === "organizer" ? "New matches for your events" : "Events that fit your listing"}</h2>
          <span class="muted small">${role === "organizer" ? "RokSponsor checks every new sponsor against your events and shows the good fits here." : "RokSponsor checks every new event against your listing and shows the good fits here."}</span></div>
        <span class="row gap-8">${aiTag("Found by AI")}${more}</span>
      </div>
      <div class="match-list">${rows}</div>
    </section>`;
}

export function followUpsPanel(list, { compact = false } = {}) {
  if (!list.length) return "";
  return `
    <section class="panel agent-panel" aria-labelledby="fu-h">
      <div class="row between wrap gap-8">
        <div class="stack gap-4"><h2 class="h3" id="fu-h">${list.length === 1 ? "A follow-up is" : `${list.length} follow-ups are`} ready for your OK</h2>
          <span class="muted small">These sponsors have gone quiet. Check the message, change it if you like, then send. Nothing is sent until you press Send.</span></div>
        ${aiTag("Drafted by AI")}
      </div>
      ${list.map((a) => `
      <div class="fu-card" data-fu="${esc(a.id)}">
        ${compact ? "" : `<span class="small"><b>${esc(a.sponsor)}</b> · ${esc(a.event)} · <a href="#/requests/${esc(a.requestId)}">Open the request</a></span>`}
        <span class="muted small">${esc(a.reason)}</span>
        <label class="sr-only" for="fu-${esc(a.id)}">Message to ${esc(a.sponsor)}</label>
        <textarea class="textarea" id="fu-${esc(a.id)}" rows="3" maxlength="1000">${esc(a.text)}</textarea>
        <span class="row gap-8 wrap"><button type="button" class="btn btn-dark btn-sm" data-fu-send="${esc(a.id)}">${icon("telegram", 16)}Send to ${esc(a.sponsor)}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-fu-skip="${esc(a.id)}">Not now</button>
          <span class="muted xs">${a.createdAt ? `Drafted ${ago(a.createdAt)}` : ""}</span></span>
      </div>`).join("")}
    </section>`;
}

/* one listener for both panels; rerender() redraws the screen afterwards */
export function bindAgents(root, rerender) {
  root.addEventListener("click", async (e) => {
    const dis = e.target.closest("[data-sug-dismiss]");
    const open = e.target.closest("[data-sug-open]");
    const send = e.target.closest("[data-fu-send]");
    const skip = e.target.closest("[data-fu-skip]");
    try {
      if (dis) { await api.setSuggestionStatus(dis.dataset.sugDismiss, "dismissed"); toast("Hidden. We won't suggest it again."); rerender(); }
      else if (open) { api.setSuggestionStatus(open.dataset.sugOpen, "seen").catch(() => {}); }
      else if (send) {
        send.disabled = true;
        const text = root.querySelector(`[data-fu="${CSS.escape(send.dataset.fuSend)}"] textarea`)?.value;
        await api.approveFollowUp(send.dataset.fuSend, text);
        toast("Follow-up sent.");
        rerender();
      } else if (skip) { await api.dismissFollowUp(skip.dataset.fuSkip); toast("OK, not now. We'll check again in a few days."); rerender(); }
    } catch (ex) { if (send) send.disabled = false; toast(ex.userMessage || "That didn't work. Try again."); }
  });
}

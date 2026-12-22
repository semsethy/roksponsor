/* Shared pieces of a request page, used by both sides (org-request.js, sp-request.js). */
import * as api from "../api/index.js";
import { esc, attr, ago, money, fmtRange, fmtTs, fileSize } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { logo, statusPill, progress, kv, itemsLine, returnsLine } from "../ui/components.js";
import { dialog, toast } from "../ui/overlay.js";
import { STATUS, CURRENCY } from "../config.js";
import { fmtMoney } from "../lib/format.js";
import { tiersOf, mainTier, tierTotal } from "../lib/tiers.js";
import { tierTable } from "../ui/tiers.js";

const curOf = (r, viewer) => (viewer && viewer.currency) || r.currency || CURRENCY.default;

export const spName = (r) => r.sponsor.short || r.sponsor.name;
export const returnsFor = (r) => (r.returns || []).map((x) => ({ ...x, starred: r.listing?.wants?.find((w) => w.id === x.wantId)?.starred }));
export const atOf = (r, s) => (r.history.slice().reverse().find((h) => h.to === s) || {}).at;

export function requestHeader(r, { side, next }) {
  const other = side === "organizer" ? r.sponsor : r.organizer;
  const kicker = side === "organizer" ? `Request to ${esc(r.sponsor.name)}` : `Request from ${esc(r.organizer.name)} · sent ${ago(r.createdAt)}`;
  return `
  <section class="panel">
    <div class="row wrap gap-14">${logo(other, "lg")}<span class="grow stack gap-2"><span class="muted small">${kicker}</span><h1 class="h1 sm">${esc(r.event.name)}</h1></span>${statusPill(r.status, { noReply: side === "organizer" && r.noReply })}</div>
    ${progress(r)}
    ${next || ""}
  </section>`;
}

export function whatSent(r, { title = "What you sent", sideLabel, viewer, side = "organizer" } = {}) {
  const sp = spName(r);
  const tiers = tiersOf(r), main = mainTier(r), cur = curOf(r, viewer);
  return `
  <section class="panel">
    <h2 class="h2">${title}</h2>
    <div>
      ${kv("Event", `<b>${esc(r.event.name)}</b> · ${fmtRange(r.event.start, r.event.end)} · ${esc(r.event.venue || r.event.city)}`)}
      ${kv(sideLabel?.ask || "You asked for", `<b>★ ${esc(main?.name || "Your ask")} · ${fmtMoney(tierTotal(main), cur)}</b>${tiers.length > 1 ? ` <span class="muted">· ${tiers.length - 1} other tier${tiers.length > 2 ? "s" : ""} too</span>` : ""}`)}
      ${r.note ? kv("Note", esc(r.note)) : ""}
      ${(r.files || []).length || r.event.proposal ? kv("Files", [...(r.event.proposal ? [r.event.proposal] : []), ...(r.files || []).filter((f) => !r.event.proposal || f.name !== r.event.proposal.name)].map((f) => esc(f.name)).join(" · ")) : ""}
    </div>
    ${tierTable(tiers, { cur, sp, askLabel: side === "organizer" ? "Your ask" : "Asked for", highlight: r.agreed?.tierId || null })}
  </section>`;
}

const SRC = { web: "on the web", telegram: "on Telegram", system: "automatically" };
const WHO = (r, h, side) => h.by === "system" ? "" : h.by === side ? "You" : h.by === "sponsor" ? r.sponsor.short || r.sponsor.name : r.organizer.name;
export function historyPanel(r, side) {
  return `
  <details class="panel panel-sm history">
    <summary><b>Status history</b><span class="muted small">${r.history.length} update${r.history.length === 1 ? "" : "s"}</span></summary>
    <ol class="timeline">${r.history.slice().reverse().map((h) => `<li><span class="t-dot ${h.source}"></span><span class="stack"><span><b>${h.followUp ? "Follow-up sent" : esc(STATUS[h.to]?.label || h.to)}</b>${WHO(r, h, side) ? ` · ${esc(WHO(r, h, side))}` : ""} <span class="muted">${SRC[h.source] || ""}</span></span>${h.note ? `<span class="muted xs">${esc(h.followUp ? h.note.replace(/^Follow-up sent: /, "") : h.note)}</span>` : ""}<span class="muted xs">${fmtTs(h.at)} · ${ago(h.at)}</span></span></li>`).join("")}</ol>
    <p class="muted xs">Updates from the Telegram bot will appear here too, marked “on Telegram”.</p>
  </details>`;
}

/* "We've agreed": the web fallback for the bot's /agreed. A plain confirmation: the terms come from the tier
   (no typing). With more than one tier, pick which one you agreed. The other side is told and can undo. */
export function agreeDialog(r, side, onDone, viewer) {
  const sp = spName(r), other = side === "organizer" ? sp : r.organizer.name;
  const tiers = tiersOf(r), cur = curOf(r, viewer);
  let pick = (mainTier(r) || tiers[0]).id;
  const summary = () => { const t = tiers.find((x) => x.id === pick); return `<b>${esc(t.name)} · ${fmtMoney(tierTotal(t), cur)}</b><span class="muted small">${esc(sp)} gives ${esc(t.items.map((i) => i.qty ? `${i.qty.toLocaleString("en-US")} ${i.label.replace(/^GrabCar \/ GrabTuk /, "").toLowerCase()}` : /^cash$/i.test(i.label) ? `${fmtMoney(i.value, cur)} cash` : i.label.toLowerCase()).join(", "))}; ${side === "organizer" ? esc(sp) + " gets" : "you get"} ${esc(t.returns.map((x) => x.label.toLowerCase()).join(", ") || "nothing listed")}.</span>`; };
  const { el, close } = dialog(`Mark as agreed with ${esc(other)}?`, `
    ${tiers.length > 1 ? `<p class="muted">Which tier did you agree?</p><div class="chips" id="ag-tiers">${tiers.map((t) => `<button type="button" class="chip" data-t="${t.id}" aria-pressed="${t.id === pick}">${t.main ? "★ " : ""}${esc(t.name)}</button>`).join("")}</div>` : ""}
    <div class="agree-card" id="ag-sum">${summary()}</div>
    <p class="muted small">${esc(other)} is told, and either of you can undo it. Details you changed on Telegram stay in your chat.</p>
    <div class="dlg-actions"><button type="button" class="btn btn-ghost" data-close>Not yet</button><button type="button" class="btn btn-dark" data-ok>${icon("check", 16)}Yes, we've agreed</button></div>`);
  el.querySelector("#ag-tiers")?.addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (!b) return; pick = b.dataset.t; el.querySelectorAll("[data-t]").forEach((x) => x.setAttribute("aria-pressed", x.dataset.t === pick)); el.querySelector("#ag-sum").innerHTML = summary(); });
  el.querySelector("[data-ok]").onclick = async () => {
    try { await api.markAgreed(r.id, { tierId: pick }); close(); toast(`Marked as agreed. ${esc(other)} has been told.`, { undo: async () => { await api.undoAgreed(r.id); onDone(); } }); onDone(); }
    catch (ex) { toast(esc(ex.userMessage || ex.message)); }
  };
}

export function agreedCard(r, side, viewer) {
  const a = r.agreed; if (!a) return "";
  const sp = spName(r), cur = curOf(r, viewer);
  const by = a.by === side ? "you" : a.by === "sponsor" ? sp : r.organizer.name;
  const t = tiersOf(r).find((x) => x.id === a.tierId) || mainTier(r);
  return `
    <div>
      ${kv("Event", `${esc(r.event.name)} · ${fmtRange(r.event.start, r.event.end, { weekday: false })}`)}
      ${kv("Tier", `<b>${esc(a.tierName || t?.name || "Agreed")}</b> · ${fmtMoney(a.total ?? tierTotal(t), cur)}`)}
    </div>
    ${t ? tierTable([t], { cur, sp, highlight: t.id }) : ""}
    <p class="muted small">Agreed ${ago(a.at)}, marked by ${esc(by)}.${r.status === "agreed" ? ` <button type="button" class="link-btn" data-action="undo-agreed">Undo</button>` : ""}</p>`;
}

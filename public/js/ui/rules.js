/* js/ui/rules.js: "Against [sponsor]'s rules". Each requirement with OK / Check / Misses and its evidence (from
   lib/fit.js), and for every miss a link that leads straight to the field that fixes it.
   onAsk: the panel sits on the request form, so tier and question fixes scroll within the page (data-jump);
   elsewhere they link to the request form. */
import { esc } from "../lib/util.js";
import { icon } from "./icons.js";

const EVENT_FIX = { minGuests: ["guests", "Update guest numbers"], notice: ["dates", "Check the dates"], need: ["needs", "Add it to what you need"], city: ["city", "Wrong city? Edit it"] };

export function fixFor(row, { ev, listing, onAsk, back }) {
  const r = row.req;
  const backQ = back ? `&back=${encodeURIComponent(back)}` : "";
  const ask = `#/ask/${listing.id}?event=${ev.id}`;
  if (r.type !== "rule") return onAsk ? { jump: `[data-q="${r.id}"]`, label: row.ok === null ? "Answer it" : "Change your answer" } : { href: ask, label: "Answer it in the request" };
  const k = r.rule.kind;
  if (k === "maxTotal") return onAsk ? { jump: "#tiers", label: "Lower your ask, or add a smaller tier" } : null;
  if (k === "wantsMost") return onAsk ? { jump: "#returns", label: "Offer what they want most" } : null;
  if (EVENT_FIX[k]) return { href: `#/events/${ev.id}/check?focus=${EVENT_FIX[k][0]}${backQ}`, label: EVENT_FIX[k][1] };
  return null;
}

export function rulesPanel(e, { sp, ev, listing, onAsk = false, back = "" }) {
  if (!e.rows.length) return "";
  const row = (x) => {
    const state = x.ok === true ? "ok" : x.ok === false ? "no" : "q";
    const word = x.ok === true ? "OK" : x.ok === false ? "Misses" : x.warn ? "Check" : "To answer";
    const fix = x.ok === true ? null : fixFor(x, { ev, listing, onAsk, back });
    const fixHtml = fix ? (fix.jump ? `<button type="button" class="link-btn" data-jump='${esc(fix.jump)}'>${esc(fix.label)} →</button>` : `<a class="link-btn" href="${esc(fix.href)}">${esc(fix.label)} →</a>`) : x.ok === false ? `<span class="muted xs">You can still send it; it'll be marked, never rejected automatically.</span>` : "";
    return `<li class="rule-row ${state}">${icon(state === "ok" ? "check" : state === "no" ? "x" : "info", 16, `ic-${state === "q" ? "q" : state}`)}<span class="stack gap-2"><span><b>${esc(x.req.label)}</b> <span class="rule-word">${word}</span></span><span class="muted xs">${esc(x.evidence)}</span>${fixHtml}</span></li>`;
  };
  const missing = e.rows.filter((x) => x.ok !== true).length;
  return `<div class="panel panel-sm rules-panel" id="rules">
    <div class="row between gap-8"><b class="h4" style="margin:0">Against ${esc(sp)}'s rules</b><span class="badge ${e.misses.length ? "warn" : "ok"}">${e.meets} of ${e.total}</span></div>
    <p class="muted xs">${missing ? `${missing} to look at. Each one links to where you fix it.` : "Everything checks out."}</p>
    <ul class="rule-list">${e.rows.map(row).join("")}</ul>
  </div>`;
}

/* call once from mount(): makes the in-page "jump" fixes scroll to and flash their field */
export function bindJumps(root) {
  root.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-jump]");
    if (!b) return;
    const el = root.querySelector(b.dataset.jump);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
    el.querySelector("input, textarea, button")?.focus({ preventScroll: true });
  });
}

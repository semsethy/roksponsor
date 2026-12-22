/* js/ui/tiers.js: the side-by-side tier table (tiers across; what the sponsor gives, then what it gets, down),
   used on the request form, Review and send, the request pages of both sides, and "We've agreed". */
import { esc, int, num } from "../lib/util.js";
import { icon } from "./icons.js";
import { fmtMoney } from "../lib/format.js";
import { tierTotal } from "../lib/tiers.js";

const keyOf = (x, kind) => (kind === "give" ? x.giveId || "c:" + x.label.toLowerCase() : x.wantId || "c:" + x.label.toLowerCase());

/* opts: { cur, askLabel ("Your ask" | "Asked for"), highlight: tierId (e.g. the agreed tier), sp } */
export function tierTable(tiers, { cur = "USD", askLabel = "Your ask", highlight = null, sp = "The sponsor" } = {}) {
  if (!tiers || !tiers.length) return "";
  const hi = (t) => (highlight ? t.id === highlight : t.main);
  const gives = [], gets = [];
  for (const t of tiers) {
    for (const i of t.items || []) { const k = keyOf(i, "give"); if (!gives.some((g) => g.k === k)) gives.push({ k, label: i.custom ? i.label : i.label.replace(/^GrabCar \/ GrabTuk /, "").replace(/^./, (c) => c.toUpperCase()), custom: i.custom }); }
    for (const r of t.returns || []) { const k = keyOf(r, "get"); if (!gets.some((g) => g.k === k)) gets.push({ k, label: r.label, custom: !r.wantId }); }
  }
  const none = (t) => `<td class="${hi(t) ? "is-main" : ""}"><span class="tt-none" aria-label="No">–</span></td>`;
  const giveCell = (t, g) => {
    const i = (t.items || []).find((x) => keyOf(x, "give") === g.k);
    if (!i) return none(t);
    const cashLike = /^cash$/i.test(i.label);
    return `<td class="${hi(t) ? "is-main" : ""}"><b>${cashLike || !i.qty ? fmtMoney(i.value, cur) : int(i.qty)}</b>${!cashLike && i.qty && i.value ? `<span class="tt-sub">${fmtMoney(i.value, cur)}</span>` : ""}</td>`;
  };
  const getCell = (t, g) => {
    const r = (t.returns || []).find((x) => keyOf(x, "get") === g.k);
    if (!r) return none(t);
    return `<td class="${hi(t) ? "is-main" : ""}">${num(r.qty) > 1 ? `<b>${int(r.qty)}</b>` : icon("check", 16, "tt-yes")}</td>`;
  };
  const span = tiers.length + 1;
  return `<div class="tier-scroll" role="region" aria-label="Compare tiers" tabindex="0">
    <table class="tier-table">
      <thead><tr><th scope="col" class="tt-lead"><span class="sr-only">Item</span></th>${tiers.map((t) => `<th scope="col" class="${hi(t) ? "is-main" : ""}"><span class="tt-name">${esc(t.name || "Untitled tier")}</span><span class="tt-total">${tierTotal(t) ? fmtMoney(tierTotal(t), cur) : "Nothing yet"}</span>${t.main ? `<span class="tt-ask">★ ${esc(askLabel)}</span>` : ""}${highlight === t.id ? `<span class="tt-agreed">${icon("check", 12)} Agreed</span>` : ""}</th>`).join("")}</tr></thead>
      <tbody>
        <tr class="tt-sec"><th scope="colgroup" colspan="${span}">${esc(sp)} gives</th></tr>
        ${gives.map((g) => `<tr><th scope="row">${esc(g.label)}${g.custom ? ` <span class="tag">Your idea</span>` : ""}</th>${tiers.map((t) => giveCell(t, g)).join("")}</tr>`).join("") || `<tr><td colspan="${span}" class="muted small">Nothing yet.</td></tr>`}
        <tr class="tt-sec"><th scope="colgroup" colspan="${span}">${esc(sp)} gets</th></tr>
        ${gets.map((g) => `<tr><th scope="row">${esc(g.label)}</th>${tiers.map((t) => getCell(t, g)).join("")}</tr>`).join("") || `<tr><td colspan="${span}" class="muted small">Nothing yet.</td></tr>`}
      </tbody>
    </table></div>`;
}

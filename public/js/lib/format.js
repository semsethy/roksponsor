/* js/lib/format.js: how listings and items read in short form. */
import { money, int, lcFirst } from "./util.js";

export const shortGive = (g) => g.category === "cash" ? `up to ${money(g.max)}` : lcFirst(g.label.replace(/^[\w]+ \/ [\w]+ /, "").replace(/ with .*$/, "").replace(/^Branded /, ""));
export const givesLine = (l) => (l.gives || []).map(shortGive).join(" · ").replace(/^./, (c) => c.toUpperCase());
export const givesUpTo = (l) => (l.gives || []).reduce((s, g) => s + (Number(g.max) || 0), 0);
export const giveDetail = (g) => {
  if (g.category === "cash") return `${g.detail ? g.detail + " · " : ""}Up to ${money(g.max)}`;
  if (g.maxQty) return `${g.detail ? g.detail + ", " : ""}up to ${int(g.maxQty)} ${g.unit || ""}`.trim();
  return `${g.detail ? g.detail + " · " : ""}worth about ${money(g.value || g.max)}`;
};
export const daysLeftText = (n) => (n == null ? "" : n <= 0 ? "closes today" : `${n} days left`);

/* currency: everything is stored in USD; organizers can show riel instead */
import { CURRENCY } from "../config.js";
export const usd2 = (n) => "$" + (Number(n) || 0).toFixed(2);
export const khr = (usd) => Math.round(((Number(usd) || 0) * CURRENCY.khrPerUsd) / 100) * 100;
export const fmtMoney = (usd, cur = CURRENCY.default) => (cur === "KHR" ? `${khr(usd).toLocaleString("en-US")} ៛` : money(usd));
/* parse what someone typed in the shown currency back to USD */
export const toUsd = (v, cur = CURRENCY.default) => { const n = Number(String(v == null ? "" : v).replace(/[^\d.]/g, "")) || 0; return cur === "KHR" ? Math.round((n / CURRENCY.khrPerUsd) * 100) / 100 : n; };
export const currencySwitch = (cur) => `<div class="cur-switch" role="group" aria-label="Show amounts in">${["USD", "KHR"].map((c) => `<button type="button" data-currency="${c}" aria-pressed="${cur === c}">${c === "USD" ? "$ USD" : "៛ KHR"}</button>`).join("")}</div>`;

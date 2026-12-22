/* js/lib/tiers.js: package tiers in a request. Pure helpers, no DOM.
   A request (or draft) has 1–3 tiers the organizer names; one is "main" (the ask). Each tier has
   items (what the sponsor gives) and returns (what the sponsor gets). The main tier is also copied to
   request.items / request.returns, so rule checks and scoring read one shape. All money is in USD. */
import { uid, num } from "./util.js";

export const MAX_TIERS = 3;
export const tierTotal = (t) => (t?.items || []).reduce((s, i) => s + num(i.value), 0);
export const mainTier = (x) => (x?.tiers || []).find((t) => t.main) || (x?.tiers || [])[0] || null;

/* tiers for any request or draft; older records without tiers get one built from items/returns */
export function tiersOf(x) {
  if (x && Array.isArray(x.tiers) && x.tiers.length) return x.tiers;
  if (!x) return [];
  return [{ id: "t-main", name: "Your ask", main: true, items: x.items || [], returns: (x.returns || []).filter((r) => r.on !== false) }];
}
export const newTier = (name = "New tier") => ({ id: uid("t-"), name, main: false, items: [], returns: [] });

/* a short line for lists: "600 ride codes · pick-up zone · $900 cash" */
export function tierSummary(t, fmt) {
  return (t.items || []).map((i) => (/^cash$/i.test(i.label) ? `${fmt(i.value)} cash` : `${i.qty ? num(i.qty).toLocaleString("en-US") + " " : ""}${i.label.replace(/^GrabCar \/ GrabTuk /, "").replace(/^./, (c) => (i.qty ? c.toLowerCase() : c))}`)).join(" · ");
}

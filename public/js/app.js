/* js/app.js: hash router, sign-in guard, role → first screen, the app chrome and global actions.
   A screen module exports default async (ctx) => ({ title, html, mount(root), chrome?: "app" | "bare" }). */
import * as api from "./api/index.js";
import { topbar, demoBanner } from "./ui/topbar.js";
import { toast, dialog, confirmDialog } from "./ui/overlay.js";
import { errorBox, logo } from "./ui/components.js";
import { esc, $, $$ } from "./lib/util.js";

const R = (pattern, mod, opts = {}) => ({ parts: pattern.split("/").filter(Boolean), mod, ...opts });
const ROUTES = [
  R("", "home", { chrome: "bare", public: true }),
  R("signin", "signin", { chrome: "bare", public: true, guestOnly: true }),
  R("register", "register-role", { chrome: "bare", public: true, guestOnly: true }),
  R("register/:role", "register", { chrome: "bare", public: true, guestOnly: true }),
  /* organizer */
  R("find", "org-find", { role: "organizer", nav: "find" }),
  R("listing/:id", "org-listing", { role: "organizer", nav: "find" }),
  R("ask/:listingId", "org-req-ask", { role: "organizer", nav: "find" }),
  R("ask/:listingId/review", "org-req-review", { role: "organizer", nav: "find" }),
  R("events", "org-events", { role: "organizer", nav: "events" }),
  R("events/new", "org-event-add", { role: "organizer", nav: "events" }),
  R("events/:id/check", "org-event-check", { role: "organizer", nav: "events" }),
  R("requests", "org-requests", { role: "organizer", nav: "requests" }),
  R("requests/:id", "org-request", { role: "organizer", nav: "requests" }),
  R("credits", "org-credits", { role: "organizer", nav: "" }),
  R("profile", "org-profile", { role: "organizer", nav: "profile" }),
  /* both */
  R("ongoing", "ongoing", { role: "any", nav: "requests" }),
  /* sponsor */
  R("dashboard", "sp-dashboard", { role: "sponsor", nav: "dashboard" }),
  R("company", "sp-dashboard", { role: "sponsor", nav: "dashboard" }),
  R("inbox", "sp-inbox", { role: "sponsor", nav: "inbox" }),
  R("inbox/:id", "sp-request", { role: "sponsor", nav: "inbox" }),
  R("my-listing", "sp-listing", { role: "sponsor", nav: "listing" }),
  R("find-events", "sp-find", { role: "sponsor", nav: "find" }),
  R("event/:id", "sp-event", { role: "sponsor", nav: "find" }),
  R("plan", "sp-plan", { role: "sponsor", nav: "" }),
];

function parse() {
  const [path, q] = (location.hash || "#/").slice(1).split("?");
  return { parts: path.split("/").filter(Boolean), query: new URLSearchParams(q || "") };
}
function match(parts) {
  for (const r of ROUTES) {
    if (r.parts.length !== parts.length) continue;
    const params = {};
    if (r.parts.every((p, i) => (p.startsWith(":") ? ((params[p.slice(1)] = decodeURIComponent(parts[i])), true) : p === parts[i]))) return { route: r, params };
  }
  return null;
}
export const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
export async function homeFor(session) {
  if (!session) return "#/";
  return session.user.role === "organizer" ? "#/find" : "#/dashboard";
}

let renderId = 0, current = null;
const app = () => document.getElementById("app");

async function chromeData(session) {
  const sponsor = session.user.role === "sponsor";
  const [reqs, notifications, wallet, billing, budget] = await Promise.all([api.listMyRequests(), api.listNotifications(),
    sponsor ? null : api.getWallet(), sponsor ? api.getBilling() : null, sponsor ? api.getBudget() : null]);
  const reportDue = (r) => r.status === "agreed" && r.event && r.event.start && new Date(r.event.end || r.event.start) < new Date();
  return {
    counts: {
      yourTurn: reqs.filter((r) => r.status === "talking").length,
      toDecide: reqs.filter((r) => r.status === "sent").length,
      ongoing: reqs.filter((r) => r.status === "agreed" && (sponsor || reportDue(r))).length,
    },
    wallet, billing, budget, notifications,
  };
}

export async function render({ keep = false } = {}) {
  const id = ++renderId;
  const { parts, query } = parse();
  const m = match(parts);
  const session = await api.getSession();
  if (!m) return go(await homeFor(session));
  const { route, params } = m;
  if (route.role && !session) return go(`#/signin?next=${encodeURIComponent(location.hash)}`);
  if (route.role && route.role !== "any" && session.user.role !== route.role) return go(await homeFor(session));
  if (route.guestOnly && session) return go(await homeFor(session));

  let view;
  try {
    const mod = await import(`./screens/${route.mod}.js`);
    view = await mod.default({ params, query, session, keep, rerender: () => render({ keep: true }), go });
  } catch (e) {
    console.error(e);
    view = { title: "Error", html: `<main class="page">${errorBox(e.userMessage || e.message || "This page couldn't load.", "reload")}</main>` };
  }
  if (id !== renderId || !view) return;
  const chrome = view.chrome || route.chrome || "app";
  const y = window.scrollY;
  let top = "";
  if (chrome === "app" && session) top = topbar({ session, active: route.nav, ...(await chromeData(session)) });
  if (id !== renderId) return;
  document.title = view.title ? `${view.title} · RokSponsor` : "RokSponsor";
  app().innerHTML = `${demoBanner()}${top}<div id="screen" class="screen-${esc(route.mod)}">${view.html}</div>`;
  current = { view, route };
  if (view.mount) try { view.mount($("#screen")); } catch (e) { console.error(e); }
  if (keep) window.scrollTo(0, y);
  else { window.scrollTo(0, 0); const h = $("#screen h1"); if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); } }
}

/* refresh just the top bar (badges, credits or budget, notifications) after a change */
async function refreshChrome() {
  const session = await api.getSession();
  const header = $(".topbar");
  if (!header || !session || !current) return;
  const tmp = document.createElement("div");
  tmp.innerHTML = topbar({ session, active: current.route.nav, ...(await chromeData(session)) });
  header.replaceWith(tmp.firstElementChild);
}
api.onChange((e) => {
  if (e && e.remote) {
    const busy = document.activeElement && document.activeElement.closest("#screen") && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (!busy && !document.querySelector("dialog[open]")) render({ keep: true }); else refreshChrome();
  } else refreshChrome();
});

/* ---------- global actions ---------- */
function closePops(except) { $$(".pop").forEach((p) => { if (p !== except) { p.hidden = true; const b = p.previousElementSibling; if (b) b.setAttribute("aria-expanded", "false"); } }); }
document.addEventListener("click", async (e) => {
  const a = e.target.closest("[data-action]");
  if (!e.target.closest(".pop-wrap")) closePops();
  if (!a) return;
  const act = a.dataset.action;
  if (act === "toggle-notifs" || act === "toggle-menu") {
    const pop = a.nextElementSibling; const open = pop.hidden;
    closePops(pop); pop.hidden = !open; a.setAttribute("aria-expanded", String(open));
  } else if (act === "read-notifs") { await api.markNotificationsRead(); }
  else if (act === "sign-out") { await api.signOut(); go("#/"); toast("You're signed out."); }
  else if (act === "reset-demo") {
    if (await confirmDialog("Reset the demo?", "This puts every event, listing and request back the way the demo started, in this browser.", { ok: "Reset demo" })) {
      await api.resetDemo(); (await import("./ai-client.js")).clearCache(); toast("Demo reset."); render();
    }
  } else if (act === "switch-account") switchAccount();
  else if (act === "reload") render({ keep: true });
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePops(); });

export async function switchAccount() {
  const list = await api.listDemoAccounts();
  const group = (role, title) => `<h3 class="h4">${title}</h3><div class="acct-list">${list.filter((a) => a.role === role).map((a) => `<button type="button" class="acct" data-user="${a.userId}">${logo({ kind: role, color: a.color, mark: a.mark }, "sm")}<span><b>${esc(a.orgName)}</b><span class="muted small">${esc(a.name)} · ${esc(a.email)}</span></span></button>`).join("")}</div>`;
  const { el, close } = dialog("Switch demo account", `<p class="muted">Every demo account shares the password <b>demo1234</b>. Tip: open a second tab and sign in as the other side to see changes arrive live.</p>${group("organizer", "Organizers")}${group("sponsor", "Sponsors")}`, { wide: true });
  el.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-user]");
    if (!b) return;
    const s = await api.signInDemo(b.dataset.user);
    close(); toast(`Signed in as ${esc(s.org.name)}.`);
    go(await homeFor(s));
  });
}

window.addEventListener("hashchange", () => render());
render();

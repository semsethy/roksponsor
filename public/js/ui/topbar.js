/* js/ui/topbar.js: the role-aware top bar with notifications and the profile menu, plus the demo banner. */
import { esc, ago, money } from "../lib/util.js";
import { icon } from "./icons.js";
import { logo } from "./components.js";
import { lastSource } from "../ai-client.js";
import { DEMO } from "../config.js";

export function topbar({ session, active, counts, wallet, billing, budget, notifications }) {
  const { user, org } = session;
  const sponsor = user.role === "sponsor";
  const tabs = sponsor
    ? [["dashboard", "Dashboard", "#/dashboard", 0], ["inbox", "Requests", "#/inbox", counts.toDecide], ["listing", "My listing", "#/my-listing", 0], ["find", "Find events", "#/find-events", 0]]
    : [["find", "Find sponsors", "#/find", 0], ["events", "My events", "#/events", 0], ["requests", "My requests", "#/requests", counts.yourTurn + counts.ongoing]];
  const menu = sponsor ? [["dashboard", "Company dashboard", "#/dashboard"], ["plan", "Plan and billing", "#/plan"]] : [["profile", "Edit profile", "#/profile"], ["credits", "Credits", "#/credits"]];
  const unread = notifications.filter((n) => !n.read).length;
  const money_ = sponsor
    ? `<a class="tb-pill" href="#/plan" title="Your plan and budget left">${icon("wallet", 16, "green")}<span>${esc(billing?.current?.name || "Explorer")} plan</span></a>`
    : `<a class="tb-pill ${wallet && wallet.fc < wallet.perRequest ? "low" : ""}" href="#/credits" title="FlowCredits: ${wallet ? wallet.perRequest : 10} FC sends one request">${icon("wallet", 16, "green")}<span>${wallet ? wallet.fc : 0} credits</span></a>`;
  return `
  <header class="topbar">
    <div class="tb-in">
      <a class="brand" href="${sponsor ? "#/dashboard" : "#/find"}" aria-label="RokSponsor home"><span class="brand-mark">${icon("logo", 18)}</span><span class="brand-name">RokSponsor</span></a>
      <nav class="tb-tabs" aria-label="Main">${tabs.map(([id, label, href, badge]) => `<a class="tb-tab ${active === id ? "on" : ""}" href="${href}" ${active === id ? 'aria-current="page"' : ""}>${label}${badge ? `<span class="badge">${badge}</span>` : ""}</a>`).join("")}</nav>
      <div class="tb-tools">
        ${money_}
        <div class="pop-wrap">
          <button type="button" class="tb-bell" data-action="toggle-notifs" aria-label="Notifications${unread ? `, ${unread} new` : ""}" aria-haspopup="true" aria-expanded="false">${icon("bell", 20)}${unread ? '<span class="dot-new"></span>' : ""}</button>
          <div class="pop notifs" hidden role="dialog" aria-label="Notifications">
            <div class="pop-head"><b>Notifications</b>${unread ? `<button type="button" class="link-btn" data-action="read-notifs">Mark all read</button>` : ""}</div>
            ${notifications.length ? notifications.map((n) => `<a class="notif ${n.read ? "" : "new"}" href="${esc(n.href || "#")}"><span>${esc(n.text)}</span><span class="muted small">${ago(n.at)}</span></a>`).join("") : `<p class="muted small pad">Nothing yet. You'll see updates on your requests here.</p>`}
            <p class="pop-foot muted small">${icon("telegram", 14)} Telegram notifications come with the bot.</p>
          </div>
        </div>
        <div class="pop-wrap">
          <button type="button" class="tb-me" data-action="toggle-menu" aria-haspopup="menu" aria-expanded="false">
            ${logo(org, "sm")}<span class="tb-me-t"><b>${esc(org.name)}</b><span>${sponsor ? "Sponsor" : "Organizer"}</span></span>${icon("chevron-down", 16)}
          </button>
          <div class="pop menu" hidden role="menu">
            ${menu.map(([id, label, href]) => `<a role="menuitem" class="menu-item ${active === id ? "on" : ""}" href="${href}">${label}</a>`).join("")}
            <button type="button" role="menuitem" class="menu-item" data-action="switch-account">Switch demo account</button>
            <div class="menu-sep"></div>
            <button type="button" role="menuitem" class="menu-item muted" data-action="sign-out">Sign out</button>
          </div>
        </div>
      </div>
    </div>
  </header>`;
}

export const demoBanner = () => DEMO.banner ? `<div class="demo-banner" role="note">${icon("info", 14)}<span><b>Demo</b><span class="hide-sm"> · data lives in this browser · AI ${lastSource === "service" ? "from the AI service" : "runs in demo mode"} · open a second tab to be the other side</span></span><button type="button" class="link-btn" data-action="switch-account">Switch account</button><button type="button" class="link-btn" data-action="reset-demo">Reset demo</button></div>` : "";

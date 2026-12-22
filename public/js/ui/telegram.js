/* js/ui/telegram.js: "Connect Telegram" for a person (deep link t.me/<bot>?start=<one-time token>), with the typed
   username as a fallback. Shows "✓ Connected" once the bot has linked the account (telegram_links has a row).
   Until the bot exists, a clearly labelled demo button stands in for it. */
import * as api from "../api/index.js";
import { esc, attr } from "../lib/util.js";
import { icon } from "./icons.js";
import { toast } from "./overlay.js";

export function telegramBlock(user, { usernameId = "tg-user", phoneId = "tg-phone", showPhone = true } = {}) {
  const t = user.telegram || {};
  const waiting = !!t.pendingToken && !t.linked;
  return `
  <div class="tg-block" data-tg>
    ${t.linked ? `<div class="tg-ok">${icon("check", 18)}<span><b>Telegram connected</b>${t.username ? ` as @${esc(t.username)}` : ""}. Sponsors reach you there, and you get updates from the bot.</span></div>`
      : `<div class="tg-connect">
          <span class="tg-ic">${icon("telegram", 20)}</span>
          <span class="grow stack gap-6"><b>${waiting ? "Waiting for Telegram…" : "Connect Telegram"}</b><span class="muted small">${waiting ? "Press Start in the chat that opened with the RokSponsor bot. This page updates when it's done." : "One tap opens the RokSponsor bot. Press Start and you're linked: no codes to copy."}</span></span>
          <a class="btn ${waiting ? "btn-ghost" : "btn-tg"}" data-tg-connect href="#" target="_blank" rel="noopener">${waiting ? "Open again" : "Connect"}</a>
        </div>
        ${waiting ? `<button type="button" class="demo-btn" data-tg-sim>${icon("info", 14)}Demo: pretend the bot linked my account</button>` : ""}`}
    <div class="grid-2">
      <label class="mini-label">Telegram username${t.linked ? "" : " (or type it)"}<input class="input" id="${usernameId}" value="${attr(t.username ? "@" + t.username : "")}" placeholder="@yourname" autocomplete="off"></label>
      ${showPhone ? `<label class="mini-label">Phone (optional)<input class="input" id="${phoneId}" value="${attr(t.phone || "")}" placeholder="+855 12 345 678" inputmode="tel"></label>` : ""}
    </div>
  </div>`;
}

export function bindTelegram(root, onChange) {
  root.addEventListener("click", async (e) => {
    const c = e.target.closest("[data-tg-connect]");
    if (c) {
      e.preventDefault();
      const { url } = await api.createTelegramLink("user");
      window.open(url, "_blank", "noopener");
      toast("Telegram opened. Press Start in the bot chat to finish.");
      onChange && onChange();
    }
    if (e.target.closest("[data-tg-sim]")) { await api.demoSimulateBot("user"); toast("Telegram connected (demo)."); onChange && onChange(); }
  });
}

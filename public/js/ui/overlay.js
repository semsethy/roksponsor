/* js/ui/overlay.js: toasts and dialogs. */
import { esc } from "../lib/util.js";
import { icon } from "./icons.js";

export function toast(message, { undo, tone = "" } = {}) {
  const host = document.getElementById("toasts");
  const t = document.createElement("div");
  t.className = `toast ${tone}`;
  t.innerHTML = `<span>${message}</span>${undo ? `<button type="button" class="toast-btn">Undo</button>` : ""}`;
  if (undo) t.querySelector("button").onclick = () => { undo(); t.remove(); };
  host.append(t);
  setTimeout(() => t.classList.add("out"), undo ? 6500 : 3500);
  setTimeout(() => t.remove(), undo ? 7000 : 4000);
}

/* opens a modal dialog. html is the body; returns { el, close }. Buttons with data-close close it. */
export function dialog(title, html, { wide = false, onClose } = {}) {
  const d = document.createElement("dialog");
  d.className = `dlg ${wide ? "wide" : ""}`;
  d.innerHTML = `<div class="dlg-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon("x", 18)}</button></div><div class="dlg-body">${html}</div>`;
  document.body.append(d);
  const close = () => { d.close(); d.remove(); if (onClose) onClose(); };
  d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("[data-close]")) close(); });
  d.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  d.showModal();
  const f = d.querySelector("textarea, input, .btn-primary, .btn-dark");
  if (f) f.focus();
  return { el: d, close };
}

export function confirmDialog(title, body, { ok = "Yes", danger = false } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const { el, close } = dialog(title, `<p class="muted">${body}</p><div class="dlg-actions"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn ${danger ? "btn-danger" : "btn-dark"}" data-ok>${esc(ok)}</button></div>`, { onClose: () => { if (!answered) resolve(false); } });
    el.querySelector("[data-ok]").onclick = () => { answered = true; resolve(true); close(); };
  });
}

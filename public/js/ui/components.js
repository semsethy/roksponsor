/* js/ui/components.js: shared pieces. They return HTML strings; screens bind events after rendering. */
import { esc, ago, money, int, plural } from "../lib/util.js";
import { STATUS, SPINE } from "../config.js";
import { icon } from "./icons.js";
import { bandLabel, bandClass } from "../lib/fit.js";

/* a company or organization mark: square for sponsors, round for organizers */
export const logo = (org, size = "md") => org ? `<span class="logo logo-${size} ${org.kind === "organizer" ? "round" : ""}" style="background:${esc(org.color || "#0F1A16")}" aria-hidden="true">${esc(org.mark || "?")}</span>` : "";
export const initials = (name) => String(name || "?").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
export const avatar = (name, color = "#0F1A16", size = "md") => `<span class="logo logo-${size} round" style="background:${esc(color)}" aria-hidden="true">${esc(initials(name))}</span>`;

/* the purple tag: only ever on AI output, so people know what to check */
export const aiTag = (text = "Suggested", { title = "" } = {}) => `<span class="ai-tag" ${title ? `title="${esc(title)}"` : ""}>${icon("sparkle", 12)}${esc(text)}</span>`;
export const fromProposal = (page, what = "proposal") => aiTag(page ? `From your ${what} · p.${page}` : `From your ${what}`);
export const missingTag = (text = "Not in your proposal") => `<span class="tag-missing">${esc(text)}</span>`;

export const statusPill = (status, { noReply } = {}) => noReply ? `<span class="pill st-noreply">No reply</span>` : `<span class="pill ${STATUS[status]?.cls || ""}">${esc(STATUS[status]?.label || status)}</span>`;
export const fitPill = (band, extra = "") => `<span class="pill-sm ${bandClass(band)}">${bandLabel(band)}</span>${extra ? `<span class="muted small">${esc(extra)}</span>` : ""}`;
export const demoTag = () => `<span class="demo-tag" title="Real company, made-up offer">Demo data</span>`;

/* Sent → Opened → Talking → Agreed → Done, with dates from the status history */
export function progress(r) {
  const at = {};
  for (const h of r.history || []) at[h.to] = h.at;
  let cur = r.status;
  if (cur === "not_a_fit" || cur === "withdrawn") cur = [...SPINE].reverse().find((s) => at[s]) || "sent";
  const idx = SPINE.indexOf(cur);
  return `<ol class="progress" aria-label="Progress">${SPINE.map((s, i) => {
    const done = i < idx || (i === idx && s === "done");
    const now = i === idx && s !== "done";
    return `<li class="${done ? "done" : now ? "now" : ""}" ${now ? 'aria-current="step"' : ""}><span class="bar"></span><span class="lbl"><span class="dot">${done ? icon("check", 13) : now ? "<i></i>" : ""}</span>${STATUS[s].label}</span><span class="when">${at[s] && i <= idx ? ago(at[s]) : ""}</span></li>`;
  }).join("")}</ol>`;
}

/* request steps 1–2 */
export const stepper = (steps, current) => `<ol class="stepper" aria-label="Steps">${steps.map((s, i) => `<li class="${i < current ? "done" : i === current ? "now" : ""}" ${i === current ? 'aria-current="step"' : ""}><span class="bar"></span><span class="lbl"><span class="num">${i < current ? icon("check", 13) : i + 1}</span>${esc(s)}</span></li>`).join("")}</ol>`;

export const kv = (label, value, action = "") => `<div class="kv"><span class="k">${esc(label)}</span><span class="v">${value}</span>${action}</div>`;
export const nextBox = (html, tone = "green") => `<p class="next-box ${tone}">${icon("arrow-right", 20)}<span><b>Next:</b> ${html}</span></p>`;
export const aiNote = (html, extra = "") => `<div class="ai-note">${icon("sparkle", 20)}<span>${html}</span>${extra}</div>`;
export const infoNote = (title, body, tone = "ai") => `<div class="side-note ${tone}"><b>${esc(title)}</b><span>${body}</span></div>`;

/* states */
export const loading = (label = "Loading…") => `<div class="state state-loading" role="status"><span class="spinner" aria-hidden="true"></span><span>${esc(label)}</span></div>`;
export const skeleton = (lines = 3) => `<div class="skeleton" aria-hidden="true">${Array.from({ length: lines }, (_, i) => `<span style="width:${90 - i * 12}%"></span>`).join("")}</div>`;
export const empty = (title, body, cta = "", ic = "file") => `<div class="state state-empty"><span class="state-ic">${icon(ic, 26)}</span><b>${esc(title)}</b><p>${body}</p>${cta}</div>`;
export const errorBox = (msg, retryAction = "") => `<div class="state state-error" role="alert"><span class="state-ic err">${icon("alert", 24)}</span><b>Something went wrong</b><p>${esc(msg)}</p>${retryAction ? `<button type="button" class="btn btn-ghost" data-action="${retryAction}">${icon("refresh", 16)}Try again</button>` : ""}</div>`;

export const contactCard = (person, mark, color, sub) => `<div class="person">${avatar(person, color)}<span><b>${esc(person)}</b><span class="muted small">${esc(sub)}</span></span></div>`;

export function contactButtons({ telegram, phone, email }, { primary = true } = {}) {
  return `<div class="contact-btns">
    ${telegram ? `<a class="btn ${primary ? "btn-tg" : "btn-ghost"} btn-block" href="https://t.me/${esc(telegram)}" target="_blank" rel="noopener">${icon("telegram", 18)}Message on Telegram</a>` : ""}
    ${phone ? `<a class="btn btn-ghost btn-block" href="tel:${esc(phone.replace(/\s/g, ""))}">${icon("phone", 18)}Call</a>` : ""}
    ${email ? `<a class="btn btn-ghost btn-block" href="mailto:${esc(email)}">${icon("mail", 18)}Email</a>` : ""}
  </div>`;
}

export const cover = (src, alt = "", cls = "") => src ? `<img class="cover ${cls}" src="${esc(src)}" alt="${esc(alt)}" loading="lazy">` : `<span class="cover cover-blank ${cls}" aria-hidden="true">${icon("image", 22)}</span>`;
export const itemsLine = (items) => (items || []).map((i) => `${i.qty ? int(i.qty) + " " : ""}${esc(i.label.replace(/^GrabCar \/ GrabTuk ride codes$/, "ride codes"))}${i.value ? ` (${money(i.value)})` : ""}`).join(" · ");
export const returnsLine = (returns) => (returns || []).filter((r) => r.on !== false).map((r) => `${r.qty > 1 ? r.qty + " " : ""}${esc(r.qty > 1 ? r.label.replace(/post$/i, "posts") : r.label)}${r.starred || r.wantStar ? " ★" : ""}`).join(" · ");
export const reqCountLine = (statuses) => { if (!statuses.length) return "No requests yet"; const t = statuses.filter((s) => s === "talking").length, a = statuses.filter((s) => s === "agreed" || s === "done").length; return `${plural(statuses.length, "request")}${t ? ` · ${t} talking` : ""}${a ? ` · ${a} agreed` : ""}`; };

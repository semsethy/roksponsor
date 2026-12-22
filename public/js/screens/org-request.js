/* One request, organizer side. Org-talking (status timeline, the sponsor's contact, "We've agreed") and
   Org-report (after the event: numbers and photos, AI writes the summary, "Send report" closes it). */
import * as api from "../api/index.js";
import * as ai from "../ai-client.js";
import { esc, attr, ago, money, int, num, daysUntil, fmtTs } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { nextBox, kv, aiTag, contactButtons, contactCard, empty, infoNote } from "../ui/components.js";
import { toast, confirmDialog } from "../ui/overlay.js";
import { followUpsPanel, bindAgents } from "../ui/agents.js";
import { requestHeader, whatSent, historyPanel, agreeDialog, agreedCard, spName, atOf, returnsFor } from "./_request-common.js";
import { PRICING } from "../config.js";

let R = null; // report form state, kept across re-renders of the same request

export default async function orgRequest({ params, session, keep, rerender, go }) {
  const r = await api.getRequest(params.id);
  const followUps = r && ["sent", "opened"].includes(r.status) ? (await api.listApprovals().catch(() => [])).filter((a) => a.requestId === r.id) : [];
  if (!r) return { title: "Request", html: `<main class="page page-narrow">${empty("Request not found", "It may have been removed.", `<a class="btn btn-dark" href="#/requests">My requests</a>`)}</main>` };
  const sp = spName(r);
  const c = r.sponsor.contact || {};
  const s = r.status;
  const talkAt = atOf(r, "talking");
  const evDays = daysUntil(r.event.end || r.event.start);

  const next = {
    sent: r.noReply ? nextBox(`${esc(sp)} hasn't opened it in ${PRICING.credits.unopenedRefundDays} days, so your ${r.paidFc || PRICING.credits.perRequest} FC came back. You can withdraw it and ask another sponsor.`, "warn") : nextBox(`wait for ${esc(sp)} to open it. You'll be told when they do; they usually reply in ${r.sponsor.replyDays || 3} days.`, "grey"),
    opened: nextBox(`${esc(sp)} opened your request ${ago(atOf(r, "opened"))}. If they're interested, they message you on Telegram.`, "grey"),
    talking: nextBox(`agree the details with ${esc(sp)} on Telegram, then either of you presses “We've agreed”.`),
    agreed: nextBox(evDays > 0 ? `run your event (${evDays} days to go), then send ${esc(sp)} a short report with photos. That closes the sponsorship.` : `send ${esc(sp)} a short report with photos. That closes the sponsorship.`),
    done: nextBox(`nothing. The report is sent and the sponsorship is closed. Thank you!`),
    not_a_fit: nextBox(`${esc(sp)} said it's not a fit this time. Try another sponsor for ${esc(r.event.name)}.`, "grey"),
    withdrawn: nextBox(`nothing. You withdrew this request.`, "grey"),
  }[s];

  /* ---------- report form (agreed) ---------- */
  if (s === "agreed" && (!keep || !R || R.id !== r.id)) {
    R = { id: r.id, guests: "", numbers: r.items.filter((i) => i.qty).map((i) => ({ label: `${i.label.replace(/^[\w]+ \/ [\w]+ /, "").replace(/^./, (x) => x.toUpperCase())} used`, value: "" })), proofs: returnsFor(r).filter((x) => x.on !== false).map((x) => ({ label: x.label, done: true, photo: null, link: "" })), summary: "", summaryAi: false };
  }
  const reportForm = () => `
    <section class="panel" id="report">
      <div class="stack gap-6"><h2 class="h2">Send your report</h2><p class="muted">Add the numbers and a photo for each thing ${esc(sp)} got. AI writes the summary; you check it and send.</p></div>
      <div class="grid-2">
        <label class="mini-label">Guests who came<input class="input" data-r="guests" inputmode="numeric" value="${attr(R.guests)}" placeholder="Expected ${int(r.event.guests)}"></label>
        ${R.numbers.map((n, i) => `<label class="mini-label">${esc(n.label)}<input class="input" data-rn="${i}" inputmode="numeric" value="${attr(n.value)}"></label>`).join("")}
      </div>
      <span class="field-label">Proof for each thing ${esc(sp)} got</span>
      <div class="stack gap-8">${R.proofs.map((p, i) => `
        <div class="proof">
          <input type="checkbox" data-rp="${i}" ${p.done ? "checked" : ""} aria-label="${attr(p.label)} delivered">
          <span class="grow">${esc(p.label)}</span>
          ${/post/i.test(p.label) ? `<input class="input proof-link" data-rl="${i}" value="${attr(p.link)}" placeholder="Link to the post" aria-label="Link to the post">` : p.photo ? `<span class="photo-chip">${p.preview ? `<img src="${attr(p.preview)}" alt="">` : icon("image", 16)}<span class="xs ellipsis">${esc(p.photo)}</span></span>` : `<label class="btn btn-ghost btn-sm">+ Add photo<input type="file" accept="image/*" class="sr-only" data-rf="${i}"></label>`}
        </div>`).join("")}</div>
      <div class="field">
        <div class="field-head"><label for="rep-note" class="field-label">Report summary</label><span class="row gap-8"><span id="rep-tag">${R.summaryAi ? aiTag("Written by AI from your numbers and photos") : ""}</span><button type="button" class="btn btn-ai btn-sm" data-action="draft-report">${icon("sparkle", 14)}${R.summary ? "Rewrite" : "Write it for me"}</button></span></div>
        <textarea class="textarea" id="rep-note" rows="4" placeholder="Add the numbers above, then let AI write it, or write your own.">${esc(R.summary)}</textarea>
      </div>
      <div class="form-error" hidden role="alert"></div>
      <button type="button" class="btn btn-dark btn-lg" style="align-self:flex-start" data-action="send-report">Send report to ${esc(sp)}</button>
    </section>`;

  const reportView = () => `
    <section class="panel">
      <h2 class="h2">Your report</h2>
      <div>${r.report.guests ? kv("Guests", int(r.report.guests)) : ""}${(r.report.numbers || []).filter((n) => n.value).map((n) => kv(n.label, int(n.value))).join("")}${(r.report.proofs || []).length ? kv("Proof", r.report.proofs.filter((p) => p.done).map((p) => esc(p.label) + (p.photo ? " · photo" : p.link ? " · link" : "")).join("<br>")) : ""}${kv("Summary", esc(r.report.summary))}</div>
      <p class="muted small">Sent ${fmtTs(r.report.sentAt)}.</p>
    </section>`;

  const contact = () => `${contactCard(c.name, "", r.sponsor.color, `${c.role || ""}${c.telegram ? ` · @${c.telegram}` : ""}`)}${contactButtons({ telegram: c.telegram, phone: c.phone, email: c.email })}`;

  const aside = () => {
    if (s === "sent" || s === "opened") return `
      <div class="panel panel-sm"><h2 class="h3">While you wait</h2>
        <p class="muted small">${esc(sp)}'s contact details show once they're interested and message you. Usually within ${r.sponsor.replyDays || 3} days.</p>
        ${contactCard(c.name, "", r.sponsor.color, c.role || "Reads your request")}
        <button type="button" class="btn btn-ghost btn-block" data-action="withdraw">Withdraw this request</button></div>`;
    if (s === "talking") return `
      <div class="panel panel-sm"><h2 class="h3">What to do now</h2>
        <p><b>${esc(sp)} messaged you on Telegram</b> ${ago(talkAt)}${r.talkMode === "desk" ? ", from their partnerships desk" : ""}.</p>
        ${contact()}
        <div class="hr"></div>
        <p class="muted small">Agreed on the details? Press this so you both have a record. ${esc(sp)} is told and can undo it.</p>
        <button type="button" class="btn btn-dark btn-lg btn-block" data-action="agree">We've agreed</button>
        <button type="button" class="btn btn-link" style="align-self:center" data-action="withdraw">Withdraw this request</button></div>`;
    if (s === "agreed" || s === "done") return `
      <div class="panel panel-sm"><h2 class="h3">What you agreed</h2>${agreedCard(r, "organizer", session.user)}${contact()}</div>`;
    if (s === "not_a_fit") return `<div class="panel panel-sm"><h2 class="h3">Try another sponsor</h2><p class="muted small">Your event is saved, so the next request takes a minute.</p><a class="btn btn-dark btn-block" href="#/find?event=${r.eventId}">Find another sponsor</a></div>`;
    return `<div class="panel panel-sm"><a class="btn btn-dark btn-block" href="#/find?event=${r.eventId}">Find a sponsor</a></div>`;
  };

  return {
    title: `${r.event.name} · ${r.sponsor.name}`,
    html: `
    <main class="page">
      <a class="back" href="#/requests">← My requests</a>
      ${requestHeader(r, { side: "organizer", next })}
      <div class="cols">
        <div class="col-main">
          ${followUpsPanel(followUps, { compact: true })}
          ${s === "not_a_fit" && r.decline?.text ? `<section class="panel"><h2 class="h2">${esc(sp)}'s message</h2><blockquote class="quote">${esc(r.decline.text)}</blockquote></section>` : ""}
          ${s === "agreed" ? reportForm() : ""}
          ${s === "done" && r.report ? reportView() : ""}
          ${whatSent(r, { viewer: session.user })}
        </div>
        <aside class="col-side">${aside()}${historyPanel(r, "organizer")}</aside>
      </div>
    </main>`,
    mount(root) {
      bindAgents(root, rerender);
      const refresh = () => rerender();
      root.addEventListener("input", (e) => {
        if (!R) return;
        const t = e.target;
        if (t.dataset.r === "guests") R.guests = t.value;
        if (t.dataset.rn != null) R.numbers[t.dataset.rn].value = t.value;
        if (t.dataset.rl != null) R.proofs[t.dataset.rl].link = t.value;
        if (t.id === "rep-note") { R.summary = t.value; if (R.summaryAi) { R.summaryAi = false; root.querySelector("#rep-tag").innerHTML = ""; } }
      });
      root.addEventListener("change", (e) => {
        if (!R) return;
        const t = e.target;
        if (t.dataset.rp != null) R.proofs[t.dataset.rp].done = t.checked;
        if (t.dataset.rf != null && t.files[0]) { const p = R.proofs[t.dataset.rf]; p.photo = t.files[0].name; p.preview = URL.createObjectURL(t.files[0]); p.done = true; refresh(); }
      });
      root.addEventListener("click", async (e) => {
        const a = e.target.closest("[data-action]");
        if (!a) return;
        const act = a.dataset.action;
        if (act === "agree") agreeDialog(r, "organizer", refresh, session.user);
        if (act === "undo-agreed") { await api.undoAgreed(r.id); toast(`Undone. You're back to talking with ${esc(sp)}.`); refresh(); }
        if (act === "withdraw") {
          if (await confirmDialog("Withdraw this request?", `${esc(sp)} is told you withdrew it. ${s === "sent" ? "If they haven't opened it, your credits come back." : ""}`, { ok: "Withdraw", danger: true })) { await api.withdrawRequest(r.id); toast("Request withdrawn."); refresh(); }
        }
        if (act === "draft-report") {
          a.disabled = true; a.innerHTML = `<span class="spinner ai"></span>Writing…`;
          const { data } = await ai.draftReport({ requestId: r.id, guests: num(R.guests), numbers: R.numbers, proofs: R.proofs });
          R.summary = data.text; R.summaryAi = true; refresh();
        }
        if (act === "send-report") {
          const err = root.querySelector(".form-error");
          if (!R.summary.trim()) { err.hidden = false; err.textContent = "Add a short summary, or let AI write it from your numbers."; return; }
          a.disabled = true;
          try {
            await api.sendReport(r.id, { guests: num(R.guests), numbers: R.numbers, proofs: R.proofs.map(({ preview, ...p }) => p), summary: R.summary });
            R = null; toast(`Report sent. The sponsorship with ${esc(sp)} is done.`); refresh();
          } catch (ex) { err.hidden = false; err.textContent = ex.userMessage || ex.message; a.disabled = false; }
        }
      });
    },
  };
}

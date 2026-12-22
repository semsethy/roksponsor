/* Org-req-review: request step 2. The tier table, an AI-written note, Telegram (asked once, then saved), and
   "Send to [sponsor]". Sending costs FlowCredits (PRICING.credits.perRequest); with too few, it leads to Credits and back. */
import * as api from "../api/index.js";
import * as ai from "../ai-client.js";
import { esc, attr, int, fmtRange, fileSize, ago } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { stepper, kv, aiTag, infoNote } from "../ui/components.js";
import { toast } from "../ui/overlay.js";
import { evaluate } from "../lib/fit.js";
import { fmtMoney, currencySwitch } from "../lib/format.js";
import { mainTier, tierTotal } from "../lib/tiers.js";
import { tierTable } from "../ui/tiers.js";
import { CURRENCY } from "../config.js";
import { telegramBlock, bindTelegram } from "../ui/telegram.js";
import { PRICING } from "../config.js";

export default async function orgReqReview({ params, query, session, rerender, go }) {
  const eventId = query.get("event");
  const [listing, ev, draft, wallet] = await Promise.all([api.getListing(params.listingId), api.getEvent(eventId), api.getRequestDraft(eventId, params.listingId), api.getWallet()]);
  if (!listing || !ev) { go("#/find"); return null; }
  if (!draft || !draft.tiers || !draft.tiers.length) { go(`#/ask/${params.listingId}?event=${eventId}`); return null; }
  const sp = listing.org.short || listing.org.name;
  const cur = session.user.currency || CURRENCY.default;
  const M = (usd) => fmtMoney(usd, cur);
  const main = mainTier(draft);
  const total = tierTotal(main);
  const e = evaluate(ev, listing, { ...draft, items: main.items, returns: main.returns });
  const starred = listing.wants.filter((w) => w.starred);
  const gotStar = starred.filter((w) => main.returns.some((r) => r.wantId === w.id)).length;
  const cost = PRICING.credits.perRequest, canPay = wallet.fc >= cost;
  const self = `#/ask/${params.listingId}/review?event=${eventId}`;
  const maxRule = listing.requirements.find((r) => r.rule?.kind === "maxTotal");
  const within = !maxRule || total <= maxRule.rule.value;
  const files = draft.files || [...(ev.proposal ? [{ name: ev.proposal.name, size: ev.proposal.size, kind: "Proposal" }] : []), ...(ev.photos || [])];
  const user = session.user;
  const answers = listing.requirements.filter((r) => r.type !== "rule").map((r) => `${esc(r.label)}${/[?:]$/.test(r.label) ? "" : ":"} <b>${esc(draft.answers?.[r.id] ? (draft.answers[r.id] === "yes" ? "Yes" : draft.answers[r.id] === "no" ? "No" : draft.answers[r.id]) : "Not answered")}</b>`);
  const askHref = `#/ask/${listing.id}?event=${ev.id}`;

  return {
    title: `Request to ${listing.org.name}`,
    html: `
    <main class="page">
      <a class="back" href="#/listing/${listing.id}?event=${ev.id}">← ${esc(listing.org.name)}</a>
      <div class="page-head"><h1 class="h1">Request to ${esc(listing.org.name)}</h1><p class="lead">For <b class="ink">${esc(ev.name)}</b> · ${esc(sp)}'s listing closes in ${listing.closes} days</p></div>
      ${stepper(["What you ask", "Review and send"], 1)}
      <div class="cols">
        <section class="panel col-main">
          <div class="stack gap-6"><h2 class="h2">Check it, then send</h2><p class="muted">This is what ${esc(sp)} will see.</p></div>
          <div>
            ${kv("Event", `<b>${esc(ev.name)}</b><br>${fmtRange(ev.start, ev.end)} · ${esc(ev.venue)}, ${esc(ev.city)}`, `<a class="act" href="#/events/${ev.id}/check">Edit</a>`)}
            ${kv("Audience", `${int(ev.guests)} ${esc((ev.audience || "guests").toLowerCase())}${ev.age ? `, mostly ${esc(ev.age)}` : ""}${ev.guestsLast ? ` · ${int(ev.guestsLast)} came last time` : ""}`, `<a class="act" href="#/events/${ev.id}/check">Edit</a>`)}
            ${kv(draft.tiers.length > 1 ? "Your tiers" : "You ask for", `<b>★ ${esc(main.name)} · ${M(total)}</b>${draft.tiers.length > 1 ? ` <span class="muted">· plus ${draft.tiers.length - 1} other tier${draft.tiers.length > 2 ? "s" : ""}</span>` : ""}`, `<a class="act" href="${askHref}">Edit</a>`)}
            ${answers.length ? kv(`${sp} asked`, answers.join("<br>"), `<a class="act" href="${askHref}">Edit</a>`) : ""}
          </div>
          ${tierTable(draft.tiers, { cur, sp })}
          <h3 class="h4" style="margin:0">Files ${esc(sp)} can open</h3>
          <div id="files">${files.map((f, i) => `<div class="file-chip"><span class="file-ic">${f.name.split(".").pop().slice(0, 4).toUpperCase()}</span><span class="grow stack"><b class="ellipsis">${esc(f.name)}</b><span class="muted xs">${esc(f.kind || "File")}${f.size ? " · " + fileSize(f.size) : ""}</span></span><button type="button" class="btn btn-ghost btn-sm" data-file-x="${i}">Remove</button></div>`).join("") || `<p class="muted small">No files attached.</p>`}</div>
          <label class="btn btn-ghost" style="align-self:flex-start">+ Add photos or last year's report<input type="file" class="sr-only" id="add-file" accept=".pdf,.jpg,.jpeg,.png,.pptx,.docx"></label>
          <div class="field">
            <div class="field-head"><label for="note" class="field-label">A short note to ${esc(sp)}</label><span class="row gap-8"><span id="note-tag">${draft.noteAi ? aiTag(`Written by AI for ${sp}`) : ""}</span><button type="button" class="btn btn-ai btn-sm" data-action="rewrite">${icon("sparkle", 14)}${draft.note ? "Rewrite" : "Write it for me"}</button></span></div>
            <textarea class="textarea" id="note" rows="4" maxlength="600" placeholder="${draft.note ? "" : "AI is writing a short note…"}">${esc(draft.note || "")}</textarea>
          </div>
          <div class="stack gap-6"><b>How ${esc(sp)} can reach you</b><span class="muted small">Asked once, then saved to your profile. ${esc(sp)} only sees it if they're interested.</span></div>
          <div id="tg">${telegramBlock(user)}</div>
          <div class="form-error" hidden role="alert"></div>
        </section>
        <aside class="col-side sticky">
          <div class="panel panel-sm">
            <b class="h4" style="margin:0">Ready to send</b>
            <ul class="checklist">
              <li>${icon("check", 18, "ic-ok")}<span>Event${files.length ? " and proposal attached" : " attached"}</span></li>
              <li>${e.misses.length ? icon("x", 18, "ic-no") : icon("check", 18, "ic-ok")}<span>${e.misses.length ? `Meets ${e.meets} of ${e.total} of ${esc(sp)}'s requirements <span class="ev">· misses: ${esc(e.misses.map((m) => m.req.label.toLowerCase()).join(", "))}</span> <a class="link-btn" href="${askHref}">See how to fix →</a>` : `Meets all ${e.total} of ${esc(sp)}'s requirements`}</span></li>
              <li>${within ? icon("check", 18, "ic-ok") : icon("alert", 18, "ic-q")}<span>${within ? `Within ${esc(sp)}'s limits` : `${M(total - maxRule.rule.value)} over ${esc(sp)}'s limit`}</span></li>
              ${starred.length ? `<li>${gotStar === starred.length ? icon("check", 18, "ic-ok") : icon("info", 18, "ic-q")}<span>Offers ${gotStar} of ${starred.length} things ${esc(sp)} wants most</span></li>` : ""}
            </ul>
            ${canPay ? `<button type="button" class="btn btn-green btn-lg btn-block" data-action="send">${icon("telegram", 18)}Send to ${esc(sp)} · ${cost} FC</button>
            <p class="muted small">You have ${wallet.fc} FC. If ${esc(sp)} doesn't open it within ${PRICING.credits.unopenedRefundDays} days, the ${cost} FC come back.</p>`
            : `<a class="btn btn-green btn-lg btn-block" href="#/credits?back=${encodeURIComponent(self)}">${icon("wallet", 18)}Top up to send</a>
            <p class="muted small">Sending costs ${cost} FC and you have ${wallet.fc}. Your request is saved; top up and you'll come straight back here.</p>`}
            <div class="row between gap-8"><span class="muted xs" id="saved">${draft.manualAt ? `Saved ${ago(draft.manualAt)}` : `Saved automatically ${ago(draft.savedAt)}`}</span><button type="button" class="btn btn-ghost btn-sm" data-action="save">Save draft</button></div>
          </div>
          <div class="panel panel-sm"><span class="row between gap-8"><b class="small">Show amounts in</b>${currencySwitch(cur)}</span></div>
          ${infoNote("What happens next", `${esc(sp)} usually replies in about ${listing.org.replyDays || 3} days. If they're interested, they message you on Telegram. You'll get a notification either way.`, "green")}
        </aside>
      </div>
    </main>`,
    async mount(root) {
      const note = root.querySelector("#note");
      const save = (patch) => api.saveRequestDraft(ev.id, listing.id, { ...draft, ...patch });
      const write = async (btn) => {
        if (btn) { btn.disabled = true; btn.innerHTML = `<span class="spinner ai"></span>Writing…`; }
        note.classList.add("is-loading");
        const { data } = await ai.draftNote({ eventId: ev.id, listingId: listing.id, items: main.items, returns: main.returns });
        note.value = data.text; draft.note = data.text; draft.noteAi = true;
        note.classList.remove("is-loading");
        root.querySelector("#note-tag").innerHTML = aiTag(`Written by AI for ${sp}`);
        if (btn) { btn.disabled = false; btn.innerHTML = `${icon("sparkle", 14)}Rewrite`; }
        save({ note: draft.note, noteAi: true });
      };
      if (!draft.note) write(null);
      note.addEventListener("input", () => { draft.note = note.value; if (draft.noteAi) { draft.noteAi = false; root.querySelector("#note-tag").innerHTML = ""; } save({ note: draft.note, noteAi: false }); });
      bindTelegram(root.querySelector("#tg"), async () => { await save({ note: draft.note }); rerender(); });
      root.querySelector("#add-file").addEventListener("change", async (e) => {
        const f = e.target.files[0]; if (!f) return;
        draft.files = [...files, { name: f.name, size: f.size, kind: /\.(jpe?g|png)$/i.test(f.name) ? "Photo" : "File" }];
        await save({ files: draft.files }); rerender();
      });
      root.addEventListener("click", async (e) => {
        const c = e.target.closest("[data-currency]");
        if (c) { if (c.dataset.currency !== cur) { await save({ note: note.value }); await api.updateMyProfile({ currency: c.dataset.currency }); rerender(); } return; }
        const fx = e.target.closest("[data-file-x]");
        if (fx) { draft.files = files.filter((_, i) => i !== +fx.dataset.fileX); await save({ files: draft.files }); rerender(); return; }
        const a = e.target.closest("[data-action]");
        if (!a) return;
        if (a.dataset.action === "rewrite") write(a);
        if (a.dataset.action === "save") { const s = await api.saveRequestDraft(ev.id, listing.id, { ...draft, note: note.value }, { manual: true }); root.querySelector("#saved").textContent = `Saved ${ago(s.savedAt)}`; toast("Draft saved. Find it any time in My requests → Drafts."); }
        if (a.dataset.action === "send") {
          const err = root.querySelector(".form-error");
          const tg = root.querySelector("#tg-user").value.replace(/^@/, "").trim();
          const phone = root.querySelector("#tg-phone")?.value.trim() || "";
          if (!tg && !user.telegram.linked) { err.hidden = false; err.textContent = `Add your Telegram username (or connect Telegram) so ${sp} can reach you.`; root.querySelector("#tg-user").focus(); return; }
          if (!note.value.trim()) { err.hidden = false; err.textContent = "Add a short note, or let AI write one."; note.focus(); return; }
          a.disabled = true; a.innerHTML = `<span class="spinner"></span>Sending…`;
          try {
            await save({ note: note.value, telegram: tg, phone, files: draft.files || files });
            const r = await api.sendRequest(ev.id, listing.id);
            toast(`Sent to ${esc(listing.org.name)}. You'll be told when they open it.`);
            go(`#/requests/${r.id}`);
          } catch (ex) { err.hidden = false; err.textContent = ex.userMessage || ex.message; a.disabled = false; a.innerHTML = `${icon("telegram", 18)}Send to ${esc(sp)}`; }
        }
      });
    },
  };
}

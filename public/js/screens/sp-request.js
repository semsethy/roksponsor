/* One request, sponsor side. Sp-review (decide: the event, the ask, "Against your listing" with quoted evidence,
   the AI summary and an expandable "Why this score"), then talking, Sp-agreed and done.
   Opening a new request sets it to "Opened" automatically, and the organizer is told. */
import * as api from "../api/index.js";
import * as ai from "../ai-client.js";
import { esc, attr, ago, money, int, daysUntil, fmtRange, fmtDay, copyText, fileSize } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { nextBox, kv, aiTag, contactButtons, contactCard, empty, fitPill, cover, itemsLine, returnsLine, skeleton, infoNote } from "../ui/components.js";
import { toast, dialog } from "../ui/overlay.js";
import { requestHeader, historyPanel, agreeDialog, agreedCard, atOf, returnsFor } from "./_request-common.js";
import { fmtMoney } from "../lib/format.js";
import { tiersOf, mainTier, tierTotal } from "../lib/tiers.js";
import { tierTable } from "../ui/tiers.js";
import { CURRENCY } from "../config.js";

export default async function spRequest({ params, session, rerender }) {
  let r = await api.getRequest(params.id);
  if (!r) return { title: "Request", html: `<main class="page page-narrow">${empty("Request not found", "It may have been withdrawn.", `<a class="btn btn-dark" href="#/inbox">Requests</a>`)}</main>` };
  if (r.status === "sent") r = await api.markOpened(r.id);
  const me = session.org;
  const orgName = r.organizer.name, c = r.organizer.contact || {};
  const s = r.status;
  const ev = r.event;
  const d = daysUntil(ev.start);
  const desk = me.desk && me.desk.status === "connected";
  const deciding = s === "opened" || s === "sent";
  const cur = session.user.currency || CURRENCY.default;
  const tiers = tiersOf(r), main = mainTier(r);

  const next = {
    opened: nextBox(`decide. Message them on Telegram if you're interested, or tell them it's not a fit.`),
    talking: nextBox(`agree the details with ${esc(orgName)} on Telegram, then either of you presses “We've agreed”.`),
    agreed: nextBox(`after the event, ${esc(orgName)} sends you a short report with photos. Then it's done.`),
    done: nextBox(`nothing. ${esc(orgName)} sent the report and the sponsorship is closed.`),
    not_a_fit: nextBox(`nothing. You told ${esc(orgName)} it's not a fit.`, "grey"),
    withdrawn: nextBox(`nothing. ${esc(orgName)} withdrew this request.`, "grey"),
  }[s];

  const eventPanel = `
    <section class="panel">
      ${cover(ev.cover, ev.name, "cover-lg")}
      <h2 class="h3">The event</h2>
      <p class="body-2">${esc(ev.description)}</p>
      <div class="facts">
        <div><span>Date</span><b>${fmtRange(ev.start, ev.end, { year: true })}</b><span>${d != null && d >= 0 ? `${d} days away` : ""}</span></div>
        <div><span>Venue</span><b>${esc((ev.venue || "").split(",")[0] || ev.city)}</b><span>${esc(ev.city)}</span></div>
        <div><span>Guests</span><b>${int(ev.guests)}</b><span>${ev.guestsLast ? `${int(ev.guestsLast)} last time` : "first time"}</span></div>
        <div><span>Asks for</span><b>${fmtMoney(tierTotal(main), cur)}</b><span>${r.items.some((i) => /cash/i.test(i.label)) ? (r.items.every((i) => /cash/i.test(i.label)) ? "all cash" : "cash and in kind") : "all in kind"}</span></div>
      </div>
      <div>
        ${kv("They ask for", `<b>★ ${esc(main.name)}</b> · ${esc(itemsLine(r.items).replace(/<[^>]+>/g, ""))}`)}
        ${tiers.length > 1 ? kv("Or", tiers.filter((t) => !t.main).map((t) => `<b>${esc(t.name)}</b> · ${fmtMoney(tierTotal(t), cur)}`).join("<br>") + `<br><span class="muted xs">You can say yes to any tier.</span>`) : ""}
        ${r.items.some((i) => i.note) ? kv("Their notes", r.items.filter((i) => i.note).map((i) => `${esc(i.label.replace(/^[\w]+ \/ [\w]+ /, ""))}: ${esc(i.note)}`).join("<br>")) : ""}
        ${r.note ? kv("Their note", esc(r.note)) : ""}
        ${(ev.extra || []).filter((x) => x.label && x.value).map((x) => kv(esc(x.label), esc(x.value))).join("")}
      </div>
      <h3 class="h4" style="margin:0">${tiers.length > 1 ? "Compare their tiers" : "What you give and get"}</h3>
      ${tierTable(tiers, { cur, sp: "You", askLabel: "Asked for", highlight: r.agreed?.tierId || null })}
    </section>`;

  const evidence = `
    <section class="panel" id="evidence">
      <div class="row between wrap"><h2 class="h3">Against your listing</h2><span id="score-pill"><span class="spinner"></span></span></div>
      <ul class="evidence">${r.eval.rows.map((x) => `<li><span class="${x.ok === true ? "ev-ok" : x.ok === false && !x.warn ? "ev-miss" : "ev-check"}">${x.ok === true ? "OK" : x.ok === false && !x.warn ? "Misses" : "Check"}</span><b>${esc(x.req.label)}</b><span class="ev-text">${esc(x.evidence)}</span></li>`).join("")}</ul>
      <p class="muted xs">Rules decide these checks. A missed requirement is marked, never rejected automatically: it's your call.</p>
      <details class="why-score" id="why"><summary><span class="row gap-8">${icon("sparkle", 16, "ai-text")}<b id="why-title">Why this score</b></span>${icon("chevron-down", 18)}</summary><div id="why-body">${skeleton(4)}</div></details>
    </section>`;

  const decision = `
    <section class="panel panel-green decision">
      <span class="stack gap-4" style="flex:1 1 100%"><b class="h3">Your decision</b><span class="muted">${esc(orgName)} is told either way. If it's not a fit, AI drafts a polite reason you can edit.</span></span>
      <button type="button" class="btn btn-green btn-lg" data-action="interested">${icon("telegram", 18)}I'm interested: message them</button>
      <button type="button" class="btn btn-ghost btn-lg" data-action="decline">Not a fit</button>
    </section>`;

  const asideDecide = `
    <div class="panel panel-sm" id="summary"><div class="row between"><b>In short</b>${aiTag("AI summary")}</div>${skeleton(4)}</div>
    <div class="panel panel-sm"><div class="row between"><b>First message</b><span id="fm-tag">${aiTag("Drafted by AI")}</span></div><textarea class="textarea" rows="7" id="first-msg" aria-label="First message to ${attr(orgName)}" placeholder="AI is drafting your first message…"></textarea><span class="muted xs">Copied when you press “I'm interested”, so you can paste it in Telegram.</span></div>
    <div class="panel panel-sm"><b>Proposal and files</b>${[...(ev.proposal ? [{ ...ev.proposal, kind: "Proposal" }] : []), ...(r.files || []).filter((f) => !ev.proposal || f.name !== ev.proposal.name)].map((f) => `<div class="file-chip"><span class="file-ic">${f.name.split(".").pop().slice(0, 4).toUpperCase()}</span><span class="grow stack"><b class="ellipsis">${esc(f.name)}</b><span class="muted xs">${esc(f.kind || "File")}${f.size ? " · " + fileSize(f.size) : ""}</span></span><button type="button" class="btn btn-ghost btn-sm" data-action="open-file">Open</button></div>`).join("") || `<p class="muted small">No files attached.</p>`}</div>
    <div class="panel panel-sm"><b>Organizer</b><span><b>${esc(orgName)}</b> · ${r.organizer.delivered || 0} sponsorships delivered</span><span class="muted small">${esc(c.name)}, ${esc(c.role || "organizer")}. Contact details show once you message them.</span></div>`;

  const contactBlock = `${contactCard(c.name, "", r.organizer.color, `${c.role || ""}${r.telegram ? ` · @${r.telegram}` : ""}`)}${contactButtons({ telegram: r.telegram || c.telegram, phone: r.phone || c.phone, email: c.email })}${c.phone || c.email ? `<span class="muted xs">${esc([r.phone || c.phone, c.email].filter(Boolean).join(" · "))}</span>` : ""}`;

  const asideTalking = `
    <div class="panel panel-sm"><h2 class="h3">Talking on Telegram</h2>
      <p class="small">${r.talkMode === "desk" ? `The RokSponsor bot opened a topic for this request in <b>${esc(me.desk?.groupName || "your staff group")}</b> ${ago(atOf(r, "talking"))}.` : `You messaged ${esc(orgName)} ${ago(atOf(r, "talking"))}.`}</p>
      ${contactBlock}
      <div class="hr"></div>
      <p class="muted small">Agreed on the details? Press this so you both have a record. ${esc(orgName)} is told and can undo it.</p>
      <button type="button" class="btn btn-dark btn-lg btn-block" data-action="agree">We've agreed</button>
      <button type="button" class="btn btn-link" style="align-self:center" data-action="decline">It's not a fit after all</button>
    </div>`;

  const agreedMain = `
    <section class="panel"><h2 class="h2">What you agreed</h2>${agreedCard(r, "sponsor", session.user)}</section>
    <section class="panel"><h2 class="h2">The report</h2>
      ${s === "done" && r.report ? `<div>${r.report.guests ? kv("Guests", `${int(r.report.guests)} <span class="muted small">(${int(ev.guests)} expected)</span>`) : ""}${(r.report.numbers || []).filter((n) => n.value).map((n) => kv(n.label, int(n.value))).join("")}${(r.report.proofs || []).length ? kv("Proof", r.report.proofs.filter((p) => p.done).map((p) => esc(p.label) + (p.photo ? ` · photo (${esc(p.photo)})` : p.link ? ` · <a href="${attr(p.link)}" target="_blank" rel="noopener">link</a>` : "")).join("<br>")) : ""}${kv("Summary", esc(r.report.summary))}</div><p class="muted small">Received ${ago(r.report.sentAt)}.</p>`
        : `<p class="muted">After the event, ${esc(orgName)} sends you how many came, photos of each thing you got, and how many codes were used. It lands here and in your Requests under Agreed.</p>
           <div class="grid-3 placeholders"><div><span class="muted small">Guests</span><b>After ${fmtDay(ev.end || ev.start)}</b></div><div><span class="muted small">Codes used</span><b>After ${fmtDay(ev.end || ev.start)}</b></div><div><span class="muted small">Photos</span><b>After ${fmtDay(ev.end || ev.start)}</b></div></div>`}
    </section>`;
  const asideAgreed = `
    <div class="panel panel-sm"><h2 class="h3">Stay in touch</h2>${contactBlock}</div>
    ${s === "agreed" ? infoNote("Before the event", `Send what you agreed (${esc(r.agreed?.tierName || main.name)}) in time for ${fmtDay(ev.start)}. RokSponsor reminds you 7 days before.`, "green") : ""}`;

  const closedBanner = s === "not_a_fit" ? `<section class="panel"><h2 class="h3">Your message to ${esc(orgName)}</h2><blockquote class="quote">${esc(r.decline?.text || "Not a fit this time.")}</blockquote></section>` : s === "withdrawn" ? `<section class="panel"><p class="muted">${esc(orgName)} withdrew this request ${ago(atOf(r, "withdrawn"))}.</p></section>` : "";

  return {
    title: `${ev.name} · request`,
    html: `
    <main class="page">
      <a class="back" href="#/inbox">← Requests</a>
      ${requestHeader(r, { side: "sponsor", next })}
      <div class="cols">
        <div class="col-main">
          ${deciding ? decision : ""}
          ${closedBanner}
          ${s === "agreed" || s === "done" ? agreedMain : ""}
          ${eventPanel}
          ${evidence}
        </div>
        <aside class="col-side">
          ${deciding ? asideDecide : s === "talking" ? asideTalking : s === "agreed" || s === "done" ? asideAgreed : ""}
          ${historyPanel(r, "sponsor")}
        </aside>
      </div>
    </main>`,
    async mount(root) {
      let score = null;
      try {
        score = (await ai.scoreRequest(r.id)).data;
        if (!root.isConnected) return;
        root.querySelector("#score-pill").innerHTML = `${fitPill(score.band)} <b class="small">${score.total}/100</b>`;
        root.querySelector("#why-title").textContent = `Why ${score.total}/100`;
        root.querySelector("#why-body").innerHTML = `
          <table class="score-table"><thead><tr><th>What you score</th><th>Rating</th><th>Points</th><th>Evidence</th></tr></thead><tbody>
          ${score.criteria.map((c) => `<tr><td><b>${esc(c.name)}</b></td><td><span class="dots" aria-label="${c.rating} of 4">${[1, 2, 3, 4].map((i) => `<i class="${i <= c.rating ? "on" : ""}"></i>`).join("")}</span><span class="muted xs">${esc(c.ratingText || "")}</span></td><td class="nowrap"><b>${c.points}</b><span class="muted">/${c.max}</span></td><td class="muted small">${esc(c.evidenceQuote)}</td></tr>`).join("")}
          </tbody><tfoot><tr><td><b>Total</b></td><td></td><td class="nowrap"><b>${score.total}</b><span class="muted">/100</span></td><td></td></tr></tfoot></table>
          <div class="ai-note">${icon("sparkle", 18)}<span><b>Recommendation:</b> ${esc(score.recommendation)}</span></div>
          <p class="muted xs">Points = weight × rating ÷ 4. You set the weights in <a href="#/my-listing">My listing → Requirements</a>. AI rates each one and quotes the evidence; the decision is yours.</p>`;
        const sum = root.querySelector("#summary");
        if (sum) sum.innerHTML = `<div class="row between"><b>In short</b>${aiTag("AI summary")}</div><p class="small">${esc(score.summary)}</p>${score.questions.length ? `<div class="unclear"><b class="small">Not clear in the proposal</b><ul>${score.questions.map((q) => `<li>${esc(q)}</li>`).join("")}</ul><span class="muted xs">Good questions for your first message.</span></div>` : ""}<span class="muted xs">Rules decide the checks. This summary is a guide.</span>`;
        const fm = root.querySelector("#first-msg");
        if (fm && !fm.value) fm.value = score.firstMessage;
      } catch (e) {
        const p = root.querySelector("#score-pill"); if (p) p.innerHTML = `<span class="muted small">Score unavailable</span>`;
        const w = root.querySelector("#why-body"); if (w) w.innerHTML = `<p class="muted small">AI couldn't score this request right now. The rule checks above still apply.</p>`;
      }
      root.querySelector("#first-msg")?.addEventListener("input", () => { root.querySelector("#fm-tag").innerHTML = ""; });

      root.addEventListener("click", async (e) => {
        const a = e.target.closest("[data-action]");
        if (!a) return;
        const act = a.dataset.action;
        if (act === "open-file") toast("Files open from storage once Supabase is connected. In the demo, only the name is kept.");
        if (act === "interested") {
          const msg = root.querySelector("#first-msg")?.value || "";
          a.disabled = true;
          const res = await api.startTalk(r.id, msg);
          if (res.mode === "desk") toast(`The RokSponsor bot opened a topic in “${esc(res.groupName)}” and messaged ${esc(orgName)}. (Bot coming soon: in this demo only the status changes.)`);
          else {
            const copied = msg ? await copyText(msg) : false;
            if (res.url) window.open(res.url, "_blank", "noopener");
            toast(`${copied ? "First message copied. " : ""}Telegram opened: paste it to ${esc(orgName)}. The request is now Talking.`);
          }
          rerender();
        }
        if (act === "decline") {
          const { el, close } = dialog("Not a fit", `
            <p class="muted">${esc(orgName)} gets this message. AI drafted a polite reason; change anything you like.</p>
            <div class="row between"><span class="field-label">Your message</span><span id="dec-tag"></span></div>
            <textarea class="textarea" rows="6" id="dec-text" placeholder="AI is drafting a polite reason…" disabled></textarea>
            <div class="dlg-actions"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-dark" data-ok disabled>Send and close</button></div>`);
          const ta = el.querySelector("#dec-text");
          ai.draftDecline(r.id).then(({ data }) => { ta.value = data.text; ta.disabled = false; el.querySelector("[data-ok]").disabled = false; el.querySelector("#dec-tag").innerHTML = aiTag("Drafted by AI"); ta.focus(); });
          ta.addEventListener("input", () => { el.querySelector("#dec-tag").innerHTML = ""; });
          el.querySelector("[data-ok]").onclick = async () => { await api.declineRequest(r.id, ta.value); close(); toast(`${esc(orgName)} has been told. The request is closed.`); rerender(); };
        }
        if (act === "agree") agreeDialog(r, "sponsor", rerender, session.user);
        if (act === "undo-agreed") { await api.undoAgreed(r.id); toast(`Undone. You're back to talking with ${esc(orgName)}.`); rerender(); }
      });
    },
  };
}

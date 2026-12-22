/* Org-event-add: step 1 of adding an event, "Start". Like the deployed version: pick one of three side by side:
   upload the proposal (AI reads it and fills every step), describe it in a few lines (AI fills the steps), or fill
   it in yourself. While AI works, the real reading steps show in place. Then the step bar moves on to Event. */
import * as ai from "../ai-client.js";
import { esc, fileSize } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { toast } from "../ui/overlay.js";
import { setPending, takeFile } from "../lib/pending.js";
import { fileKind } from "../lib/file-reader.js";
import { sampleProposalFile } from "../lib/samples.js";
import { eventStepper } from "../ui/event-steps.js";
import { UPLOAD } from "../config.js";

const STEPS = [["check", "Checking the file"], ["read", "Reading the pages"], ["fill", "Filling in each step"], ["missing", "Checking what's missing"]];

export default async function orgEventAdd({ go }) {
  let busy = false;

  return {
    title: "Add an event",
    html: `
    <main class="page">
      <div class="page-head"><a class="back" href="#/events">← My events</a><h1 class="h1">Add an event</h1><p class="lead">You do this once per event; every request reuses it.</p></div>
      ${eventStepper(0, [])}
      <section class="panel step-card" id="start">
        <div class="step-card-head"><span class="eyebrow grey">Step 1 of 4</span><h2 class="h2">How do you want to start?</h2><p class="muted">Pick one. Whichever you choose, you check every step before anything is saved.</p></div>
        <div class="choice-grid" id="choices">
          <section class="choice rec" aria-labelledby="c-up">
            <span class="choice-flag">Fastest</span>
            <span class="choice-ic">${icon("upload", 22)}</span>
            <div class="stack gap-4"><h3 class="h4" id="c-up" style="margin:0">Upload your proposal</h3><p class="muted small">AI reads it and fills every step, showing the page each answer came from.</p></div>
            <label class="drop drop-sm" id="drop">
              <span class="btn btn-dark btn-sm">Choose a file</span>
              <span class="muted xs">or drop it here · ${UPLOAD.label}</span>
              <input type="file" accept="${UPLOAD.accept}" class="sr-only" id="file">
            </label>
            <button type="button" class="link-btn small" style="align-self:flex-start" data-action="sample">No file handy? Try a sample</button>
          </section>
          <section class="choice" aria-labelledby="c-ai">
            <span class="choice-ic ai">${icon("sparkle", 22)}</span>
            <div class="stack gap-4"><h3 class="h4" id="c-ai" style="margin:0">Describe it with AI</h3><p class="muted small">A few lines is enough: what, when, where, how many, what you need.</p></div>
            <textarea class="textarea" id="desc" rows="4" aria-labelledby="c-ai" placeholder="e.g. A coding night for 200 students at Raintree Hall, Phnom Penh, on 20 March 2027. Students need rides home after 11 pm."></textarea>
            <button type="button" class="btn btn-ai btn-sm" style="align-self:flex-start" data-action="describe">${icon("sparkle", 14)}Fill it with AI</button>
          </section>
          <section class="choice" aria-labelledby="c-me">
            <span class="choice-ic">${icon("file", 22)}</span>
            <div class="stack gap-4"><h3 class="h4" id="c-me" style="margin:0">Fill it in yourself</h3><p class="muted small">Start from an empty form. Three short steps.</p></div>
            <button type="button" class="btn btn-ghost btn-sm" style="align-self:flex-start;margin-top:auto" data-action="manual">Start the form →</button>
          </section>
        </div>
        <div class="form-error" hidden role="alert"></div>
        <div id="work" hidden></div>
      </section>
    </main>`,
    mount(root) {
      const work = root.querySelector("#work"), choices = root.querySelector("#choices"), drop = root.querySelector("#drop"), input = root.querySelector("#file"), err = root.querySelector(".form-error");
      const showWork = (name, kind, cur, label, pct) => {
        const idx = STEPS.findIndex((s) => s[0] === cur);
        choices.hidden = true; work.hidden = false; err.hidden = true;
        work.innerHTML = `
          <div class="file-chip">
            <span class="file-ic">${esc(kind)}</span>
            <span class="grow stack gap-6"><span class="row between wrap"><b class="ellipsis">${esc(name)}</b><span class="ai-text strong small" aria-live="polite">${esc(label)}…</span></span><span class="meter ai"><span style="width:${pct}%"></span></span></span>
          </div>
          <ol class="proc-steps">${STEPS.map(([k, t], i) => `<li class="${i < idx ? "done" : i === idx ? "now" : ""}">${i < idx ? icon("check", 14) : i === idx ? '<span class="spinner ai"></span>' : '<span class="dot"></span>'}<span>${t}</span></li>`).join("")}</ol>`;
      };
      const reject = (title, reason, detail) => {
        work.innerHTML = `
          <div class="reject" role="alert">
            <span class="state-ic err">${icon("alert", 22)}</span>
            <div class="stack gap-6"><b>${esc(title)}</b><span class="muted">${esc(reason)}</span>${detail ? `<span class="muted xs">${esc(detail)}</span>` : ""}</div>
            <div class="row wrap"><button type="button" class="btn btn-dark" data-action="retry">Choose another way</button><button type="button" class="btn btn-ghost" data-action="manual">Fill it in myself</button></div>
          </div>`;
      };
      const done = (data, extra) => {
        setPending("event", { fields: data.fields, offers: data.offers, ...extra });
        toast("AI filled your event. Check each step.");
        go("#/events/new/check");
      };
      async function upload(file) {
        if (busy || !file) return; busy = true;
        showWork(file.name, fileKind(file.name) || "FILE", "check", "Checking the file", 6);
        const { data } = await ai.processProposal({ file }, {
          onStep: (s) => showWork(file.name, fileKind(file.name) || "FILE", s.step, s.label, s.step === "check" ? 8 : s.step === "read" ? 10 + Math.round((s.page / s.pages) * 65) : s.step === "fill" ? 85 : 96),
        });
        busy = false;
        if (data.status === "rejected") return reject("This doesn't look like a sponsorship proposal", data.reason, `${file.name} · ${fileSize(file.size)}`);
        done(data, { from: "proposal", file: { name: file.name, size: file.size, pages: data.pages } });
      }
      async function describe() {
        const text = root.querySelector("#desc").value.trim();
        if (text.length < 20) { err.hidden = false; err.textContent = "Write a line or two about your event first: what, when, where and how many."; root.querySelector("#desc").focus(); return; }
        if (busy) return; busy = true;
        showWork("Your description", "TXT", "fill", "Filling in each step", 60);
        const { data } = await ai.describeEvent(text);
        busy = false;
        if (data.status === "rejected") return reject("AI couldn't find an event in that", data.reason);
        done(data, { from: "description" });
      }
      input.addEventListener("change", () => input.files[0] && upload(input.files[0]));
      ["dragover", "dragenter"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
      ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("over")));
      drop.addEventListener("drop", (e) => { e.preventDefault(); upload(e.dataTransfer.files[0]); });
      root.addEventListener("click", (e) => {
        const a = e.target.closest("[data-action]");
        if (!a) return;
        const act = a.dataset.action;
        if (act === "sample") upload(sampleProposalFile());
        if (act === "describe") describe();
        if (act === "retry") { work.hidden = true; choices.hidden = false; input.value = ""; }
        if (act === "manual") { setPending("event", { from: "manual", fields: [] }); go("#/events/new/check"); }
      });
      const fromSignup = takeFile();
      if (fromSignup) upload(fromSignup);
    },
  };
}

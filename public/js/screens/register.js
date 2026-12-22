/* Register-organizer / Register-sponsor: step 2. Telegram is asked later, at first need. */
import * as api from "../api/index.js";
import { esc } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { toast } from "../ui/overlay.js";
import { handFile } from "../lib/pending.js";
import { UPLOAD, PRICING } from "../config.js";

export default async function register({ params, go }) {
  const sp = params.role === "sponsor";
  if (!["organizer", "sponsor"].includes(params.role)) { go("#/register"); return null; }
  return {
    title: sp ? "Sponsor sign-up" : "Organizer sign-up", chrome: "bare",
    html: `
    <div class="reg">
      <div class="reg-in">
        <a class="back" href="#/register">${icon("arrow-left", 16)}Change role</a>
        <div class="stack gap-8">
          <span class="eyebrow ${sp ? "" : "dark"}">Step 2 of 2 · ${sp ? "Sponsor" : "Organizer"}</span>
          <h1 class="reg-title sm">Tell us about your ${sp ? "company" : "organization"}</h1>
          <p class="lead">${sp ? "Organizers see this on your listing. We'll ask for your Telegram when you first message an organizer." : "Sponsors see this on every request you send. We'll ask for your Telegram when you send your first request."}</p>
        </div>
        <form class="panel" novalidate>
          <div class="field"><label for="r-org">${sp ? "Company name" : "Organization name"}</label><input class="input" id="r-org" autocomplete="organization" placeholder="${sp ? "e.g. Kampot Pepper Co." : "e.g. Mekong Youth Network"}" required></div>
          <div class="field"><label for="r-name">Your name</label><input class="input" id="r-name" autocomplete="name" placeholder="e.g. Sokha Chan" required></div>
          <div class="hr"></div>
          <div class="field"><label for="r-email">Email</label><input class="input" id="r-email" type="email" autocomplete="email" placeholder="you@example.com" required></div>
          <div class="field"><label for="r-pass">Password</label><input class="input" id="r-pass" type="password" autocomplete="new-password" minlength="8" required><span class="field-sub">At least 8 characters.</span></div>
          <div class="hr"></div>
          <div class="field"><span class="field-label">${sp ? "Your sponsorship policy" : "Your event proposal"} <span class="muted small" style="font-weight:400">(optional, saves you a step)</span></span>
            <label class="file-pick"><input type="file" id="r-file" accept="${UPLOAD.accept}" class="sr-only">${icon("upload", 16)}<span id="r-file-name">Choose a file</span></label>
            <span class="field-sub">${sp ? "AI drafts your whole listing from it right after sign-up." : "AI fills in your whole event from it right after sign-up."} ${UPLOAD.label}.</span></div>
          <div class="form-error" hidden role="alert"></div>
          <button type="submit" class="btn btn-dark btn-lg btn-block">${sp ? "Create account and set up my listing" : "Create account and add my first event"}</button>
          <p class="muted small center-text">${sp ? "AI drafts your listing; it stays hidden until you publish. Receiving requests is included in every plan, and Explorer is free." : `AI fills in your event. You start with ${PRICING.credits.welcome} free credits: ${Math.floor(PRICING.credits.welcome / PRICING.credits.perRequest)} requests.`}</p>
        </form>
        <p class="muted small center-text">${icon("lock", 14)} In this demo, your account is saved in this browser only.</p>
      </div>
    </div>`,
    mount(root) {
      const form = root.querySelector("form"), err = root.querySelector(".form-error");
      const fileIn = root.querySelector("#r-file");
      fileIn.addEventListener("change", () => { root.querySelector("#r-file-name").textContent = fileIn.files[0] ? fileIn.files[0].name : "Choose a file"; });
      form.addEventListener("submit", async (e) => {
        e.preventDefault(); err.hidden = true;
        const btn = form.querySelector('[type="submit"]'); btn.disabled = true;
        try {
          const s = await api.signUp({ role: params.role, orgName: root.querySelector("#r-org").value, name: root.querySelector("#r-name").value, email: root.querySelector("#r-email").value, password: root.querySelector("#r-pass").value });
          toast(`Welcome to RokSponsor, ${esc(s.user.name.split(" ")[0])}.`);
          if (fileIn.files[0]) handFile(fileIn.files[0]);
          go(sp ? "#/my-listing" : "#/events/new");
        } catch (ex) { err.hidden = false; err.textContent = ex.userMessage || "Couldn't create the account."; btn.disabled = false; }
      });
    },
  };
}

/* Register-role: each account is either an organizer or a sponsor. */
import { icon } from "../ui/icons.js";

export const authAside = () => `
  <aside class="auth-aside">
    <a class="brand" href="#/"><span class="brand-mark lg">${icon("logo", 22)}</span><span class="brand-name lg">RokSponsor</span></a>
    <div class="stack gap-22" style="max-width:520px">
      <h2 class="auth-hero">Event sponsorship, <span class="serif green">without the email chase.</span></h2>
      <p class="lead lg">Organizers find sponsors and send one clear request. Sponsors see every request ranked against their own rules, and reply in one tap.</p>
      <ol class="num-list">
        <li><span>1</span><span><b>Sponsors publish what they give</b> and what they want back.</span></li>
        <li><span>2</span><span><b>Organizers send a request</b>: they upload a proposal once, and AI fills each request.</span></li>
        <li><span>3</span><span><b>They talk on Telegram</b>, agree, and close with a short report.</span></li>
      </ol>
    </div>
    <p class="muted small">Made in Phnom Penh for events across Cambodia.</p>
  </aside>`;

const check = (t) => `<li>${icon("check", 18, "green")}${t}</li>`;

export default async function registerRole() {
  return {
    title: "Create an account", chrome: "bare",
    html: `
    <div class="reg">
      <div class="reg-in wide">
        <div class="row between"><a class="brand" href="#/"><span class="brand-mark">${icon("logo", 18)}</span><span class="brand-name">RokSponsor</span></a><span class="muted">Have an account? <a href="#/signin">Sign in</a></span></div>
        <div class="stack gap-10 center-text" style="align-items:center">
          <span class="eyebrow">Step 1 of 2</span>
          <h1 class="reg-title">How will you use RokSponsor?</h1>
          <p class="lead">Pick one. Each account is either an organizer or a sponsor.</p>
        </div>
        <div class="role-grid">
          <a class="role-card primary" href="#/register/organizer">
            <span class="role-ic blue">${icon("calendar", 28)}</span>
            <span class="stack gap-6"><b class="role-t">I organize events</b><span class="muted">Hackathons, festivals, runs, workshops. You need sponsors.</span></span>
            <ul class="ticks">${check("Find sponsors and see if your event qualifies")}${check("Upload your proposal once; AI fills every request")}${check("Follow each request until it's done")}</ul>
            <span class="btn btn-dark btn-block">Continue as an organizer</span>
          </a>
          <a class="role-card" href="#/register/sponsor">
            <span class="role-ic">${icon("building", 28, "green")}</span>
            <span class="stack gap-6"><b class="role-t">I sponsor events</b><span class="muted">A company giving cash, products, promo codes or services.</span></span>
            <ul class="ticks">${check("Publish what you give and what you want back")}${check("Get requests ranked against your rules")}${check("AI drafts your listing from your sponsorship policy")}</ul>
            <span class="btn btn-ghost btn-block">Continue as a sponsor</span>
          </a>
        </div>
      </div>
    </div>`,
  };
}

/* Home-final: landing page with the Organizers/Sponsors switch, how it works and live events. */
import * as api from "../api/index.js";
import { esc, int } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { evaluate } from "../lib/fit.js";
import { homeFor } from "../app.js";

let role = "org";
const STEPS = {
  org: [["Upload your proposal", "AI reads the PDF and fills your event, page by page."], ["See who fits", "Sponsors sorted by fit, with every rule checked."], ["Send one clear ask", "AI suggests the package and writes the note."], ["Agree and report", "Talk on Telegram, then send a photo report."]],
  sp: [["Upload your policy", "AI drafts your listing: what you give and want back."], ["Get matched requests", "Each request arrives checked against your rules."], ["Decide in one click", "Read the AI summary, then interested or not a fit."], ["Get the report", "Photos and numbers prove what you got."]],
};
const ORBIT = [["Grab Cambodia", "G", "#00A651", 98, 0, 1], ["ABA Bank", "A", "#0B4A6F", 84, 120, 1], ["Brown Coffee", "B", "#6B3E1F", 72, 240, 1], ["Smart Axiata", "S", "#3F7F1A", 91, 60, 2], ["Lucky Market", "L", "#C8102E", 80, 180, 2], ["Monument Books", "M", "#1E3A8A", 66, 300, 2]];

function howSteps() {
  return STEPS[role].map(([t, d], i) => `<div class="how-card"><span class="how-n">0${i + 1}</span><b>${t}</b><span>${d}</span></div>`).join("");
}

export default async function home({ session }) {
  const [events, listings] = await Promise.all([api.listOpenEvents(), api.listPublishedListings()]);
  const live = events.map((e) => ({ e, fits: listings.filter((l) => evaluate(e, l).band !== "Partial").length })).sort((a, b) => b.fits - a.fits);
  const card = ({ e, fits }) => `<div class="live-card"><img src="${esc(e.cover)}" alt="" loading="lazy"><div><b>${esc(e.name)}</b><span class="muted small">${esc(e.city)} · ${int(e.guests)} ${esc((e.audience || "guests").toLowerCase())}</span><span class="pill-sm fit-strong">${icon("sparkle", 12)} ${fits} sponsor${fits === 1 ? "" : "s"} fit</span></div></div>`;
  const signedIn = session ? await homeFor(session) : null;
  const cta = signedIn ? `<a class="btn btn-dark" href="${signedIn}">Open my ${session.user.role === "sponsor" ? "requests" : "events"}</a>` : `<a class="home-login" href="#/signin">Log in</a><a class="btn btn-dark" href="#/register">Sign up free</a>`;
  const ring = (k) => ORBIT.filter((o) => o[5] === k).map(([n, l, c, s, deg]) => `<div class="orb-pos" style="--deg:${deg}deg;--r:${k === 1 ? 250 : 340}px"><div class="orb-card"><span class="logo logo-sm" style="background:${c}">${l}</span><span><b>${n}</b><span class="green xs">${s}% fit</span></span></div></div>`).join("");

  return {
    title: "Event sponsorship for Cambodia", chrome: "bare",
    html: `
    <div class="home">
      <header class="home-head">
        <a class="brand" href="#/"><span class="brand-mark">${icon("logo", 18)}</span><span class="brand-name">RokSponsor</span></a>
        <nav class="home-nav" aria-label="Main"><button type="button" data-scroll="how">How it works</button><button type="button" data-scroll="how" data-role="org">For organizers</button><button type="button" data-scroll="how" data-role="sp">For sponsors</button><button type="button" data-scroll="pricing">Pricing</button></nav>
        ${cta}
      </header>

      <section class="hero">
        <div class="hero-copy">
          <span class="new-pill"><span>NEW</span>AI that reads your proposal</span>
          <h1>Event sponsorship,<br><span class="serif shine">on autopilot.</span></h1>
          <p>Upload your proposal once. RokSponsor finds the sponsors that fit, writes the request, and keeps you on Telegram until it's agreed.</p>
          <div class="row wrap"><a class="btn btn-dark btn-xl" href="#/register/organizer">Find sponsors free</a><a class="btn btn-ghost btn-xl" href="#/register/sponsor">I'm a sponsor</a></div>
          <span class="hero-proof" id="pricing"><span class="stack-logos"><span style="background:#00A651">G</span><span style="background:#3F7F1A">S</span><span style="background:#0B4A6F">A</span><span style="background:#6B3E1F">B</span></span>30 free credits to start · plans for sponsors from free</span>
        </div>
        <div class="orbit-wrap" aria-label="Sponsors that fit an event">
          <div class="orbit-grid" aria-hidden="true"></div><div class="orbit-glow" aria-hidden="true"></div>
          <div class="orbit">
            <div class="ring r1"></div><div class="ring r2"></div><div class="ring core"></div>
            <div class="spin s1">${ring(1)}</div>
            <div class="spin s2">${ring(2)}</div>
            <div class="orb-event"><img src="img/hackathon.jpg" alt="Hackathon hall full of student teams"><div><b>Mekong Youth Hack 2027</b><span class="muted xs">600 students · 13–14 Feb</span><span class="pill-sm fit-strong">${icon("sparkle", 12)} 6 sponsors fit</span></div></div>
          </div>
        </div>
      </section>

      <section class="home-sec" id="how">
        <div class="sec-head"><span class="eyebrow">HOW IT WORKS</span><h2>Two sides. <span class="serif green">One place.</span></h2><p>Organizers find sponsors. Sponsors find events worth backing. AI handles the paperwork for both.</p></div>
        <div class="center"><div class="seg" role="tablist" aria-label="Who you are"><button type="button" role="tab" data-pick="org" aria-selected="${role === "org"}">I organize events</button><button type="button" role="tab" data-pick="sp" aria-selected="${role === "sp"}">I sponsor events</button></div></div>
        <div class="how-grid" id="how-steps">${howSteps()}</div>
        <div class="center"><a class="btn btn-dark btn-xl" id="how-cta" href="${role === "org" ? "#/register/organizer" : "#/register/sponsor"}">${role === "org" ? "Start as an organizer" : "Start as a sponsor"} →</a></div>
      </section>

      <section class="home-sec">
        <div class="sec-head"><span class="eyebrow">WHY ROKSPONSOR</span><h2>Stop chasing. <span class="serif green">Start hearing yes.</span></h2></div>
        <div class="why-grid">
          <div class="why-card old"><span class="eyebrow grey">THE OLD WAY</span><b>Weeks of emails</b><ul>${["Rewrite the proposal for every sponsor", "Guess what each brand wants", "Send cold emails and wait weeks", "Lose track of who said what", "Write the thank-you report from scratch"].map((t) => `<li><span class="x">${icon("x", 14)}</span>${t}</li>`).join("")}</ul></div>
          <div class="why-card new"><span class="eyebrow">WITH ROKSPONSOR</span><b>One upload. A few clicks.</b><ul>${[["Upload your proposal once", "AI fills your event"], ["See who fits before you ask", "Ranked by fit"], ["Send one clear request", "AI writes the draft"], ["Talk on Telegram, call or email", "Contacts unlock on yes"], ["Send a photo report", "AI writes it up"]].map(([t, a]) => `<li><span class="ok">${icon("check", 14)}</span><b>${t}</b><span class="ai-tag">${icon("sparkle", 12)}${a}</span></li>`).join("")}</ul><a class="btn btn-dark btn-xl" href="#/register/organizer">Try it free →</a></div>
        </div>
      </section>

      <section class="home-sec live">
        <div class="sec-head"><span class="eyebrow">LIVE NOW</span><h2>Events looking for <span class="serif green">sponsors right now.</span></h2></div>
        <div class="marquee"><div class="mq-track">${live.map(card).join("")}${live.map(card).join("")}</div></div>
        <div class="center"><a class="btn btn-ghost btn-xl" href="#/register/sponsor">Browse all events →</a></div>
      </section>

      <section class="home-sec">
        <div class="cta-card"><div class="orbit-grid" aria-hidden="true"></div>
          <div class="sec-head"><span class="eyebrow">GET STARTED</span><h2>Your next sponsor is <span class="serif green">one upload away.</span></h2><p>Free to start. No credit card.</p>
          <div class="row wrap center"><a class="btn btn-dark btn-xl" href="#/register">Sign up free</a><a class="btn btn-ghost btn-xl" href="#/signin">Log in</a></div></div>
        </div>
      </section>

      <footer class="home-foot"><div class="foot-in">
        <div class="foot-top">
          <div class="stack gap-14" style="max-width:340px"><b class="h3">RokSponsor</b><span class="muted small">Event sponsorship for Cambodia. AI does the paperwork; people make the events.</span><a class="btn btn-dark btn-sm" style="align-self:flex-start" href="#/register">Sign up free</a></div>
          <div class="foot-cols">
            <div><b>Organizers</b><button type="button" data-scroll="how" data-role="org">How it works</button><a href="#/register/organizer">Find sponsors</a><a href="#/register/organizer">Add your event</a></div>
            <div><b>Sponsors</b><a href="#/register/sponsor">Create a listing</a><a href="#/register/sponsor">Find events</a><button type="button" data-scroll="pricing">Pricing</button></div>
            <div><b>Demo</b><a href="#/signin">Demo accounts</a><span class="muted small">Techpreneur 2.0 × Grab</span></div>
          </div>
        </div>
        <div class="foot-bottom"><span>© 2026 RokSponsor · Made in Phnom Penh</span><span class="muted">Prototype · demo data · companies shown are real, their offers are made up</span></div>
      </div></footer>
    </div>`,
    mount(root) {
      root.addEventListener("click", (e) => {
        const pick = e.target.closest("[data-pick]");
        const sc = e.target.closest("[data-scroll]");
        if (pick || (sc && sc.dataset.role)) {
          role = (pick || sc).dataset.pick || sc.dataset.role;
          root.querySelectorAll("[data-pick]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.pick === role)));
          root.querySelector("#how-steps").innerHTML = howSteps();
          const c = root.querySelector("#how-cta");
          c.href = role === "org" ? "#/register/organizer" : "#/register/sponsor";
          c.textContent = (role === "org" ? "Start as an organizer" : "Start as a sponsor") + " →";
        }
        if (sc) document.getElementById(sc.dataset.scroll)?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    },
  };
}

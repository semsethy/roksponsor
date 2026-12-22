/* Main: sign in, with one-click demo accounts. */
import * as api from "../api/index.js";
import { esc } from "../lib/util.js";
import { icon } from "../ui/icons.js";
import { authAside } from "./register-role.js";
import { homeFor, switchAccount } from "../app.js";
import { toast } from "../ui/overlay.js";

export default async function signin({ query, go }) {
  const next = query.get("next");
  return {
    title: "Sign in", chrome: "bare",
    html: `
    <div class="auth">
      ${authAside()}
      <div class="auth-main">
        <form class="auth-form" novalidate>
          <div class="stack gap-8"><h1 class="auth-title">Sign in</h1><p class="lead">Welcome back. Sign in to see your requests.</p></div>
          <div class="field"><label for="si-email">Email</label><input class="input" id="si-email" type="email" autocomplete="email" placeholder="you@example.com" required></div>
          <div class="field"><div class="field-head"><label for="si-pass">Password</label><button type="button" class="link-btn small" data-forgot>Forgot password?</button></div><input class="input" id="si-pass" type="password" autocomplete="current-password" required></div>
          <div class="form-error" hidden role="alert"></div>
          <button type="submit" class="btn btn-dark btn-lg btn-block">Sign in</button>
          <div class="or"><span></span>or<span></span></div>
          <a class="btn btn-ghost btn-lg btn-block" href="#/register">Create an account</a>
          <p class="muted small center-text">You'll pick whether you're an event organizer or a sponsor.</p>
          <div class="demo-box">
            <div class="row between wrap"><b>Try the demo</b><span class="demo-tag">Demo data</span></div>
            <span class="muted small">One click, no sign-up. Each account has events, listings and requests in every status.</span>
            <button type="button" class="demo-acct" data-demo="u-sokha"><span class="logo logo-sm round" style="background:#0F1A16">MY</span><span><b>Organizer · Mekong Youth Network</b><span class="muted small">Sokha Chan · add an event, ask sponsors</span></span>${icon("arrow-right", 18)}</button>
            <button type="button" class="demo-acct" data-demo="u-vanna"><span class="logo logo-sm" style="background:#00A651">G</span><span><b>Sponsor · Grab Cambodia</b><span class="muted small">Vanna Kem · review requests, decide</span></span>${icon("arrow-right", 18)}</button>
            <button type="button" class="link-btn small" data-more>More demo accounts</button>
          </div>
        </form>
      </div>
    </div>`,
    mount(root) {
      const form = root.querySelector("form"), err = root.querySelector(".form-error");
      // on the live site the demo box shows only when the demo accounts were seeded and are switched on
      if (api.mode === "live") api.listDemoAccounts().then((l) => { if (!l.length) root.querySelector(".demo-box")?.remove(); });
      const show = (m) => { err.hidden = !m; err.textContent = m || ""; };
      form.addEventListener("submit", async (e) => {
        e.preventDefault(); show("");
        const btn = form.querySelector('[type="submit"]'); btn.disabled = true;
        try {
          const s = await api.signIn(root.querySelector("#si-email").value, root.querySelector("#si-pass").value);
          toast(`Welcome back, ${esc(s.user.name.split(" ")[0])}.`);
          go(next || (await homeFor(s)));
        } catch (ex) { show(ex.userMessage || "Couldn't sign in. Try again."); btn.disabled = false; }
      });
      root.addEventListener("click", async (e) => {
        const d = e.target.closest("[data-demo]");
        if (d) { const s = await api.signInDemo(d.dataset.demo); toast(`Signed in as ${esc(s.org.name)} (demo).`); go(next || (await homeFor(s))); }
        if (e.target.closest("[data-more]")) switchAccount();
        if (e.target.closest("[data-forgot]")) {
          try { show(""); await api.resetPassword(root.querySelector("#si-email").value); toast("Check your email for a link to choose a new password."); }
          catch (ex) { show(ex.userMessage || "Couldn't send the link. Try again."); }
        }
      });
    },
  };
}

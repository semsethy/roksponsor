/* js/screens/auth.js */
/* Log in, sign up (organizer or sponsor), and the setup page shown when the server isn't configured. */
(function () {
  const { esc, icon, route, toast, brandMark } = EF.ui;

  const top = (right) => `<header class="l-top"><a class="brand" href="#/">${brandMark()}<span>RokSponsor</span></a>${right || ""}</header>`;
  const side = (role) => role === "g"
    ? `<section class="auth-side"><h1>Every request in your format</h1><ul class="auth-points">
        <li>${icon("sparkles")}<span><b>AI reads each proposal:</b> one view, with a suggested package.</span></li>
        <li>${icon("scale")}<span><b>Counter, approve, sign:</b> the AI drafts the messages and the agreement.</span></li>
        <li>${icon("messages-square")}<span><b>Track delivery:</b> chat with organizers and approve their reports.</span></li></ul></section>`
    : `<section class="auth-side"><h1>Know a sponsor’s rules before you apply</h1><ul class="auth-points">
        <li>${icon("search")}<span><b>See each sponsor’s rules up front:</b> notice, guests, value limits.</span></li>
        <li>${icon("sparkles")}<span><b>Upload your deck, or let AI draft it:</b> it reaches the sponsor in their format.</span></li>
        <li>${icon("handshake")}<span><b>From offer to agreement in one place:</b> counter, sign, chat and report.</span></li></ul></section>`;
  const err = `<p class="error-text" id="auth-err" role="alert" hidden>${icon("circle-x", "icon-sm")}<span></span></p>`;
  const showErr = (msg) => { const e = document.getElementById("auth-err"); if (!e) return toast(esc(msg)); e.hidden = false; e.querySelector("span").textContent = msg; };
  const busy = (f, on) => { const b = f.querySelector("button[type=submit]"); b.disabled = on; b.setAttribute("aria-busy", on ? "true" : "false"); };
  const friendly = (e) => {
    const m = String((e && e.message) || e || "");
    if (/invalid login/i.test(m)) return "That email and password don’t match an account.";
    if (/already registered|already exists/i.test(m)) return "An account with this email already exists. Log in instead.";
    if (/password/i.test(m) && /6|short|weak/i.test(m)) return "Use a password of at least 8 characters.";
    if (/email not confirmed/i.test(m)) return "Confirm your email first: open the link we sent you, then log in.";
    if (/rate limit/i.test(m)) return "Too many tries. Wait a minute and try again.";
    return m || "Something went wrong. Try again.";
  };

  /* ---------- log in ---------- */
  route(/^#\/login$/, () => ({
    role: "pre", page: "login", title: "Log in",
    html: `<div class="auth">${top(`<a class="btn btn-ghost" href="#/signup">Create an account</a>`)}
      <main class="auth-grid" id="main" tabindex="-1">${side("o")}
        <form class="card card-pad stack auth-form" id="loginf" novalidate>
          <h2>Log in</h2>
          <div class="field"><label for="l-email">Email</label><input class="input" id="l-email" type="email" autocomplete="email" required></div>
          <div class="field"><label for="l-pass">Password</label><input class="input" id="l-pass" type="password" autocomplete="current-password" required></div>
          ${err}
          <button class="btn btn-primary btn-block" type="submit">${icon("log-in", "icon-sm")}Log in</button>
          <p class="small muted">New here? <a href="#/signup/o">Sign up as an organizer</a> or <a href="#/signup/g">as a sponsor</a>.</p>
        </form></main></div>`,
    mount(app) {
      const f = app.querySelector("#loginf");
      f.addEventListener("submit", async (e) => {
        e.preventDefault();
        const email = f.querySelector("#l-email").value.trim(), pass = f.querySelector("#l-pass").value;
        if (!email || !pass) return showErr("Enter your email and password.");
        busy(f, true);
        try { await EF.cloud.signIn(email, pass); location.hash = EF.cloud.home(); toast(`Welcome back, ${esc((EF.cloud.me.name || "").split(" ")[0] || "there")}.`); }
        catch (x) { showErr(friendly(x)); busy(f, false); }
      });
    }
  }));

  /* ---------- sign up ---------- */
  route(/^#\/signup(?:\/([og]))?$/, (r) => {
    const role = r === "g" ? "g" : "o";
    const o = role === "o";
    return {
      role: "pre", page: "signup", title: "Create your account",
      html: `<div class="auth">${top(`<a class="btn btn-ghost" href="#/login">Log in</a>`)}
        <main class="auth-grid" id="main" tabindex="-1">${side(role)}
          <form class="card card-pad stack auth-form" id="signupf" novalidate>
            <h2>Create your account</h2>
            <fieldset class="stack-2"><legend class="label">I’m signing up as</legend>
              <div class="seg seg-wide" role="group">
                <a href="#/signup/o" aria-current="${o}">${icon("users", "icon-sm")}Event organizer</a>
                <a href="#/signup/g" aria-current="${!o}">${icon("building-2", "icon-sm")}Sponsor</a>
              </div></fieldset>
            <div class="field"><label for="s-org">${o ? "Organization" : "Company"}</label><input class="input" id="s-org" autocomplete="organization" required placeholder="${o ? "e.g. Young Innovators Cambodia" : "e.g. Smart Axiata"}">${o ? "" : `<p class="help">One account per company. You set up your listing next; organizers see it once you publish.</p>`}</div>
            <div class="cols-2"><div class="field"><label for="s-person">Your name</label><input class="input" id="s-person" autocomplete="name" required></div>
            <div class="field"><label for="s-role">Your role <span class="opt">(optional)</span></label><input class="input" id="s-role" autocomplete="organization-title" placeholder="${o ? "e.g. Programme lead" : "e.g. Partnerships lead"}"></div></div>
            <div class="field"><label for="s-email">Email</label><input class="input" id="s-email" type="email" autocomplete="email" required></div>
            <div class="field"><label for="s-pass">Password</label><input class="input" id="s-pass" type="password" autocomplete="new-password" minlength="8" required><p class="help">At least 8 characters.</p></div>
            ${err}
            <button class="btn btn-primary btn-block" type="submit">Create account${icon("arrow-right", "icon-sm")}</button>
            ${o ? `<p class="small muted">Browsing sponsors and eligibility checks are free. You start with ${EF.CREDITS.welcome} FlowCredits, enough for ${EF.apps(EF.CREDITS.welcome)} requests.</p>` : ""}
          </form></main></div>`,
      mount(app) {
        const f = app.querySelector("#signupf");
        f.addEventListener("submit", async (e) => {
          e.preventDefault();
          const bad = [...f.querySelectorAll("[required]")].find((i) => !i.value.trim() || (i.type === "email" && !/^\S+@\S+\.\S+$/.test(i.value)) || (i.type === "password" && i.value.length < 8));
          f.querySelectorAll("[aria-invalid]").forEach((i) => i.removeAttribute("aria-invalid"));
          if (bad) { bad.setAttribute("aria-invalid", "true"); bad.focus(); return showErr(bad.type === "password" ? "Use a password of at least 8 characters." : "Fill in the highlighted field."); }
          const v = (id) => (f.querySelector("#" + id) ? f.querySelector("#" + id).value.trim() : "");
          busy(f, true);
          try {
            const res = await EF.cloud.signUp({ role: o ? "organizer" : "sponsor", email: v("s-email"), password: f.querySelector("#s-pass").value, name: v("s-person"), title: v("s-role"), org: v("s-org") });
            if (res.confirm) {
              app.querySelector("#signupf").innerHTML = `<h2>Check your email</h2><p>We sent a confirmation link to <b>${esc(v("s-email"))}</b>. Open it, then <a href="#/login">log in</a>.</p>`;
              return;
            }
            location.hash = o ? "#/o/sponsors" : "#/g/listing";
            toast(o ? `Welcome, ${esc(v("s-person").split(" ")[0])}. Start by finding a sponsor.` : `Welcome, ${esc(v("s-person").split(" ")[0])}. Set up your listing so organizers can find ${esc(v("s-org"))}.`);
          } catch (x) { showErr(friendly(x)); busy(f, false); }
        });
      },
    };
  });

  /* ---------- not configured ---------- */
  route(/^#\/setup$/, () => ({
    role: "pre", page: "setup", title: "Setup needed",
    html: `<div class="auth">${top()}<main class="page" id="main" tabindex="-1" style="padding:var(--s-10) var(--s-6)">
      <section class="card card-pad stack"><h1>RokSponsor isn’t connected yet</h1>
        <p>${EF.cloud.error === "unreachable" ? "The server couldn’t be reached. Check your connection and reload." : "The server has no Supabase settings. Add <code>SUPABASE_URL</code> and <code>SUPABASE_ANON_KEY</code> to the project’s environment variables (see README.md), then redeploy."}</p>
        <button type="button" class="btn btn-primary" onclick="location.reload()">Reload</button></section></main></div>`,
  }));
})();

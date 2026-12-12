/* js/cloud.js */
/* Supabase: accounts, loading each person's data, saving what they change, live updates from the other side,
   and file storage. The screens keep calling EF.store; this file keeps the database in step with it. */
(function () {
  const C = {
    configured: false, ready: false, sb: null, session: null, me: null, aiEnabled: false, demoLogins: false,
    error: "", status: "idle", // idle | saving | offline
  };
  const clone = (x) => JSON.parse(JSON.stringify(x));
  /* key order doesn't survive the database (jsonb), so compare with sorted keys */
  const J = (x) => JSON.stringify(x, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, key) => ((o[key] = v[key]), o), {}) : v));
  /* a request from the database, with every field the screens expect */
  const fromRow = (row) => {
    const r = { ...(row.data || {}), id: row.id, ownerId: row.owner_id, sponsorId: row.sponsor_id, status: row.status };
    for (const k of ["thread", "chat", "history"]) if (!Array.isArray(r[k])) r[k] = [];
    if (!r.ask || typeof r.ask !== "object") r.ask = EF.emptyAsk();
    for (const k of ["promo", "subs", "cash"]) r.ask[k] = { ...EF.emptyAsk()[k], ...(r.ask[k] || {}) };
    if (!r.benefits || typeof r.benefits !== "object") r.benefits = {};
    if (!r.fromDeck) r.fromDeck = {};
    r.name = r.name || "Untitled event"; r.org = r.org || "Organizer";
    return r;
  };
  const newId = () => "r-" + (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "").slice(0, 12) : Math.random().toString(36).slice(2, 14));

  /* ---------- start ---------- */
  C.init = async function () {
    try {
      const cfg = await fetch("/api/config", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null));
      if (!cfg || !cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) { C.error = "not_configured"; return; }
      C.aiEnabled = !!cfg.ai; C.demoLogins = !!cfg.demoLogins;
      C.sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
      C.configured = true;
      const { data } = await C.sb.auth.getSession();
      C.session = data.session;
      if (C.session) await C.load();
      C.sb.auth.onAuthStateChange((ev, session) => {
        C.session = session;
        if (ev === "SIGNED_OUT") { C.me = null; unsubscribe(); EF.store.clear(); EF.ui.render({}); }
      });
    } catch (e) {
      console.error(e);
      C.error = "unreachable";
    } finally { C.ready = true; }
  };
  C.token = () => (C.session ? C.session.access_token : "");

  /* ---------- accounts ---------- */
  C.signUp = async function ({ role, email, password, name, title, org }) {
    const { data, error } = await C.sb.auth.signUp({ email, password, options: { data: { role, name, title, org_name: org || "" } } });
    if (error) throw error;
    C.session = data.session;
    if (C.session) await C.load();
    return { confirm: !data.session };
  };
  C.signIn = async function (email, password) {
    const { data, error } = await C.sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    C.session = data.session;
    await C.load();
  };
  C.signOut = async function () { await flush(); await C.sb.auth.signOut(); };
  C.home = () => (!C.me ? "#/login" : C.me.role === "sponsor" ? "#/g/dashboard" : "#/o/requests");

  /* ---------- load everything this person may see ---------- */
  const base = { profile: "", sponsor: "", requests: new Map() };
  const sponsorOf = (row) => ({ id: row.id, name: row.name, published: !!row.published, listing: { ...EF.newListing(row.name), ...((row.data && row.data.listing) || {}), sponsor: row.name } });
  let pendingLog = [];
  C.load = async function () {
    const uid = C.session.user.id;
    let { data: p, error } = await C.sb.from("profiles").select("*").eq("id", uid).maybeSingle();
    if (error) throw error;
    if (!p) { // the sign-up trigger hasn't run yet: wait a moment once
      await new Promise((r) => setTimeout(r, 800));
      ({ data: p } = await C.sb.from("profiles").select("*").eq("id", uid).maybeSingle());
      if (!p) throw new Error("Your profile wasn’t created. Run supabase/schema.sql, then sign up again.");
    }
    C.me = { id: p.id, role: p.role, name: p.name, email: p.email, title: p.title, org: p.org_name };
    const sponsor = p.role === "sponsor";
    let mine = null, sponsors = [];
    if (sponsor) {
      const { data: row, error: e1 } = await C.sb.from("sponsors").select("*").eq("owner_id", uid).maybeSingle();
      if (e1) throw e1;
      if (!row) throw new Error("Your sponsor company wasn’t created. Run supabase/schema.sql, then sign up again.");
      mine = sponsorOf(row);
    } else {
      const { data: rows, error: e1 } = await C.sb.from("sponsors").select("*").eq("published", true).order("name");
      if (e1) throw e1;
      sponsors = (rows || []).map(sponsorOf);
    }
    const [reqs, act] = await Promise.all([
      C.sb.from("requests").select("*").order("created_at", { ascending: false }),
      sponsor ? C.sb.from("activity").select("*").eq("sponsor_id", mine.id).order("created_at", { ascending: false }).limit(40) : Promise.resolve({ data: [] }),
    ]);
    if (reqs.error) throw reqs.error;
    const data = p.data || {};
    const requests = (reqs.data || []).map(fromRow);
    /* a brand-new organizer gets the welcome credits and an empty draft */
    if (!sponsor && !data.org) {
      data.org = { name: p.org_name || "My organization", person: p.name, role: p.title, email: p.email };
      data.fc = EF.CREDITS.welcome;
      data.ledger = [{ d: EF.DEMO_TODAY, t: "Welcome pack", n: EF.CREDITS.welcome, bal: EF.CREDITS.welcome }];
      data.draft = { ...EF.defaultDraft(), id: newId(), org: data.org.name, contact: p.name, contactRole: p.title };
      data.draftStep = 0;
    }
    EF.store.hydrate({ me: C.me, data, sponsor: mine, sponsors, requests, activity: (act.data || []).map((a) => ({ d: a.d, t: a.t })) });
    const s = EF.store.get();
    base.profile = J(profilePart(s));
    base.sponsor = J(sponsorPart(s));
    base.requests = new Map(s.requests.map((r) => [r.id, J(r)]));
    pendingLog = [];
    subscribe();
  };

  /* ---------- save what changed ---------- */
  const profilePart = (s) => (C.me && C.me.role === "organizer"
    ? { org: s.org, fc: s.fc, ledger: s.ledger, draft: s.draft, draftStep: s.draftStep, seen: s.seen }
    : { seen: s.seen, billing: s.billing });
  const sponsorPart = (s) => (s.sponsor ? { name: s.sponsor.name, published: !!s.sponsor.published, data: { listing: s.listing } } : null);
  let timer = null, saving = null, again = false;
  C.queue = function () { if (!C.me) return; clearTimeout(timer); timer = setTimeout(flush, 350); };
  C.log = function (entry) { if (C.me) pendingLog.push(entry); };
  async function flush() {
    clearTimeout(timer);
    if (!C.me || !C.sb) return;
    if (saving) { again = true; return saving; }
    saving = (async () => {
      const s = EF.store.get(), me = C.me, jobs = [];
      try {
        const prof = profilePart(s), pj = J(prof);
        if (pj !== base.profile) {
          const update = { data: prof };
          if (me.role === "organizer" && s.org) Object.assign(update, { name: s.org.person || me.name, org_name: s.org.name || me.org, title: s.org.role || me.title });
          jobs.push(C.sb.from("profiles").update(update).eq("id", me.id).then(ok(() => { base.profile = pj; })));
        }
        if (me.role === "sponsor" && s.sponsor) {
          const sp = sponsorPart(s), sj = J(sp);
          if (sj !== base.sponsor) jobs.push(C.sb.from("sponsors").update(sp).eq("id", s.sponsor.id).then(ok(() => { base.sponsor = sj; })));
        }
        const ids = new Set();
        for (const r of s.requests) {
          ids.add(r.id);
          const rj = J(r);
          if (base.requests.get(r.id) === rj) continue;
          const row = { status: r.status || "review", data: r };
          if (!base.requests.has(r.id) && me.role === "organizer") {
            jobs.push(C.sb.from("requests").upsert({ id: r.id, owner_id: me.id, sponsor_id: r.sponsorId, ...row }).then(ok(() => base.requests.set(r.id, rj), () => sendFailed(r))));
          } else {
            jobs.push(C.sb.from("requests").update(row).eq("id", r.id).then(ok(() => base.requests.set(r.id, rj))));
          }
        }
        if (me.role === "organizer") for (const id of [...base.requests.keys()]) if (!ids.has(id)) jobs.push(C.sb.from("requests").delete().eq("id", id).then(ok(() => base.requests.delete(id))));
        if (jobs.length) setStatus("saving");
        const results = await Promise.all(jobs);
        /* feed entries go after the requests they mention exist; a missed one isn't worth a warning */
        const logs = pendingLog.splice(0).filter((row) => row.sponsor);
        await Promise.all(logs.map((row) => C.sb.rpc("log_activity", { sponsor: row.sponsor, d: row.d, t: row.t }).then(({ error }) => { if (error) console.warn("feed entry skipped:", error.message); })));
        setStatus(results.every(Boolean) ? "idle" : "offline");
        if (!results.every(Boolean)) setTimeout(C.queue, 4000);
      } catch (e) { console.error(e); setStatus("offline"); setTimeout(C.queue, 4000); }
    })();
    try { await saving; } finally { saving = null; if (again) { again = false; flush(); } }
  }
  C.flush = flush;
  /* a request the database refused (e.g. the sponsor unpublished meanwhile): take it back out, refund the credits */
  function sendFailed(r) {
    EF.store.remote((st) => {
      st.requests = st.requests.filter((x) => x.id !== r.id);
      st.fc += EF.CREDITS.perApplication;
      st.ledger.unshift({ d: EF.DEMO_TODAY, t: `Refund: ${r.name || "request"} couldn’t be sent`, n: EF.CREDITS.perApplication, bal: st.fc });
    });
    EF.ui.toast(`${EF.ui.esc(r.sponsorName || "This sponsor")} isn’t taking requests right now. Your credits were refunded.`);
  }
  const ok = (then, fail) => ({ error }) => { if (error) { console.error(error); if (fail) fail(); return false; } then(); return true; };
  function setStatus(st) {
    if (C.status === st) return;
    const was = C.status; C.status = st;
    if (st === "offline" && was !== "offline") EF.ui.toast("Couldn’t save your last change. Retrying…");
  }
  addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  addEventListener("beforeunload", (e) => { if (timer || saving) { flush(); e.preventDefault(); } });

  /* ---------- live updates from the other side ---------- */
  let channel = null;
  function unsubscribe() { if (channel) { C.sb.removeChannel(channel); channel = null; } }
  function subscribe() {
    unsubscribe();
    channel = C.sb.channel("rs-" + C.me.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "requests" }, (p) => {
        const s = EF.store.get();
        if (p.eventType === "DELETE") {
          const id = p.old && p.old.id;
          if (!id) return;
          base.requests.delete(id);
          EF.store.remote((st) => { st.requests = st.requests.filter((r) => r.id !== id); });
          return;
        }
        const row = p.new;
        const r = fromRow(row);
        const rj = J(r);
        const local = s.requests.find((x) => x.id === r.id);
        if (local && J(local) === rj) { base.requests.set(r.id, rj); return; }
        base.requests.set(r.id, rj);
        EF.store.remote((st) => {
          const i = st.requests.findIndex((x) => x.id === r.id);
          if (i >= 0) st.requests[i] = r; else st.requests.unshift(r);
        });
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "activity" }, (p) => {
        if (C.me.role !== "sponsor" || p.new.sponsor_id !== EF.store.get().sponsor.id) return;
        const st0 = EF.store.get();
        if (st0.activity.slice(0, 12).some((x) => x.t === p.new.t && x.d === p.new.d)) return; // our own entry, already shown
        EF.store.remote((st) => { st.activity.unshift({ d: p.new.d, t: p.new.t }); st.activity = st.activity.slice(0, 40); });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "sponsors" }, (p) => {
        const row = p.new;
        if (!row || !row.id || C.me.role !== "organizer") return;
        EF.store.remote((st) => {
          const sp = sponsorOf(row);
          const i = st.sponsors.findIndex((x) => x.id === sp.id);
          if (!sp.published) { if (i >= 0) st.sponsors.splice(i, 1); return; }
          if (i >= 0) st.sponsors[i] = sp; else st.sponsors.push(sp);
          if (st.draft && st.draft.sponsorId === sp.id) st.listing = sp.listing;
        });
      })
      .subscribe();
  }

  /* ---------- files ---------- */
  const urls = new Map(); // storage path → { url, until }
  C.upload = async function (file, folder) {
    const safe = String(file.name).replace(/[^\w.\- ]+/g, "_").slice(-120) || "file";
    const path = `${C.me.id}/${folder}/${Date.now().toString(36)}/${safe}`;
    const { error } = await C.sb.storage.from("files").upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (error) throw error;
    EF.files.set(path, URL.createObjectURL(file));
    EF.blobs.set(path, file);
    return path;
  };
  C.isPath = (p) => typeof p === "string" && /^[0-9a-f-]{36}\//.test(p);
  C.fileName = (p) => String(p || "").split("/").pop();
  /* a signed link for showing an image; null until it has loaded, then the page re-renders */
  C.imageUrl = function (path) {
    if (EF.files.get(path)) return EF.files.get(path);
    const hit = urls.get(path);
    if (hit && hit.until > Date.now()) return hit.url;
    if (!hit || hit.until <= Date.now()) {
      urls.set(path, { url: null, until: Date.now() + 30_000 });
      C.sb.storage.from("files").createSignedUrl(path, 3600).then(({ data }) => {
        if (data && data.signedUrl) { urls.set(path, { url: data.signedUrl, until: Date.now() + 3_500_000 }); EF.ui.render({ sameRoute: true, keepScroll: true }); }
      });
    }
    return null;
  };
  C.open = async function (path) {
    const name = C.fileName(path);
    const { data, error } = await C.sb.storage.from("files").createSignedUrl(path, 600, { download: name });
    if (error || !data) { EF.ui.toast("That file couldn’t be opened."); return; }
    const a = Object.assign(document.createElement("a"), { href: data.signedUrl, rel: "noopener" });
    document.body.appendChild(a); a.click(); a.remove();
  };
  /* any link to a stored file: <a data-path="…"> */
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[data-path]");
    if (!a) return;
    e.preventDefault();
    const blob = EF.blobs.get(a.dataset.path);
    if (blob) EF.pdf.save(C.fileName(a.dataset.path), blob); else C.open(a.dataset.path);
  });

  EF.uploads = new Map(); // deck file name → storage path, once uploaded
  C.newId = newId;
  EF.cloud = C;
})();

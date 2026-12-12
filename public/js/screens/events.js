/* js/screens/events.js */
/* On-going events, both sides: Chat · Agreement · Report.
   The report is built from the agreement's deliverables (before / during / after the event);
   the sponsor approves it and the partnership closes. */
(function () {
  const { esc, icon, date, dateShort, dateRange, status, route, toast } = EF.ui;
  const st = () => EF.store.get();
  const L = (r) => EF.store.listingFor(r);
  const LIVE = ["ongoing", "report", "closed"];

  /* ---------- lists ---------- */
  let gFilter = "live";
  function listView(role) {
    const all = st().requests.filter((r) => LIVE.includes(r.status) && (role === "g" || r.ownerId === st().me.id));
    const F = [["live", "On-going", (r) => r.status === "ongoing"], ["report", "Report to review", (r) => r.status === "report"], ["closed", "Closed", (r) => r.status === "closed"]];
    const shown = role === "g" ? all.filter(F.find((f) => f[0] === gFilter)[2]) : all;
    const last = (r) => [...(r.chat || [])].reverse().find((m) => m.from !== "system") || {};
    const rows = shown.map((r) => { const m = last(r); return `<a class="rowlink ev-row" href="#/${role}/events/${r.id}${role === "g" && r.status === "report" ? "/report" : ""}">
      <span class="avatar" aria-hidden="true">${role === "g" ? EF.ui.initials(r.org) : "G"}</span>
      <div class="grow stack-2"><p class="title">${esc(r.name)}</p><p class="meta">${role === "g" ? esc(r.org) : esc(EF.SN(r))} · ${dateRange(r.dateFrom, r.dateTo)}${m.text ? `<span class="snip">${m.from === (role === "g" ? "grab" : "org") ? "You: " : ""}${esc(m.text)}</span>` : ""}</p></div>
      ${status(r, role)}${icon("chevron-right", "icon chev")}</a>`; }).join("");
    return `<div class="page">
      <div class="page-head"><div><h1>On-going events</h1><p class="lead">${role === "g" ? "Partnerships in delivery. Chat, then approve the report." : "Chat with your sponsors, then send your report."}</p></div></div>
      ${role === "g" ? `<div class="chips" role="group" aria-label="Filter">${F.map(([k, t, fn]) => `<button type="button" class="chip" data-act="evfilter" data-f="${k}" aria-pressed="${gFilter === k}">${t}<span class="count">${all.filter(fn).length}</span></button>`).join("")}</div>` : ""}
      ${shown.length ? `<div class="card list">${rows}</div>` : `<div class="card empty"><span class="badge">${icon("messages-square", "icon-lg")}</span><h2>Nothing here yet</h2><p>${role === "g" ? "Partnerships appear here once the agreement is signed." : "A partnership appears here once you sign the agreement."}</p></div>`}
    </div>`;
  }
  route(/^#\/o\/events$/, () => (st().signedUp ? { role: "o", page: "events", title: "On-going events", tip: "events", html: listView("o") } : { redirect: "#/o/signup" }));
  route(/^#\/g\/events$/, () => ({ role: "g", page: "events", title: "On-going events", tip: "gevents", html: listView("g"), actions: { evfilter: (el) => { gFilter = el.dataset.f; EF.ui.render({ sameRoute: true, keepScroll: true }); } } }));

  /* ---------- chat ---------- */
  let pendingFile = null;
  const fileLink = (name) => (EF.cloud.isPath(name) ? `<a class="file-pill" href="#" data-path="${esc(name)}">${icon("paperclip", "icon-xs")}${esc(EF.cloud.fileName(name))}</a>` : `<span class="file-pill">${icon("paperclip", "icon-xs")}${esc(name)}</span>`);
  function chat(r, role) {
    const me = role === "g" ? "grab" : "org";
    const msgs = (r.chat || []).map((m) => {
      if (m.from === "system") return `<li class="chat-sys"><span>${esc(m.text)}</span></li>`;
      const mine = m.from === me;
      const who = m.from === "grab" ? EF.SN(r) : r.contact;
      return `<li class="chat-msg ${mine ? "mine" : ""}"><div class="bubble">${m.text ? `<p>${esc(m.text)}</p>` : ""}${m.file ? fileLink(m.file) : ""}</div><span class="chat-meta">${mine ? "You" : esc(who)} · ${dateShort(m.d)}, ${m.t}</span></li>`;
    }).join("");
    const closed = r.status === "closed";
    return `<section class="card chat-card" aria-label="Chat">
      <ol class="chat-log" id="chatlog" aria-live="polite">${msgs || `<li class="chat-sys"><span>No messages yet. Say hello.</span></li>`}</ol>
      ${closed ? `<p class="card-pad small muted center">The partnership is closed. The chat is read-only.</p>` : `<form class="chat-compose" id="chatform" novalidate>
        <label class="btn btn-icon btn-ghost" for="chatfile" title="Attach a file">${icon("paperclip", "icon-sm")}<span class="sr-only">Attach a file</span></label><input class="sr-only" id="chatfile" type="file">
        <div class="grow stack-2">${pendingFile ? `<span class="file-pill">${icon("paperclip", "icon-xs")}${esc(EF.cloud.fileName(pendingFile))}<button type="button" class="chip-x" data-act="rmfile" aria-label="Remove ${esc(EF.cloud.fileName(pendingFile))}">${icon("x", "icon-xs")}</button></span>` : ""}
        <label class="sr-only" for="chatin">Message</label><textarea class="textarea chat-in" id="chatin" rows="1" placeholder="Write an update…"></textarea></div>
        <button type="submit" class="btn btn-primary">${icon("send", "icon-sm")}<span class="send-l">Send</span></button></form>`}
    </section>`;
  }

  /* ---------- report ---------- */
  function deliverables(r) {
    const t = EF.agreement.terms(r, L(r));
    return ["before", "during", "after"].map((k) => ({ k, title: EF.WHEN[k], items: t.deliver[k].map((text, j) => ({ key: `${k}-${j}`, text })) })).filter((g) => g.items.length);
  }
  const photo = (p) => {
    if (!p) return "";
    if (EF.cloud.isPath(p)) { const u = EF.cloud.imageUrl(p); return u ? `<a href="#" data-path="${esc(p)}"><img class="ph" src="${esc(u)}" alt="Photo: ${esc(EF.cloud.fileName(p))}"></a>` : `<span class="ph ph-sample" role="img" aria-label="Loading photo">${icon("image", "icon-sm")}</span>`; }
    return `<span class="ph ph-sample" role="img" aria-label="Sample photo">${icon("image", "icon-sm")}<span>${esc(p)}.jpg</span></span>`;
  };
  function report(r, role) {
    const rep = { attendance: "", note: "", ...(r.report || {}) }; rep.items = rep.items || {};
    const groups = deliverables(r);
    const total = groups.reduce((n, g) => n + g.items.length, 0);
    const done = groups.reduce((n, g) => n + g.items.filter((i) => (rep.items[i.key] || {}).done).length, 0);
    const editable = role === "o" && r.status === "ongoing";
    const head = `<div class="row between rep-head"><div class="stack-2"><h2>Event report</h2><p class="small muted">From the agreement · ${done} of ${total} done</p></div><div class="rep-meter" role="meter" aria-label="Report progress" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><i style="width:${total ? Math.round((done / total) * 100) : 0}%"></i></div></div>`;
    const banner = rep.ask && r.status === "ongoing" ? `<div class="callout warn">${icon("message-square-reply")}<span><b>${esc(EF.SN(r))} asked for more:</b> “${esc(rep.ask)}”</span></div>`
      : r.status === "report" ? `<div class="callout info">${icon("hourglass")}<span><b>Submitted ${date(rep.submittedOn)}.</b> ${role === "g" ? "Check it, then approve to close the partnership." : `${esc(EF.SN(r))} is checking it.`}</span></div>`
      : r.status === "closed" ? `<div class="callout ready">${icon("badge-check")}<span><b>Report approved ${date(rep.approvedOn)}.</b> The partnership is closed.</span></div>`
      : role === "g" ? `<div class="callout neutral">${icon("clock")}<span>The organizer hasn’t submitted the report yet.</span></div>` : "";
    const rows = groups.map((g) => `<fieldset class="rep-group"><legend>${g.title}</legend><ul class="rep-list">${g.items.map((i) => {
      const it = rep.items[i.key] || {};
      return `<li class="rep-item ${it.done ? "done" : ""}">
        ${editable ? `<label class="rep-check"><input type="checkbox" data-done="${i.key}" ${it.done ? "checked" : ""}><span>${esc(i.text)}</span></label>` : `<span class="rep-check">${icon(it.done ? "circle-check" : "circle-dashed", "icon-sm " + (it.done ? "ok" : ""))}<span>${esc(i.text)}</span></span>`}
        <div class="rep-photo">${photo(it.photo)}${editable ? (it.photo ? `<button type="button" class="btn btn-sm btn-ghost" data-act="rmphoto" data-k="${i.key}">${icon("x", "icon-sm")}<span class="sr-only">Remove photo for ${esc(i.text)}</span></button>` : `<label class="btn btn-sm" for="ph-${i.key}">${icon("camera", "icon-sm")}Add photo</label><input class="sr-only" type="file" accept="image/*" id="ph-${i.key}" data-photo="${i.key}">`) : ""}</div>
      </li>`; }).join("")}</ul></fieldset>`).join("");
    const fields = editable ? `<div class="cols-2"><div class="field"><label for="ratt">Final attendance</label><input class="input" id="ratt" type="number" min="0" inputmode="numeric" data-rf="attendance" value="${esc(rep.attendance)}"></div></div>
      <div class="field"><label for="rnote">Note to ${esc(EF.SN(r))} <span class="opt">(optional)</span></label><textarea class="textarea" id="rnote" rows="3" data-rf="note">${esc(rep.note)}</textarea></div>
      <p class="error-text" id="reperr" hidden>${icon("circle-x", "icon-sm")}<span></span></p>
      <div class="row-wrap"><button type="button" class="btn btn-primary" data-act="submitrep">${icon("send", "icon-sm")}Submit report</button></div>`
      : `<dl class="kv kv-tight"><dt>Attendance</dt><dd class="num strong">${rep.attendance ? Number(rep.attendance).toLocaleString() : "—"} <span class="muted small">of ${Number(r.guests).toLocaleString()} expected</span></dd>${rep.note ? `<dt>Note</dt><dd>${esc(rep.note)}</dd>` : ""}</dl>`;
    const grabAct = role === "g" && r.status === "report" ? `<div class="row-wrap"><button type="button" class="btn btn-primary" data-act="approverep">${icon("badge-check", "icon-sm")}Approve report and close</button><button type="button" class="btn" data-act="askmore" aria-expanded="false" aria-controls="moreform">Ask for more</button></div>
      <form id="moreform" class="stack-3" hidden novalidate><div class="field"><label for="moretext">What’s missing?</label><textarea class="textarea" id="moretext" rows="3" placeholder="e.g. Please add a photo of the pickup zone sign…"></textarea></div><div class="row-wrap"><button class="btn btn-primary" type="submit">Send to organizer</button></div></form>` : "";
    return `<section class="card card-pad stack report" aria-label="Report">${head}${banner}${rows}${fields}${grabAct}</section>`;
  }

  /* ---------- detail ---------- */
  function detail(role, id, tab) {
    const r = EF.store.request(id);
    if (!r || !LIVE.includes(r.status)) return `<div class="page"><div class="card empty"><h1>Not on-going yet</h1><a class="btn" href="#/${role}/events">Back</a></div></div>`;
    const base = `#/${role}/events/${id}`;
    const tabs = [["chat", "Chat", "message-circle"], ["agreement", "Agreement", "file-signature"], ["report", "Report", "list-todo"]];
    const o = r.offer;
    const give = EF.neg.gives(o).map((x) => x.t).join(" · ");
    return `<div class="page">
      <a class="backlink" href="#/${role}/events">${icon("arrow-left", "icon-sm")}On-going events</a>
      <div class="page-head"><div><h1>${esc(r.name)}</h1><p class="lead">${role === "g" ? esc(r.org) : `With ${esc(EF.SN(r))}`} · ${dateRange(r.dateFrom, r.dateTo)} · ${esc(r.venue)}</p></div>${status(r, role)}</div>
      <p class="small deal-line">${icon("handshake", "icon-sm")}<span><b>Agreed:</b> ${esc(give)}</span></p>
      <nav class="tabs" aria-label="Partnership">${tabs.map(([k, t, ic]) => `<a class="tab" href="${base}${k === "chat" ? "" : "/" + k}" ${tab === k ? 'aria-current="page"' : ""}>${icon(ic, "icon-sm")}${t}${k === "report" && role === "g" && r.status === "report" ? '<span class="count">1</span>' : ""}</a>`).join("")}</nav>
      ${tab === "chat" ? chat(r, role) : tab === "agreement" ? `<section class="stack-3"><div class="row-wrap between"><p class="small muted">Signed by ${esc(r.agreement.signedBy)} on ${date(r.agreement.signedOn)}</p><button type="button" class="btn btn-sm" data-act="agpdf">${icon("download", "icon-sm")}Download PDF</button></div>${EF.agreement.html(r, L(r))}</section>` : report(r, role)}
    </div>`;
  }
  function mount(role, id) {
    return (app) => {
      const log = app.querySelector("#chatlog");
      if (log) log.scrollTop = log.scrollHeight;
      const f = app.querySelector("#chatform");
      if (f) {
        const ta = f.querySelector("#chatin");
        const sendIt = () => { const t = ta.value.trim(); if (!t && !pendingFile) return ta.focus(); EF.store.chat(id, role === "g" ? "grab" : "org", t, pendingFile); pendingFile = null; document.querySelector("#chatin")?.focus(); };
        f.addEventListener("submit", (e) => { e.preventDefault(); sendIt(); });
        ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendIt(); } });
        f.querySelector("#chatfile").addEventListener("change", async (e) => {
          const file = e.target.files[0];
          if (!file) return;
          if (file.size > 20 * 1048576) return toast(`${esc(file.name)} is over 20 MB.`);
          toast(`Uploading ${esc(file.name)}…`);
          try { pendingFile = await EF.cloud.upload(file, "chat"); EF.ui.render({ sameRoute: true, keepScroll: true }); document.querySelector("#chatin")?.focus(); }
          catch (err) { toast(`${esc(file.name)} couldn’t be uploaded.`); }
        });
      }
      app.querySelectorAll("[data-done]").forEach((cb) => cb.addEventListener("change", () => EF.store.reportItem(id, cb.dataset.done, { done: cb.checked })));
      app.querySelectorAll("[data-photo]").forEach((inp) => inp.addEventListener("change", async () => {
        const file = inp.files[0];
        if (!file) return;
        if (file.size > 15 * 1048576) return toast("Photos must be under 15 MB.");
        try { const path = await EF.cloud.upload(file, "report"); EF.store.reportItem(id, inp.dataset.photo, { photo: path, done: true }); }
        catch (err) { toast("That photo couldn’t be uploaded."); }
      }));
      app.querySelectorAll("[data-rf]").forEach((el) => el.addEventListener("input", () => EF.store.reportField(id, el.dataset.rf, el.type === "number" ? Number(el.value) || "" : el.value)));
      const mf = app.querySelector("#moreform");
      if (mf) mf.addEventListener("submit", (e) => { e.preventDefault(); const t = mf.querySelector("#moretext").value.trim(); if (!t) return mf.querySelector("#moretext").focus(); EF.store.askMore(id, t); toast("Sent. The organizer sees it in the report and the chat."); });
    };
  }
  const actions = (role, id) => ({
    rmfile: () => { pendingFile = null; EF.ui.render({ sameRoute: true, keepScroll: true }); },
    samplephoto: (el) => { const n = Object.keys((EF.store.request(id).report || { items: {} }).items).length; EF.store.reportItem(id, el.dataset.k, { photo: `sample-${(n % 6) + 1}`, done: true }); },
    rmphoto: (el) => EF.store.reportItem(id, el.dataset.k, { photo: null }),
    submitrep: () => {
      const r = EF.store.request(id), rep = r.report || { items: {} };
      const groups = deliverables(r), keys = groups.flatMap((g) => g.items.map((i) => i.key));
      const left = keys.filter((k) => !(rep.items[k] || {}).done).length;
      const err = document.querySelector("#reperr");
      if (left || !rep.attendance) { err.hidden = false; err.querySelector("span").textContent = left ? `${left} item${left > 1 ? "s" : ""} still open. Tick each one you delivered.` : "Add the final attendance."; return (left ? document.querySelector("[data-done]:not(:checked)") : document.querySelector("#ratt"))?.focus(); }
      const snap = EF.store.snapshot(); EF.store.submitReport(id); window.scrollTo(0, 0); toast(`Report sent to ${esc(EF.SN(EF.store.request(id)))}.`, () => EF.store.undo(snap));
    },
    approverep: () => { const snap = EF.store.snapshot(); EF.store.approveReport(id); window.scrollTo(0, 0); toast("Report approved. The partnership is closed.", () => EF.store.undo(snap)); },
    askmore: (el) => { const f = document.querySelector("#moreform"); f.hidden = false; el.setAttribute("aria-expanded", "true"); f.querySelector("textarea").focus(); },
    agpdf: () => EF.neg.agpdf(id),
  });
  for (const role of ["o", "g"]) {
    route(new RegExp(`^#\\/${role}\\/events\\/([\\w-]+)(?:\\/(agreement|report))?$`), (id, tab) => {
      if (role === "o" && !st().signedUp) return { redirect: "#/o/signup" };
      return { role, page: "events", title: "On-going event", tip: role === "o" ? "events" : "gevents", html: detail(role, id, tab || "chat"), mount: mount(role, id), actions: actions(role, id) };
    });
  }
})();

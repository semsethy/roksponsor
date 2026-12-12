/* js/live.js */
/* Live AI: when the server has a Gemini or Claude API key (api/ai.js), these calls replace the
   built-in rules (js/ai.js). Every call returns null on absence, refusal, timeout or a bad answer, and the
   caller falls back to the built-in result, so the platform always works. Answers are data: callers escape them. */
(function () {
  let off = false, coolUntil = 0;
  const listeners = [];
  /* on when the server has a Claude key and someone is signed in */
  const on = () => !!(EF.cloud && EF.cloud.aiEnabled && EF.cloud.me) && !off && Date.now() >= coolUntil;

  async function call(input, { json = false, tier = "default", ms = 30000 } = {}) {
    if (!on()) return null;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch("/api/ai", {
        method: "POST", signal: ctl.signal,
        headers: { "content-type": "application/json", authorization: `Bearer ${EF.cloud.token()}` },
        body: JSON.stringify({ input, tier, json, maxTokens: json ? 2500 : 1200 }),
      });
      if (r.status === 503) { off = true; return null; }
      if (r.status === 429) { coolUntil = Date.now() + 60000; return null; }
      if (!r.ok) return null;
      const res = await r.json();
      const text = res && typeof res.text === "string" ? res.text : "";
      if (!json) return text.trim() || null;
      return parseJson(text);
    } catch (e) {
      return null;
    } finally { clearTimeout(timer); }
  }
  function parseJson(text) {
    if (!text) return null;
    let t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
    const a = t.indexOf("{"), b = t.lastIndexOf("}");
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { return null; }
  }
  const str = (v, n) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : "");
  const strs = (v, n, k) => (Array.isArray(v) ? v.map((x) => str(x, k)).filter(Boolean).slice(0, n) : []);

  /* ---------- shared context ---------- */
  const askText = (a) => {
    const out = [];
    if (a.promo && a.promo.on) out.push(`${EF.svcLabel(a.promo)} promo codes${a.promo.pct ? `, ${a.promo.pct}% off` : ""}${a.promo.cap ? `, capped at ${Number(a.promo.cap).toLocaleString()} KHR` : ""}${a.promo.codes ? `, ${a.promo.codes} codes` : ""}`);
    if (a.subs && a.subs.on) out.push(`${a.subs.count || "?"} ${EF.itemLabel(a)}${a.subs.purpose ? ` (${a.subs.purpose})` : ""}`);
    if (a.cash && a.cash.on) out.push(`$${Number(a.cash.amount || 0).toLocaleString()} cash${a.cash.note ? ` for ${a.cash.note}` : ""}`);
    return out.join("; ") || "nothing specific yet";
  };
  const reqBrief = (r, L) => [
    `Event: ${r.name || "(no name)"} (${r.type || "?"}), ${r.dateFrom || "?"} to ${r.dateTo || r.dateFrom || "?"}, at ${r.venue || "?"}.`,
    `Organizer: ${r.org} (contact ${r.contact || "?"}).`,
    `Guests expected: ${r.guests || "?"}; last edition: ${r.lastYear || "none given"}; audience: ${r.audience}, mostly ${r.age}.`,
    `Description: ${String(r.description || "").slice(0, 900)}`,
    `Asks ${EF.SN(r)} for: ${askText(r.ask || {})}.`,
    `Gives ${EF.SN(r)}: ${Object.entries(r.benefits || {}).map(([id, q]) => EF.benefitText(id, q, L)).join("; ") || "nothing listed"}${r.other ? `; also: ${r.other}` : ""}.`,
  ].join("\n");
  const listingBrief = (L) => [
    `${L.sponsor || "The sponsor"}'s sponsorship listing: ${L.title ? L.title + ". " : ""}${L.description}`,
    `What it offers: ${[L.asks.promo.on && EF.productsOf(L).length ? `promo codes for ${EF.productsOf(L).join(", ")}` : "", L.asks.subs.on && L.asks.subs.label ? `${L.asks.subs.label} (worth $${L.asks.subs.unitValue} each, up to ${L.asks.subs.max})` : "", L.asks.cash.on ? `cash up to $${L.asks.cash.max}` : ""].filter(Boolean).join("; ") || "not set"}.`,
    `Rules: at least ${L.minNoticeDays} days' notice, at least ${L.minGuests} guests, cities ${L.cities}. Max support ${"$" + L.maxPerGuest} per guest. Promo discount ${L.asks.promo.pctMin}-${L.asks.promo.pctMax}%, cap up to ${L.asks.promo.capMax} KHR. Cash up to $${L.asks.cash.max}.`,
    `Mission focus areas: ${L.focus.filter((f) => f.on).map((f) => `${f.id}=${f.label}`).join(", ")}.`,
    `Benefits the sponsor rates highly: ${EF.allBenefits(L).filter((b) => EF.wantOf(b.id, L) === "high").map((b) => b.label).join(", ")}.`,
    `Today is ${EF.DEMO_TODAY}. 1 USD = ${EF.KHR_PER_USD} KHR.`,
  ].join("\n");
  const threadBrief = (r) => (r.thread || []).slice(-4).map((m) => `${m.from === "grab" ? EF.SN(r) : r.org}: ${String(m.text || "").slice(0, 700)}`).join("\n\n");

  /* ---------- organizer: deck → form ---------- */
  async function mapDeck(pages, L) {
    const deck = pages.slice(0, 30).map((p) => `--- page ${p.n} ---\n${p.text.slice(0, 2500)}`).join("\n").slice(0, 24000);
    const ben = EF.allBenefits(L).map((b) => `${b.id}: ${b.label}${b.qty ? ` (count in ${b.qty})` : ""}`).join("\n");
    const prompt = `You read event sponsorship proposals for RokSponsor, a platform where Cambodian event organizers ask companies for sponsorship. This proposal is going to ${L.sponsor || "a sponsor"}. Map it onto the request form.

Return ONLY a JSON object with these keys (omit any you can't find; never invent numbers):
{"fill":{"name":string,"type":one of ${JSON.stringify(EF.typesOf(L))},"dateFrom":"YYYY-MM-DD","dateTo":"YYYY-MM-DD","venue":string,"description":"2-4 plain sentences for a sponsor","guests":number,"lastYear":number,"audience":one of ${JSON.stringify(EF.AUDIENCES)},"age":one of ${JSON.stringify(EF.AGES)},
"benefits":{benefitId:count, ...} using ONLY ids from the list below for what the sponsor gets,
"ask":{"promo":{"on":bool,"services":subset of ${JSON.stringify(EF.productsOf(L))} (this sponsor's products; leave promo off if none fit),"pct":number,"cap":number KHR,"codes":number,"perUser":number},"subs":{"on":bool,"count":number,"purpose":string},"cash":{"on":bool,"amount":number USD,"purpose":"csr"|"brand","note":string}},
"tiers":[{"id":short id,"name":string,"cash":number USD,"benefits":{benefitId:count}}] only if the deck has 2+ sponsorship tiers,
"tierFor":id of the tier asked of this sponsor (or the middle one)},
"pages":{"name":page,"dateFrom":page,"venue":page,"description":page,"guests":page,"audience":page,"benefits":page,"ask":page,"tiers":page},
"extras":[{"text":"something the sponsor gets that isn't in the benefit list","page":n}] (max 3),
"flags":[{"text":"short issue a sponsor should check","why":"one line","page":n,"crit":"event"|"audience"|"ask"|"benefits"}] (max 2, only real issues e.g. contradictory numbers)}

Benefit ids:
${ben}

Proposal text:
${deck}`;
    const out = await call(prompt, { json: true, tier: "default", ms: 45000 });
    if (!out || typeof out !== "object" || !out.fill) return null;
    return out;
  }

  /* ---------- the sponsor: first read of a request ---------- */
  async function review(r, L) {
    const e = EF.score.evaluate(r, L);
    const prompt = `You help ${L.sponsor || "a sponsor"}'s partnerships team review event sponsorship requests on RokSponsor.

${listingBrief(L)}

Request:
${reqBrief(r, L)}

The platform's own checks: ${e.flags.map((f) => `${f.kind}: ${f.title}`).join("; ") || "no issues"}. Value asked: $${Math.round(e.value.total)} ($${(Math.round(e.perGuest * 100) / 100)} per guest).
Built-in recommendation: ${EF.ai.recommend(r, L, e).sentence}

Return ONLY JSON:
{"note":"3 short plain sentences for the reviewer: what the event is and asks, the strongest reason to sponsor, and the main thing to check. No hype, no markdown.",
"mission":{"level":"high"|"med"|"low","hits":[{"id":focus id,"label":focus label,"word":"the word in the request that shows it"}]},
"recNote":"one or two sentences on how they should sponsor this event, using only what their listing offers, keeping within the listing rules, in the same spirit as the built-in recommendation but specific to this event"}`;
    const out = await call(prompt, { json: true, tier: "default" });
    if (!out || !str(out.note, 600)) return null;
    const focus = L.focus.filter((f) => f.on);
    let mission = null;
    if (out.mission && ["high", "med", "low"].includes(out.mission.level)) {
      const hits = (Array.isArray(out.mission.hits) ? out.mission.hits : []).map((h) => focus.find((f) => f.id === (h && h.id))).filter(Boolean)
        .map((f, i) => ({ id: f.id, label: f.label, word: str(out.mission.hits[i] && out.mission.hits[i].word, 30) || f.label.toLowerCase() }));
      mission = { level: out.mission.level, hits };
    }
    return { note: str(out.note, 600), mission, recNote: str(out.recNote, 400) };
  }

  /* ---------- the sponsor: counter-proposal letter ---------- */
  async function draftCounter(r, items, L) {
    const prompt = `Write ${L.sponsor || "the sponsor"}'s counter-proposal message to an event organizer on RokSponsor.

${reqBrief(r, L)}

Points the sponsor wants to make (keep every one, in this order):
${items.map((i) => `- ${i.kind === "offer" ? "Offer" : "Ask"}: ${i.label}`).join("\n") || "- Thank them and accept the request as asked"}

Earlier messages:
${threadBrief(r) || "(none)"}

Write it as a short, warm, professional email body (90-160 words) addressed "Dear ${r.contact || "team"}," and signed "Kind regards,\\n${L.sponsor || "The"} partnerships team". Plain text only, no subject line, no markdown, no placeholders.`;
    const t = await call(prompt, { tier: "default" });
    return t && t.length > 40 ? t.slice(0, 2500) : null;
  }
  async function summarizeGrab(text, r) {
    const prompt = `Summarise this message from ${EF.SN(r)} to the organizer of ${r.name} as 2-4 short bullets (max 12 words each) saying what the sponsor offers and what it wants. Return ONLY JSON: {"bullets":[string]}.

Message:
${String(text).slice(0, 3000)}`;
    const out = await call(prompt, { json: true, tier: "quick", ms: 20000 });
    const b = out && strs(out.bullets, 4, 120);
    return b && b.length ? b : null;
  }

  /* ---------- organizer: reply to the sponsor ---------- */
  async function draftReply(r, L, current) {
    const prompt = `You help an event organizer reply to ${EF.SN(r)}'s counter-proposal on RokSponsor.

${reqBrief(r, L)}

${EF.SN(r)}'s current offer: ${r.offer ? askText(r.offer) : "see the last message"}${r.offer && r.offer.adds && r.offer.adds.length ? `; it also asks for: ${r.offer.adds.map((id) => EF.benefitText(id, 1, L)).join(", ")}` : ""}.

Conversation so far:
${threadBrief(r)}

${current && current.trim() ? `The organizer's notes for the reply (use them): ${current.trim().slice(0, 800)}\n\n` : ""}Write the organizer's reply (80-150 words): thank the sponsor, accept what works, and if the cash offered is below what they asked, ask politely for a fair middle figure and offer one extra benefit in return. Address "Dear ${EF.SN(r)} team," and sign "Best regards,\\n${r.contact}, ${r.org}". Plain text only, no markdown.`;
    const t = await call(prompt, { tier: "default" });
    return t && t.length > 40 ? t.slice(0, 2500) : null;
  }
  async function summarizeOrg(text, r, L) {
    const ben = EF.allBenefits(L).map((b) => `${b.id}: ${b.label}`).join("; ");
    const prompt = `Read this reply from the event organizer ${r.org} to ${EF.SN(r)}'s offer and return ONLY JSON:
{"bullets":[2-4 short bullets, max 12 words each, of what they accept, ask for and offer],"parsed":{"cash":number USD they now ask for or 0,"offers":[benefit ids they newly offer the sponsor, from: ${ben}],"accepts":bool}}

The sponsor's offer: ${r.offer ? askText(r.offer) : "unknown"}.
Reply:
${String(text).slice(0, 3000)}`;
    const out = await call(prompt, { json: true, tier: "quick", ms: 20000 });
    if (!out) return null;
    const bullets = strs(out.bullets, 4, 120);
    const p = out.parsed || {};
    const parsed = {};
    if (Number(p.cash) > 0) parsed.cash = Math.round(Number(p.cash));
    if (Array.isArray(p.offers)) parsed.offers = p.offers.filter((id) => EF.benefit(id, L) && !(r.benefits || {})[id]);
    if (typeof p.accepts === "boolean") parsed.accepts = p.accepts;
    return bullets.length || Object.keys(parsed).length ? { bullets, parsed } : null;
  }

  /* ---------- assistant ---------- */
  async function draftFromAnswers(ans, L) {
    const prompt = `An event organizer in Cambodia answered four questions so you can draft a sponsorship request to ${L.sponsor || "a sponsor"}.
Event: ${ans.event || ""}
When and how many: ${ans.when || ""}
What they need: ${ans.need || ""}
What they can give: ${ans.give || ""}
Today is ${EF.DEMO_TODAY}.

Return ONLY JSON: {"name":string,"type":one of ${JSON.stringify(EF.typesOf(L))},"dateFrom":"YYYY-MM-DD","dateTo":"YYYY-MM-DD","venue":string,"guests":number,"audience":one of ${JSON.stringify(EF.AUDIENCES)},"age":one of ${JSON.stringify(EF.AGES)},"description":"2-3 sentences a sponsor would read","benefits":{benefitId:count} using only ids from: ${EF.allBenefits(L).map((b) => b.id).join(", ")}}. Omit what you can't tell; never invent dates.`;
    const out = await call(prompt, { json: true, tier: "quick", ms: 25000 });
    return out && typeof out === "object" ? EF.reader.sane(out, L) : null;
  }
  function mergeDraft(built, live) {
    if (!live) return built;
    const d = { ...built };
    for (const k of ["name", "type", "dateFrom", "dateTo", "venue", "guests", "audience", "age", "description"]) if (live[k] !== undefined && live[k] !== "") d[k] = live[k];
    if (live.benefits && Object.keys(live.benefits).length) d.benefits = { ...(built.benefits || {}), ...live.benefits };
    return d;
  }
  async function ask(text, msgs, state, L) {
    const d = state.draft || {};
    const hist = (msgs || []).filter((m) => m && typeof (m.text || m.html) === "string").slice(-6).map((m) => `${m.me || m.from === "me" ? "Organizer" : "Assistant"}: ${String(m.text || m.html).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 400)}`).join("\n");
    const sys = `You are "Ask RokSponsor", the assistant inside RokSponsor, a platform where event organizers in Cambodia request sponsorship from companies. Answer the organizer in 1-4 short plain sentences, no markdown, no lists unless asked.
Facts you may use: sending a request costs ${EF.CREDITS.perApplication} FC (free credits); this organizer has ${state.fc} FC. Sponsors on the platform: ${(state.sponsors || []).map((p) => p.name).join(", ") || "none yet"}.
${d.sponsorId ? `The sponsor of their current draft: ${listingBrief(L)}` : ""}
Their current draft: ${d.name ? reqBrief(d, L) : "empty"}.
If they want help writing a proposal, tell them to tap "Help me write a proposal"; to see sponsors, "Which sponsors fit my event?".`;
    const t = await call(`${sys}\n\n${hist ? `Recent chat:\n${hist}\n\n` : ""}Organizer's question: ${String(text).slice(0, 1000)}`, { tier: "quick", ms: 25000 });
    return t ? t.slice(0, 1200) : null;
  }

  EF.live = { on, onReady: (f) => listeners.push(f), mapDeck, review, draftCounter, summarizeGrab, draftReply, summarizeOrg, draftFromAnswers, mergeDraft, ask };
})();

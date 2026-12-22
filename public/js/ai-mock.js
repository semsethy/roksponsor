/* js/ai-mock.js: the built-in stand-in for the AI service. It returns the same JSON shapes the FastAPI service will
   (docs/AI_CONTRACT.md), using simple heuristics over the real file text and the rules engine (lib/fit.js).
   Good enough to demo every flow; the real service replaces it without screen changes. */
import { extract } from "./lib/file-reader.js";
import { evaluate, matchedGives, quoteFor, requestTotal, eventText } from "./lib/fit.js";
import { CITIES, EVENT_TYPES, AUDIENCES, AGES, UPLOAD, AI } from "./config.js";
import { sleep, num, int, money, joinAnd, lcFirst, isoDay, uid } from "./lib/util.js";

import { tierTotal } from "./lib/tiers.js";
const wait = (f = 1) => sleep(AI.mockDelayMs * f);
const altTier = (r) => (r.tiers || []).filter((t) => !t.main).sort((a, b) => tierTotal(a) - tierTotal(b))[0] || null;
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const iso = (y, m, d) => isoDay(new Date(y, m - 1, d));

/* ---------- reading an event out of text pages ---------- */
function findIn(pages, re) {
  for (const p of pages) { const m = p.text.match(re); if (m) return { m, page: p.n, line: (p.text.split("\n").find((l) => re.test(l)) || m[0]).trim() }; }
  return null;
}
function findDates(pages) {
  const mon = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";
  const res = [
    [new RegExp(`(\\d{1,2})\\s*(?:[–-]|to)\\s*(\\d{1,2})\\s+${mon}\\s+(20\\d\\d)`, "i"), (m) => [iso(+m[4], MONTHS[m[3].slice(0, 3).toLowerCase()], +m[1]), iso(+m[4], MONTHS[m[3].slice(0, 3).toLowerCase()], +m[2])]],
    [new RegExp(`(\\d{1,2})\\s+${mon}\\s*(?:[–-]|to)\\s*(\\d{1,2})\\s+${mon}\\s+(20\\d\\d)`, "i"), (m) => [iso(+m[5], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]), iso(+m[5], MONTHS[m[4].slice(0, 3).toLowerCase()], +m[3])]],
    [new RegExp(`${mon}\\s+(\\d{1,2})(?:\\s*[–-]\\s*(\\d{1,2}))?,?\\s+(20\\d\\d)`, "i"), (m) => [iso(+m[4], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]), iso(+m[4], MONTHS[m[1].slice(0, 3).toLowerCase()], +(m[3] || m[2]))]],
    [new RegExp(`(\\d{1,2})\\s+${mon}\\s+(20\\d\\d)`, "i"), (m) => { const d = iso(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]); return [d, d]; }],
    [/(\d{1,2})\/(\d{1,2})\/(20\d\d)/, (m) => { const d = iso(+m[3], +m[2], +m[1]); return [d, d]; }],
  ];
  for (const [re, f] of res) { const hit = findIn(pages, re); if (hit) { const [start, end] = f(hit.m); return { start, end, page: hit.page, quote: hit.m[0] }; } }
  return null;
}
const GUESTS_RE = /(\d[\d,]{1,6})\s+(?:university\s+|young\s+|local\s+)?(students|guests|people|attendees|participants|runners|fans|volunteers|founders|visitors|learners)/i;
const TYPE_KW = [[/hackathon|hack\b/i, "Hackathon"], [/bootcamp|workshop|training|course/i, "Workshop or bootcamp"], [/\brun\b|marathon|race|\bkm\b/i, "Run or sports"], [/concert|music|gig|band/i, "Concert or music"], [/food fair|street food|food festival|stalls/i, "Food fair"], [/startup|founder|pitch/i, "Startup event"], [/clean-?up|volunteer/i, "Community or volunteering"], [/book|reading|literature|art/i, "Book or arts event"], [/festival|lantern/i, "Festival"], [/youth/i, "Youth programme"]];
const AUD_KW = [[/student/i, "Students"], [/runner/i, "Runners"], [/founder|entrepreneur/i, "Founders"], [/famil/i, "Families"], [/fan|music lover/i, "Music fans"], [/volunteer/i, "Volunteers"], [/professional/i, "Young professionals"]];

export function readEvent(pages, { from = "proposal" } = {}) {
  const all = pages.map((p) => p.text).join("\n");
  const fields = [];
  const add = (key, label, value, hit, quote) => fields.push({ key, label, value: value ?? "", sourcePage: value != null && value !== "" && hit ? hit.page ?? null : null, quote: quote || (hit && hit.line) || "", status: value != null && value !== "" && !(Array.isArray(value) && !value.length) ? "found" : "missing" });

  // name
  let nameHit = findIn(pages, /^(?:event|event name|title)\s*[:\-–]\s*(.{3,80})$/im);
  let name = nameHit ? nameHit.m[1].trim() : "";
  if (!name && pages[0]) {
    const line = pages[0].text.split("\n").map((l) => l.trim()).find((l) => l.length > 3 && l.length < 70 && !/^(sponsorship\s+)?proposal$/i.test(l) && !/^page \d/i.test(l));
    if (line) { name = line.replace(/\s*[-–:]\s*sponsorship proposal.*$/i, "").replace(/^sponsorship proposal\s*[:\-–]\s*/i, ""); nameHit = { page: pages[0].n, line }; }
  }
  add("name", "Event name", name, nameHit);
  // type
  const typeHit = TYPE_KW.find(([re]) => re.test(all));
  add("type", "Event type", typeHit ? typeHit[1] : "", typeHit ? findIn(pages, typeHit[0]) : null);
  // city
  const cityHit = findIn(pages, new RegExp(`\\b(${CITIES.filter((c) => c !== "Online").join("|")})\\b`, "i"));
  add("city", "City", cityHit ? CITIES.find((c) => c.toLowerCase() === cityHit.m[1].toLowerCase()) : "", cityHit);
  // venue
  let venueHit = findIn(pages, /^(?:venue|location|where)\s*[:\-–]\s*(.{3,90})$/im);
  let venue = venueHit ? venueHit.m[1].replace(new RegExp(`,\\s*(${CITIES.join("|")})$`, "i"), "").trim() : "";
  if (!venue) { venueHit = findIn(pages, /\bat (?:the )?([A-Z][\w'’]+(?: [A-Z][\w'’]+){0,3} (?:Hall|Hub|Centre|Center|Park|Hotel|Quay|Museum|University|Institute|Stadium|Warehouse|Garden))/); venue = venueHit ? venueHit.m[1] : ""; }
  add("venue", "Venue", venue, venueHit);
  // dates
  const d = findDates(pages);
  add("dates", "Dates", d ? { start: d.start, end: d.end } : "", d ? { page: d.page } : null, d ? d.quote : "");
  // description: the first 1–2 sentences that describe the event
  let descHit = null, desc = "";
  for (const p of pages) {
    const paras = p.text.split(/\n/).map((l) => l.trim()).filter((l) => l.length > 70 && !/^[-•*]/.test(l) && !/^(event|dates?|venue)\s*:/i.test(l));
    const para = paras.find((l) => /(event|hackathon|run|festival|night|fair|bootcamp|students|guests|runners|people)/i.test(l));
    if (para) { desc = para.split(/(?<=[.!?])\s+/).slice(0, 3).join(" ").slice(0, 400); descHit = { page: p.n, line: para }; break; }
  }
  add("description", "Description", desc, descHit, desc.slice(0, 120));
  // guests
  const gHit = findIn(pages, GUESTS_RE);
  add("guests", "Expected guests", gHit ? num(gHit.m[1]) : "", gHit);
  const lastHit = findIn(pages, /last (?:year|time|edition)[^.\d]{0,30}?(\d[\d,]{1,6})|(\d[\d,]{1,6})\s+\w+\s+(?:came|attended)\s+last/i);
  add("guestsLast", "Guests last time", lastHit ? num(lastHit.m[1] || lastHit.m[2]) : "", lastHit);
  // audience
  const audHit = AUD_KW.find(([re]) => re.test(all));
  add("audience", "Main audience", audHit ? audHit[1] : "", audHit ? findIn(pages, audHit[0]) : null);
  // age group: only if the text states one
  const ageHit = findIn(pages, /(?:aged?|ages?)\s*(?:from\s*)?(\d{2})\s*(?:[–-]|to)\s*(\d{2})/i);
  let age = "";
  if (ageHit) { const lo = +ageHit.m[1]; age = lo < 18 ? "Under 18" : lo < 20 ? "18–24" : lo < 25 ? "20–30" : "25–40"; }
  add("age", "Age group", AGES.includes(age) ? age : "", ageHit);
  // needs: bullet lines under a "need" heading, or lines that say what's needed
  const needs = [];
  for (const p of pages) {
    const lines = p.text.split("\n");
    let inNeeds = false;
    for (const raw of lines) {
      const l = raw.trim();
      if (/what we need|our needs|more needs|we are looking for|support we need|how sponsors can help/i.test(l)) { inNeeds = true; continue; }
      if (/what sponsors get|in return|benefits|schedule|budget/i.test(l)) inNeeds = false;
      const bullet = /^[-•*·]\s*(.+)/.exec(l);
      if (inNeeds && bullet) needs.push({ label: bullet[1].trim().replace(/\.$/, ""), on: true, source: { page: p.n } });
    }
  }
  add("needs", "What you need from sponsors", needs.slice(0, 6), needs.length ? { page: needs[0].source.page } : null);
  // offers (what sponsors get): saved with the event, shown to sponsors
  const offers = [];
  for (const p of pages) {
    let inOffers = false;
    for (const raw of p.text.split("\n")) {
      const l = raw.trim();
      if (/what sponsors get|in return|sponsor benefits|benefits for sponsors/i.test(l)) { inOffers = true; continue; }
      if (/what we need|schedule|budget|contact/i.test(l)) inOffers = false;
      const b = /^[-•*·]\s*(.+)/.exec(l);
      if (inOffers && b) offers.push(b[1].replace(/ on our .+$/i, "").trim());
    }
  }
  const missing = fields.filter((f) => f.status === "missing").map((f) => f.key);
  return { fields, missing, offers, from };
}

/* is this a sponsorship proposal at all? */
function classify(pages, name) {
  const all = pages.map((p) => p.text).join("\n").toLowerCase();
  const kw = ["sponsor", "event", "guests", "attendees", "participants", "audience", "venue", "students", "runners", "festival", "hackathon", "proposal", "partner", "benefits", "tickets"];
  const hits = kw.filter((k) => all.includes(k)).length;
  if (hits >= 3) return { ok: true };
  const kind = /invoice|total due|amount due|tax id/.test(all) ? "an invoice" : /curriculum vitae|work experience|education\s*\n|skills/.test(all) ? "a CV" : /terms and conditions|agreement between/.test(all) ? "a contract" : null;
  return { ok: false, reason: kind ? `This looks like ${kind}, not a sponsorship proposal: we couldn't find an event name, dates, venue or audience in it.` : `We couldn't find an event in ${name}: no event name, dates, venue or audience. Is it the right file?` };
}

export async function processProposal(file, { onStep = () => {} } = {}) {
  onStep({ step: "check", label: "Checking the file" });
  await wait(0.6);
  if (!file) return { status: "rejected", reason: "No file chosen.", fields: [], missing: [] };
  if (file.size > UPLOAD.maxMb * 1e6) return { status: "rejected", reason: `This file is ${(file.size / 1e6).toFixed(1)} MB. The limit is ${UPLOAD.maxMb} MB.`, fields: [], missing: [] };
  if (!/\.(pdf|pptx|docx|txt|md)$/i.test(file.name)) return { status: "rejected", reason: "We can read PDF, PowerPoint (.pptx) and Word (.docx) files. Save the proposal in one of those and try again.", fields: [], missing: [] };
  let doc;
  try { doc = await extract(file, (i, n) => onStep({ step: "read", label: `Reading page ${i} of ${n}`, page: i, pages: n })); }
  catch (e) { return { status: "rejected", reason: /scanned|no text/.test(e.message) ? "We couldn't find any text in this file. It may be scanned images. Try the original PDF or Word file, or fill it in yourself." : `We couldn't open this file (${e.message}).`, fields: [], missing: [] }; }
  const n = doc.pages.length;
  for (let i = 1; i <= n; i++) { onStep({ step: "read", label: `Reading page ${i} of ${n}`, page: i, pages: n }); await sleep(Math.max(60, 900 / n)); }
  const c = classify(doc.pages, file.name);
  if (!c.ok) return { status: "rejected", reason: c.reason, fields: [], missing: [], pages: n };
  onStep({ step: "fill", label: "Filling your event" });
  await wait(0.8);
  const out = readEvent(doc.pages);
  onStep({ step: "missing", label: "Checking what's missing" });
  await wait(0.5);
  return { status: "valid", reason: "", ...out, pages: n };
}

export async function describeEvent(text) {
  await wait(1.2);
  const pages = [{ n: 1, text: String(text || "") }];
  const out = readEvent(pages, { from: "description" });
  out.fields.forEach((f) => { f.sourcePage = null; });
  const desc = out.fields.find((f) => f.key === "description");
  if (desc && !desc.value && text.trim().length > 20) Object.assign(desc, { value: text.trim().slice(0, 400), status: "found", quote: "" });
  if (!out.fields.find((f) => f.key === "name").value) {
    const t = out.fields.find((f) => f.key === "type").value;
    if (t) Object.assign(out.fields.find((f) => f.key === "name"), { value: `${t} ${new Date().getFullYear() + 1}`, status: "found" });
  }
  out.missing = out.fields.filter((f) => f.status === "missing").map((f) => f.key);
  return { status: text.trim().length > 15 ? "valid" : "rejected", reason: text.trim().length > 15 ? "" : "Write a few more words about the event.", ...out };
}

export async function rewriteDescription(text) {
  await wait(1);
  const s = String(text || "").trim();
  if (!s) return { text: "" };
  const sentences = s.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);
  const need = sentences.find((x) => /need|so (?:many|our|the)|because/i.test(x));
  const main = sentences.filter((x) => x !== need);
  const lead = main[0] ? main[0].replace(/^(we are organi[sz]ing|this is|our event is)\s+/i, "").replace(/^./, (c) => c.toUpperCase()) : "";
  const rest = main.slice(1, 2).join(" ");
  const out = [lead, rest, need ? `That's where a sponsor helps: ${lcFirst(need.replace(/^(so|and)\s+/i, ""))}` : ""].filter(Boolean).join(" ");
  return { text: out.slice(0, 800) };
}

/* ---------- sponsor listing from a policy ---------- */
export async function interpretRequirement(plainText) {
  await wait(0.7);
  const t = String(plainText || "").trim();
  const g = t.match(/(\d[\d,]*)\s*\+?\s*(?:guests|people|attendees|participants|visitors)/i) || t.match(/at least (\d[\d,]*)/i);
  if (g && /guest|people|attend|participant|visitor/i.test(t)) { const n = num(g[1]); return { label: `${int(n)}+ guests`, type: "number", rule: { kind: "minGuests", value: n } }; }
  const nd = t.match(/(\d+)\s*(days?|weeks?)['’]?\s*(?:notice|before|in advance|ahead)/i);
  if (nd) { const n = +nd[1] * (/week/i.test(nd[2]) ? 7 : 1); return { label: `${n}+ days' notice`, type: "number", rule: { kind: "notice", value: n } }; }
  const cities = CITIES.filter((c) => new RegExp(`\\b${c}\\b`, "i").test(t));
  if (cities.length) return { label: `In ${cities.length > 1 ? cities.slice(0, -1).join(", ") + " or " + cities[cities.length - 1] : cities[0]}`, type: "choice", options: cities, rule: { kind: "city", value: cities } };
  const mx = t.match(/\$\s?([\d,]+)/);
  if (mx && /(max|up to|or less|no more|at most|limit|budget)/i.test(t)) { const n = num(mx[1]); return { label: `${money(n)} or less in total`, type: "number", rule: { kind: "maxTotal", value: n } }; }
  if (/^(do|does|is|are|will|can|has|have|did)\b/i.test(t) || /\?$/.test(t) || /alcohol|must (be|have|provide|allow)/i.test(t)) {
    const q = t.replace(/^(must|should)\s+/i, "").replace(/\.$/, "");
    return { label: /\?$/.test(q) ? q : ucQ(q), type: "yes_no", options: ["Yes", "No"] };
  }
  const opts = t.split(/\s+or\s+|,\s*/).filter((x) => x.length < 30);
  if (opts.length >= 3) return { label: t.replace(/:.*/, ""), type: "choice", options: opts };
  return { label: t.replace(/\.$/, ""), type: "text" };
}
const ucQ = (q) => { const s = q.replace(/^./, (c) => c.toUpperCase()); return /^(is|are|do|does|will|can)\b/i.test(s) ? s + "?" : s; };

/* plain sentences ("We give…", "We want…", "Only Phnom Penh…") turned into the bullet sections a policy has,
   so a few typed lines work as well as a formatted policy file */
function proseToBullets(text) {
  const give = [], want = [], req = [];
  for (const raw of String(text).split(/(?<=[.!?])\s+|\n+/)) {
    const sn = raw.trim().replace(/[.!]+$/, "");
    if (!sn) continue;
    const g = /^(?:we|i)\s+(?:also\s+|can\s+|usually\s+)*(?:give|offer|provide|sponsor with)\s+/i.exec(sn);
    const w = /^(?:we|i)\s+(?:mostly\s+|also\s+|really\s+)*(?:want|would like|'d like|ask for|need)\s+(?:in return\s*:?\s*)?/i.exec(sn) || /^in return,?\s+(?:we\s+(?:want|ask for)\s+)?/i.exec(sn);
    if (g) give.push(...sn.slice(g[0].length).split(/,?\s+and\s+(?=up to \$|\$|[\d,]+\s)/i));
    else if (w) { const star = /mostly|really|most/i.test(w[0]); want.push(...sn.slice(w[0].length).split(/,\s*(?:and\s+)?|\s+and\s+/).filter(Boolean).map((x) => x + (star ? " (most important)" : ""))); }
    else if (/\bonly\b|at least|\d+\+?\s*(?:guests|people|students)|notice|must\b/i.test(sn)) req.push(...sn.split(/,\s*|;\s*/));
  }
  if (!give.length && !want.length && !req.length) return text;
  return [give.length ? "What we give" : "", ...give.map((x) => "- " + x.trim()), want.length ? "What we want in return" : "", ...want.map((x) => "- " + x.trim()), req.length ? "Requirements" : "", ...req.map((x) => "- " + x.trim())].filter(Boolean).join("\n");
}
export async function draftListingFromPolicy(file, { onStep = () => {}, company = "" } = {}) {
  onStep({ step: "check", label: "Checking the file" });
  await wait(0.5);
  let doc;
  try { doc = await extract(file, (i, n) => onStep({ step: "read", label: `Reading page ${i} of ${n}`, page: i, pages: n })); }
  catch (e) { return { status: "rejected", reason: `We couldn't read this file (${e.message}).` }; }
  const n = doc.pages.length;
  for (let i = 1; i <= n; i++) { onStep({ step: "read", label: `Reading page ${i} of ${n}`, page: i, pages: n }); await sleep(Math.max(80, 700 / n)); }
  onStep({ step: "fill", label: "Drafting your listing" });
  await wait(0.8);
  const gives = [], wantsBack = [], reqTexts = [];
  for (const p0 of doc.pages) {
    const p = /^\s*[-•*·]/m.test(p0.text) ? p0 : { ...p0, text: proseToBullets(p0.text) };
    let section = "";
    for (const raw of p.text.split("\n")) {
      const l = raw.trim();
      if (/what we give|we offer|our support/i.test(l)) { section = "give"; continue; }
      if (/what we want|in return|we ask for/i.test(l)) { section = "want"; continue; }
      if (/who we support|requirements|eligib|rules/i.test(l)) { section = "req"; continue; }
      if (/^[A-Z][^.]{0,40}$/.test(l) && !/^[-•*]/.test(l)) section = section && /look for/i.test(l) ? "" : section;
      const b = /^[-•*·]\s*(.+)/.exec(l);
      if (!b) continue;
      const item = b[1].trim();
      if (section === "give") {
        const category = /promo|code|voucher|discount/i.test(item) ? "promo" : /cash|money/i.test(item) ? "cash" : /space|venue|service|stall|zone|wi-?fi|set-?up/i.test(item) ? "services" : "products";
        const amounts = [...item.matchAll(/\$\s?([\d,.]+)/g)].map((m) => num(m[1]));
        const qty = item.match(/(?:up to|at most|max(?:imum)?|most)\s+([\d,]+)\s+(codes|vouchers|packs|cups|bottles|per event|items|\w+ codes)/i);
        const label = item.split(":").length > 1 ? item.split(":")[1].split(",")[0].trim() : item.split(",")[0].trim();
        gives.push({ category, label: (category === "cash" && /^up to/i.test(label) ? "Cash" : label).replace(/^./, (c) => c.toUpperCase()), detail: item.split(",").slice(1).join(",").trim(), unitValue: category === "cash" ? null : amounts[0] || null, maxQty: qty ? num(qty[1]) : null, max: category === "cash" ? amounts[0] || 0 : amounts[0] && qty ? amounts[0] * num(qty[1]) : amounts[0] || 0, sourcePage: p.n, quote: item });
      } else if (section === "want") {
        wantsBack.push({ label: item.replace(/\s*\((most important|key|priority)\)/i, "").replace(/^(our|an?)\s+/i, (m) => (m.toLowerCase().startsWith("our") ? "" : m)).replace(/^./, (c) => c.toUpperCase()), starred: /most important|key|priority|must/i.test(item), sourcePage: p.n, quote: item });
      } else if (section === "req") reqTexts.push({ text: item, page: p.n });
    }
  }
  const requirements = [];
  for (const r of reqTexts) requirements.push({ ...(await interpretRequirement(r.text)), sourcePage: r.page, quote: r.text });
  const unit = gives.filter((g) => g.maxQty && g.unitValue);
  const cash = gives.find((g) => g.category === "cash");
  const tiers = [];
  if (unit[0]) {
    const big = unit.slice(0, 2).reduce((s, g) => s + Math.round(g.maxQty * 0.6) * g.unitValue, 0) + (cash ? Math.round(cash.max * 0.5 / 100) * 100 : 0);
    tiers.push({ name: "Main partner", total: big, summary: [...unit.slice(0, 2).map((g) => `${int(Math.round(g.maxQty * 0.6))} ${lcFirst(g.label)}`), cash ? `${money(Math.round(cash.max * 0.5 / 100) * 100)} cash` : ""].filter(Boolean).join(" · "), sourcePage: null });
    tiers.push({ name: "Supporter", total: Math.round(unit[0].maxQty * 0.4) * unit[0].unitValue, summary: `${int(Math.round(unit[0].maxQty * 0.4))} ${lcFirst(unit[0].label)} · in return: 1 post`, sourcePage: null });
  }
  onStep({ step: "missing", label: "Checking what's missing" });
  await wait(0.4);
  const titleBits = gives.slice(0, 2).map((g) => lcFirst(g.label));
  return { status: gives.length ? "valid" : "rejected", reason: gives.length ? "" : "We couldn't find what you give in this file. Is it your sponsorship policy?", pages: n,
    title: titleBits.length ? `${titleBits.join(" and ").replace(/^./, (c) => c.toUpperCase())} for your event` : "", gives, wantsBack, requirements, tiers };
}

export async function suggestCriteria(objective) {
  await wait(1);
  const o = String(objective || "").toLowerCase();
  const c = [];
  if (/young|youth|student/.test(o)) c.push(["Youth audience", "Most guests are 16–30.", 30]);
  if (/ride|transport|travel/.test(o)) c.push(["Need for what you give", "Guests clearly need transport.", 30]);
  else c.push(["Need for what you give", "The event needs what you offer, in its own words.", 30]);
  if (/try|sample|taste|sales|use/.test(o)) c.push(["Chance to try it", "Guests can use or taste your product on the day.", 20]);
  c.push(["Brand visibility", "Logo, posts and stage mentions you get back.", 20]);
  c.push(["Audience size", "Number of guests against your minimum.", 15]);
  c.push(["Organizer track record", "Past events delivered and reports sent.", 10]);
  const list = c.slice(0, 5);
  const sum = list.reduce((s, x) => s + x[2], 0);
  let weights = list.map((x) => Math.round((x[2] / sum) * 100));
  weights[0] += 100 - weights.reduce((s, w) => s + w, 0);
  return { criteria: list.map((x, i) => ({ name: x[0], description: x[1], weight: weights[i] })) };
}

/* ---------- matching ---------- */
function fitReason(ev, listing) {
  const sp = listing.org.short || listing.org.name;
  const g = matchedGives(ev, listing);
  const q = g.length ? quoteFor(ev, g.map((x) => x.match).join("|")) : "";
  const starred = (listing.wants || []).filter((w) => w.starred);
  const canOffer = starred.filter((w) => w.match && (ev.offers || []).some((o) => new RegExp(w.match, "i").test(o))).length;
  const page = (ev.needs || []).find((n) => q && n.label === q && n.source)?.source?.page;
  if (!g.length) return `${sp} backs ${lcFirst(listing.title || "events like yours")}. Your event doesn't clearly need what they give, so ask only if you have a good reason.`;
  return `Your ${ev.proposal ? "proposal" : "event"} says ${q ? `“${lcFirst(q)}”${page ? ` (p.${page})` : ""}` : "you need what they offer"}. ${sp} gives ${joinAnd(g.map((x) => lcFirst(x.label)))}${starred.length ? `, and you can offer ${canOffer === starred.length ? `all ${starred.length}` : `${canOffer} of ${starred.length}`} things they want most` : ""}.`;
}
export async function rankListings(ev, listings) {
  await wait(0.7);
  return listings.map((l) => { const e = evaluate(ev, l); return { id: l.id, band: e.band, meets: e.meets, total: e.total, reason: fitReason(ev, l), score: (e.total ? e.meets / e.total : 0.5) * 100 + e.needMatch * 8 }; })
    .sort((a, b) => b.score - a.score);
}
export async function rankEvents(listing, events) {
  await wait(0.7);
  const sp = listing.org.short || listing.org.name;
  return events.map((ev) => {
    const e = evaluate(ev, listing);
    const g = matchedGives(ev, listing);
    const q = g.length ? quoteFor(ev, g.map((x) => x.match).join("|")) : "";
    const miss = e.misses.map((m) => m.req.label);
    const reason = g.length ? `${q ? `“${q}”` : "They need what you give"}: ${sp} gives ${joinAnd(g.map((x) => lcFirst(x.label)))}.${miss.length ? ` It misses ${joinAnd(miss.map(lcFirst))}, so a smaller package may suit.` : ""}` : `They don't clearly need what you give.${miss.length ? ` It also misses ${joinAnd(miss.map(lcFirst))}.` : ""}`;
    return { id: ev.id, band: e.band, meets: e.meets, total: e.total, reason, score: (e.total ? e.meets / e.total : 0.5) * 100 + e.needMatch * 8 };
  }).sort((a, b) => b.score - a.score);
}

/* ---------- the request ---------- */
const round = (n, to) => Math.max(to, Math.round(n / to) * to);
export async function suggestPackage(ev, listing) {
  await wait(1.1);
  const matched = matchedGives(ev, listing);
  const pick = matched.length ? matched : (listing.gives || []).slice(0, 1);
  const maxRule = (listing.requirements || []).find((r) => r.rule && r.rule.kind === "maxTotal");
  const limit = maxRule ? maxRule.rule.value : Infinity;
  const items = pick.map((g) => {
    if (g.category === "cash") return { giveId: g.id, label: g.label, value: Math.min(g.max, round(g.max * 0.9, 100)), note: "", suggested: true };
    if (g.unitValue && g.maxQty) { const qty = Math.min(g.maxQty, round(num(ev.guests) || g.maxQty / 2, 50)); return { giveId: g.id, label: g.label, qty, value: Math.round(qty * g.unitValue), note: "", suggested: true }; }
    return { giveId: g.id, label: g.label, value: g.value || g.max || 0, note: "", suggested: true };
  });
  let total = items.reduce((s, i) => s + i.value, 0);
  const cash = items.find((i) => listing.gives.find((g) => g.id === i.giveId)?.category === "cash");
  if (total > limit && cash) { cash.value = Math.max(0, cash.value - (total - limit) - 100); total = items.reduce((s, i) => s + i.value, 0); }
  const returns = (listing.wants || []).map((w) => {
    const offered = (ev.offers || []).find((o) => w.match && new RegExp(w.match, "i").test(o));
    return { wantId: w.id, label: offered || w.label, starred: !!w.starred, on: !!(w.starred || offered) && (w.starred ? true : !!offered), qty: w.qty ? 2 : undefined, suggested: true };
  });
  const unit = items.find((i) => i.qty);
  const smallerOption = unit && items.length > 1 ? { label: `${unit.label.split("/")[0].trim().replace(/ codes?$/i, "")} only`.replace(/^GrabCar only$/, "Ride codes only"), total: unit.value, summary: `${int(unit.qty)} ${lcFirst(unit.label)}, with 1 announcement post${returns.find((r) => /ticket/i.test(r.label)) ? " and the code on tickets" : ""} in return.` } : null;
  const need = matched.length ? quoteFor(ev, matched.map((x) => x.match).join("|")) : "";
  const page = (ev.needs || []).find((n) => n.label === need && n.source)?.source?.page;
  const sp = listing.org.short || listing.org.name;
  const starred = returns.filter((r) => r.starred);
  const reason = `${need ? `Your proposal says ${lcFirst(need)}${page ? ` (p.${page})` : ""}, and ` : ""}${sp} gives ${joinAnd(pick.map((g) => lcFirst(g.label)))}.${starred.length ? ` It also offers ${starred.every((r) => r.on) ? `all ${starred.length}` : starred.filter((r) => r.on).length} things ${sp} wants most.` : ""} Change anything you like.`;
  return { items, returns, smallerOption, reason };
}
/* 1–3 named tiers: the full package as the ask, plus a smaller tier the sponsor can say yes to instead */
export async function suggestTiers(ev, listing) {
  const pkg = await suggestPackage(ev, listing);
  const named = listing.tiers || [];
  const strip = (r) => ({ wantId: r.wantId, label: r.label, qty: r.qty || 1, suggested: true });
  const tiers = [{ id: "t1", name: named[0]?.name || "Partner", main: true, items: pkg.items, returns: pkg.returns.filter((r) => r.on).map(strip) }];
  const unit = pkg.items.find((i) => i.qty);
  if (unit && pkg.items.length > 1) {
    const small = { ...unit, qty: Math.max(50, Math.round(unit.qty * 0.6 / 50) * 50) };
    small.value = Math.round(small.qty * (unit.value / unit.qty));
    const back = pkg.returns.filter((r) => r.on && r.starred).slice(0, 2).map((r) => ({ ...strip(r), qty: 1 }));
    tiers.push({ id: "t2", name: named[1]?.name || "Supporter", main: false, items: [small], returns: back.length ? back : pkg.returns.filter((r) => r.on).slice(0, 1).map(strip) });
  }
  const sp = listing.org.short || listing.org.name;
  return { tiers, reason: `${pkg.reason.replace(/ Change anything you like\.$/, "")} ${tiers.length > 1 ? `The “${tiers[1].name}” tier gives ${sp} a cheaper way to say yes.` : ""} Change anything you like.`.replace(/\s+/g, " ").trim() };
}

export async function draftNote({ event, listing, items, returns }) {
  await wait(1);
  const sp = listing.org.short || listing.org.name;
  const need = quoteFor(event, matchedGives(event, listing).map((g) => g.match).join("|") || "need") || event.description.split(/(?<=[.!?])\s+/)[1] || "";
  const gets = (returns || []).filter((r) => r.on).map((r) => (r.qty > 1 ? `${r.qty === 2 ? "two" : r.qty} ${lcFirst(r.label).replace(/post$/, "posts")}` : lcFirst(r.label)));
  const role = /ride|code/i.test(items.map((i) => i.label).join(" ")) ? "ride partner" : /data/i.test(items.map((i) => i.label).join(" ")) ? "data partner" : /coffee/i.test(items.map((i) => i.label).join(" ")) ? "coffee partner" : "partner";
  return { text: `${need ? need.replace(/^./, (c) => c.toUpperCase()).replace(/[.\s]*$/, ".") + " " : ""}We'd love ${sp} to be our ${role}${gets.length ? `: ${joinAnd(gets)}` : ""}.`.slice(0, 600) };
}

const RATING_TEXT = ["No evidence", "Weak", "Some", "Good", "Strong"];
export async function scoreRequest(r) {
  await wait(1.2);
  const ev = r.event, listing = r.listing, sp = listing.org.short || listing.org.name;
  const e = evaluate(ev, listing, r);
  const guestsRule = (listing.requirements || []).find((x) => x.rule && x.rule.kind === "minGuests");
  const maxRule = (listing.requirements || []).find((x) => x.rule && x.rule.kind === "maxTotal");
  const starred = (listing.wants || []).filter((w) => w.starred);
  const offeredStar = starred.filter((w) => (r.returns || []).some((x) => x.wantId === w.id && x.on !== false));
  const matched = matchedGives(ev, listing);
  const needQuote = matched.length ? quoteFor(ev, matched.map((g) => g.match).join("|")) : "";
  const total = requestTotal(r);
  const criteria = (listing.criteria || []).map((c) => {
    const n = c.name.toLowerCase();
    let rating = 2, quote = "";
    if (/need|ride|digital|coffee|learning|moment|use|sampling|payment/.test(n)) { rating = matched.length ? (needQuote ? 4 : 3) : 1; quote = needQuote ? `“${needQuote}”` : "Not mentioned in the proposal"; }
    else if (/size|crowd|famil/.test(n)) { const min = guestsRule ? guestsRule.rule.value : 100, g = num(ev.guests); rating = g >= 2 * min ? 4 : g >= min ? 3 : g >= min / 2 ? 2 : 1; quote = `${int(g)} expected${ev.guestsLast ? `, ${int(ev.guestsLast)} last time` : ""}`; }
    else if (/visib/.test(n)) { rating = !starred.length ? 3 : offeredStar.length === starred.length ? 4 : offeredStar.length >= 2 ? 3 : offeredStar.length ? 2 : 1; quote = (r.returns || []).filter((x) => x.on !== false).map((x) => x.label).join(" · ") || "Nothing offered"; }
    else if (/track|record/.test(n)) { const d = r.organizer.delivered || 0; rating = d >= 5 ? 4 : d >= 2 ? 3 : d >= 1 ? 2 : 1; quote = `${d} sponsorships delivered on RokSponsor`; }
    else if (/value|money|cost/.test(n)) { const per = total / Math.max(1, num(ev.guests)); rating = maxRule && total > maxRule.rule.value ? 1 : per < 2 ? 4 : per < 4 ? 3 : 2; quote = `${money(total)} for ${int(ev.guests)} guests (${money(per)} a guest)${maxRule && total > maxRule.rule.value ? `, over your ${money(maxRule.rule.value)} limit` : ""}`; }
    else if (/youth|young|creative|audience/.test(n)) { rating = /student|founder|music|runner/i.test(ev.audience) || /18–24|20–30/.test(ev.age || "") ? 4 : 2; quote = `${ev.audience || "Audience not given"}${ev.age ? `, mostly ${ev.age}` : ""}`; }
    const max = Number(c.weight) || 0;
    return { name: c.name, rating, ratingText: RATING_TEXT[rating], points: Math.round((max * rating) / 4), max, evidenceQuote: quote };
  });
  const score = criteria.reduce((s, c) => s + c.points, 0);
  const hardMisses = e.misses.filter((m) => !m.warn).length;
  let band = score >= 75 ? "Strong" : score >= 55 ? "Good" : "Partial";
  if (hardMisses && band === "Strong") band = "Good"; // a missed requirement never shows as a strong fit
  const checks = e.rows.map((x) => ({ requirement: x.req.label, ok: x.ok, warn: !!x.warn, evidence: x.evidence }));
  const over = maxRule && total > maxRule.rule.value ? total - maxRule.rule.value : 0;
  const misses = e.misses.filter((m) => !m.warn).map((m) => lcFirst(m.req.label));
  const recommendation = misses.length ? `Misses ${joinAnd(misses)}. You can still say yes: a smaller package may suit.` : over ? `A good match, but ${money(over)} over your limit. ${altTier(r) ? `Their “${altTier(r).name}” tier (${money(tierTotal(altTier(r)))}) fits.` : "Ask them for a smaller package."}` : band === "Strong" ? "A strong match for your listing. Worth a message." : "A reasonable match. Check the details in your first message.";
  const sizeWord = num(ev.guests) >= 1000 ? "A large" : num(ev.guests) >= 400 ? "A mid-sized" : "A small";
  const summary = `${sizeWord} ${lcFirst(ev.type || "event")}${needQuote ? ` where ${lcFirst(needQuote).replace(/^so\s+/, "")}` : ""}${matched.length ? `, which is what your ${lcFirst(matched[0].label)} solve${/s$/.test(matched[0].label) ? "" : "s"}` : ""}.${over ? ` The ask is ${money(over)} over your limit${altTier(r) ? `; their “${altTier(r).name}” tier fits` : ""}.` : ""}${misses.length ? ` It misses ${joinAnd(misses)}.` : ""}`;
  const questions = [], asks = [];
  const codeItem = (r.items || []).find((i) => /code|voucher/i.test(i.label));
  if (codeItem && !codeItem.note) { questions.push("How the codes reach guests: by email, on tickets or at the door?"); asks.push("how will the codes reach your guests: by email, on tickets or at the door?"); }
  else if (codeItem) { questions.push(`How the codes reach guests: the request says “${codeItem.note}”. Is that for every guest?`); asks.push(`you wrote “${codeItem.note}” for the codes: is that for every guest?`); }
  if ((r.items || []).some((i) => /zone|stall|booth|space/i.test(i.label))) { questions.push("Where the pick-up zone or stall would be: there's no site map."); asks.push("could you send a site map showing where the pick-up zone would be?"); }
  if (!ev.guestsLast) { questions.push("How many came last time: the proposal doesn't say."); asks.push("how many guests came last time?"); }
  const first = `Hi ${(r.organizer.contact?.name || "there").split(" ")[0]}, ${sp} would like to support ${ev.name}.${over && altTier(r) ? ` Our limit is ${money(maxRule.rule.value)}, so could we start from your “${altTier(r).name}” tier (${money(tierTotal(altTier(r)))})?` : ""}${asks.length ? ` One question first: ${asks[0]}` : ""}${asks[1] ? ` And ${asks[1]}` : ""}`;
  return { total: score, band, criteria, checks, recommendation, summary, questions: questions.slice(0, 2), firstMessage: first };
}

export async function draftDecline(r) {
  await wait(1);
  const sp = r.listing.org.short || r.listing.org.name;
  const misses = (r.eval?.misses || []).map((m) => lcFirst(m.req.label));
  const why = misses.length ? `it doesn't meet our ${misses.length === 1 ? "requirement" : "requirements"} for ${joinAnd(misses)}` : r.eval?.rows.some((x) => x.warn) ? "the package is above what we can give per event right now" : `it isn't the kind of event ${sp} is backing this quarter`;
  return { text: `Hi ${(r.organizer.contact?.name || "there").split(" ")[0]}, thank you for thinking of ${sp} for ${r.event.name}. We read it carefully, but ${why}. We'd be glad to see a request from you for a future event.` };
}

export async function draftReport({ event, sponsor, guests, numbers = [], proofs = [] }) {
  await wait(1.1);
  const exp = num(event.guests), g = num(guests);
  const diff = g && exp ? g - exp : 0;
  const nums = numbers.filter((n) => n.value).map((n) => `${int(n.value)} ${lcFirst(n.label)}`);
  const done = proofs.filter((p) => p.done).map((p) => lcFirst(p.label));
  return { text: `${g ? `${int(g)} people came${diff > 0 ? `, ${int(diff)} more than planned` : diff < 0 ? `, ${int(-diff)} fewer than planned` : ""}.` : ""}${nums.length ? ` ${nums.join(", ").replace(/^./, (c) => c.toUpperCase())}.` : ""}${done.length ? ` ${sponsor.short || sponsor.name} got ${joinAnd(done)}, with photos attached.` : ""} Thank you for backing ${event.name}.`.trim() };
}

export const _test = { readEvent, classify, uid };

/* js/data.js */
/* RokSponsor shared definitions: event types, benefits, the shape of a listing and a request.
   Each sponsor's own rules, limits, weights, budget and focus areas live in its listing.
   All organizers, events and other sponsors are fictional. */
window.EF = window.EF || {};

/* today, in the viewer's own time zone (YYYY-MM-DD) */
EF.DEMO_TODAY = ((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`)(new Date());
EF.KHR_PER_USD = 4000; // fixed demo rate, labelled wherever money is converted

EF.EVENT_TYPES = ["Conference", "Workshop", "Youth programme", "Festival", "Concert", "Exhibition", "Sports event", "University event", "Community event", "Political event"];
EF.typesOf = (L) => [...new Set([...EF.EVENT_TYPES, ...Object.keys((L && L.eventTypes) || {})])];
EF.isCustomType = (t) => !EF.EVENT_TYPES.includes(t);
EF.AUDIENCES = ["Students", "Young professionals", "Tourists", "Families", "Mixed"];
EF.AGES = ["Under 18", "18–24", "25–34", "35–44", "45+"];

/* What a sponsor can give, in three generic kinds:
   promo  — promo codes or vouchers for the sponsor's own products (each sponsor names its products)
   subs   — in-kind items or prizes (each sponsor names the item and sets its value)
   cash   — cash
   A promo scheme stores product names, so it reads the same everywhere without a lookup. */
EF.service = (id) => ({ id, label: String(id || "Product"), icon: "tag" });
EF.svcIds = (p) => (!p ? [] : Array.isArray(p.services) ? p.services : p.service ? [p.service] : []);
EF.svcLabel = (p) => { const l = EF.svcIds(p); return l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}` : l[0] || "promo"; };
/* products in the order the sponsor added them (the database doesn't keep key order, so `list` does) */
EF.productNames = (L) => { const P = (L && L.asks && L.asks.promo) || {}, sv = P.services || {}; return [...new Set([...(P.list || []), ...Object.keys(sv)])].filter((k) => k in sv); };
EF.productsOf = (L) => (!L || !L.asks || !L.asks.promo || L.asks.promo.on === false ? [] : EF.productNames(L).filter((k) => L.asks.promo.services[k]));
/* the in-kind item: its name and value come from the sponsor's listing, copied onto each ask */
EF.itemLabel = (a) => (a && a.subs && a.subs.label) || "in-kind items";
EF.itemUnit = (a) => Number(a && a.subs && a.subs.unit) || 10;
EF.SN = (r) => (r && r.sponsorName) || "the sponsor";

/* Benefits an organizer can offer, grouped as in real proposals (in-kind report, tiered deck).
   qty: the unit when a count matters. when: before | during | after the event (agreement + report). */
EF.BENEFIT_GROUPS = [
  { id: "logo", label: "Logo placement", icon: "badge-check", items: [
    { id: "backdrop", label: "Logo on the backdrop", when: "during" },
    { id: "xstand", label: "X-stands", qty: "stands", when: "during" },
    { id: "ticket", label: "Logo on tickets", when: "before" },
    { id: "certificate", label: "Logo on certificates", when: "after" },
    { id: "merch", label: "Logo on merchandise", when: "during" },
    { id: "booklet", label: "Logo in the event booklet", when: "before" },
    { id: "slide", label: "Logo on the master slide", when: "during" },
    { id: "email", label: "Logo in the email to guests", when: "before" },
    { id: "website", label: "Logo on the website", when: "before" },
    { id: "recap", label: "Logo on the photo recap", when: "after" },
    { id: "feedback", label: "Logo on the feedback form", when: "after" },
    { id: "videoend", label: "Logo at the end of the event video", when: "after" },
  ] },
  { id: "social", label: "Social media", icon: "megaphone", items: [
    { id: "announce", label: "Announcement post", qty: "posts", when: "before" },
    { id: "thanks", label: "Appreciation post", when: "after" },
    { id: "dedicated", label: "Dedicated sponsor post", qty: "posts", when: "before" },
    { id: "crosspost", label: "Cross-post with the sponsor", when: "before", sub: "You post the event promoting the sponsor; the sponsor posts about your event." },
  ] },
  { id: "booth", label: "Booth and product", icon: "gift", items: [
    { id: "booth", label: "Booth at the venue", when: "during" },
    { id: "display", label: "Product display", when: "during" },
    { id: "leaflets", label: "Leaflet distribution", when: "during" },
    { id: "giftpack", label: "Item in the guest gift pack", when: "during" },
  ] },
  { id: "mobility", label: "Mobility on site", icon: "car", items: [
    { id: "pickup", label: "Branded pickup and drop-off zone", when: "during" },
    { id: "led", label: "LED screen slot", when: "during" },
  ] },
  { id: "invite", label: "Special invitation", icon: "ticket", items: [
    { id: "vip", label: "VIP seats", qty: "seats", when: "during" },
    { id: "tour", label: "VIP delegation tour", when: "during" },
  ] },
  { id: "rep", label: "VIP representative", icon: "user", items: [
    { id: "speak", label: "Speaking slot", when: "during" },
    { id: "speech", label: "Thank-you speech to the sponsor", when: "during" },
    { id: "panel", label: "Seat on a panel", when: "during" },
  ] },
  { id: "ceremony", label: "Certificate or gift ceremony", icon: "award", items: [
    { id: "ceremony", label: "Certificate of appreciation on stage", when: "during" },
    { id: "prize", label: "Sponsor presents a prize", when: "during" },
  ] },
  { id: "video", label: "Marketing video", icon: "presentation", items: [
    { id: "promovideo", label: "Sponsor video, up to 3 minutes", when: "during" },
    { id: "feature", label: "Sponsor featured in the event video", when: "after" },
  ] },
];
EF.WHEN = { before: "Before the event", during: "During the event", after: "After the event" };
EF.allBenefits = (L) => [...EF.BENEFIT_GROUPS.flatMap((g) => g.items.map((b) => ({ ...b, group: g.id }))), ...((L && L.customBenefits) || []).map((b) => ({ ...b, group: "custom", custom: true }))];
EF.benefit = (id, L) => EF.allBenefits(L).find((b) => b.id === id);
EF.benefitText = (id, qty, L) => { const b = EF.benefit(id, L); if (!b) return id; return b.qty && qty > 1 ? `${b.label} (${qty} ${b.qty})` : b.qty && qty === 1 ? `${b.label} (1 ${b.qty.replace(/s$/, "")})` : b.label; };

EF.WEIGHT = { high: 3, med: 2, low: 1 };
EF.WEIGHT_LABEL = { high: "High", med: "Medium", low: "Low" };

/* A new sponsor's listing: empty until they fill it in and publish. */
EF.newListing = (name) => ({
  sponsor: name || "",
  title: "",
  description: "",
  minNoticeDays: 21,
  replyDays: 5,
  minGuests: 50,
  cities: "",
  eventTypes: Object.fromEntries(EF.EVENT_TYPES.map((t) => [t, t !== "Political event"])),
  asks: {
    promo: { on: false, services: {}, list: [], pct: 30, pctMin: 10, pctMax: 50, cap: 4000, capMax: 8000, maxValue: 1000 },
    subs: { on: false, max: 10, label: "", unitValue: 10 },
    cash: { on: false, max: 1000 },
  },
  maxPerGuest: 5, // USD of total support per expected guest before it's flagged
  wants: {}, // benefit id → high | med; anything not listed is "low"
  customBenefits: [],
  focus: [
    { id: "youth", label: "Youth", on: false },
    { id: "education", label: "Education", on: false },
    { id: "digital", label: "Digital inclusion", on: false },
    { id: "safety", label: "Road safety", on: false },
    { id: "women", label: "Women in tech", on: false },
    { id: "local", label: "Local businesses", on: false },
    { id: "health", label: "Health", on: false },
    { id: "environment", label: "Environment", on: false },
    { id: "culture", label: "Arts and culture", on: false },
    { id: "sport", label: "Sport", on: false },
  ],
  budget: { period: "", inkind: 0, cash: 0, usedInkind: 0, usedCash: 0 },
  visibility: "public",
});
EF.defaultListing = () => EF.newListing("");
/* what a listing still needs before it can be published */
EF.listingGaps = (L) => {
  const g = [];
  if (!String(L.title || "").trim()) g.push("a title");
  if (!String(L.description || "").trim()) g.push("a short description");
  if (!String(L.cities || "").trim()) g.push("the cities you sponsor in");
  const A = L.asks || {};
  if (!((A.promo && A.promo.on && EF.productsOf(L).length) || (A.subs && A.subs.on && String(A.subs.label || "").trim()) || (A.cash && A.cash.on))) g.push("at least one kind of support (promo codes with a product, in-kind items with a name, or cash)");
  if (!Object.values(L.eventTypes || {}).some(Boolean)) g.push("at least one event type");
  return g;
};
EF.wantOf = (id, L) => (L.wants && L.wants[id]) || (L.customBenefits || []).find((b) => b.id === id)?.want || "low";

/* The organizer's own draft starts empty: the deck reader (or the assistant) fills it. */
EF.emptyAsk = () => ({
  promo: { on: false, services: [], pct: "", cap: "", codes: "", perUser: "" },
  subs: { on: false, count: "", purpose: "", label: "", unit: "" },
  cash: { on: false, amount: "", purpose: "csr", note: "" },
});
EF.defaultDraft = () => ({
  id: "r-voyage",
  org: "Young Innovators Cambodia",
  contact: "Sokha Chan", contactRole: "Programme lead",
  name: "", type: "Youth programme", dateFrom: "", dateTo: "", venue: "", description: "",
  guests: "", lastYear: "", audience: "Students", age: "18–24",
  benefits: {}, other: "",
  ask: EF.emptyAsk(),
  tiers: [{ id: "t1", name: "Partner" }], tierFor: "t1", // see EF.tiersOf
  cur: "KHR", // how step 3 shows money; values are always stored as cap in KHR and cash in USD
  proposal: null, // { name, size, deck } once a deck is attached
  source: null, // "deck" | "manual" | "assistant"
  fromDeck: {}, // field → page the reader took it from
});

/* Package tiers, made by the organizer (any number, any names; the sponsor sets none).
   The tier marked `tierFor` is the one the organizer asks the sponsor for. Its asks and benefits ARE the request's own
   `ask` and `benefits`, so scoring, the AI package, counters and the agreement read it unchanged; every other
   tier keeps its own in tiers[i]. A request without tiers reads as one tier. */
EF.tiersOf = (r) => {
  const list = r && Array.isArray(r.tiers) && r.tiers.length ? r.tiers : [{ id: "t1", name: "Partner" }];
  const main = r && list.some((t) => t.id === r.tierFor) ? r.tierFor : list[0].id;
  return list.map((t) => (t.id === main ? { ...t, ask: r.ask, benefits: r.benefits, main: true } : { ask: EF.emptyAsk(), benefits: {}, ...t, main: false }));
};
EF.mainTier = (r) => EF.tiersOf(r).find((t) => t.main);
/* what a tier asks for, in USD: cash, promo codes at full use, and how many subscriptions */
EF.tierValue = (a) => {
  const n = (v) => Number(v) || 0;
  const cash = a.cash.on ? n(a.cash.amount) : 0;
  const codes = a.promo.on ? Math.round((n(a.promo.codes) * n(a.promo.cap)) / EF.KHR_PER_USD) : 0;
  return { cash, codes, subs: a.subs.on ? n(a.subs.count) : 0, total: cash + codes };
};

/* Business model (Dararith's deck, slides 6–10). All prices are PROPOSED: not yet tested with customers. */
EF.CREDITS = {
  perApplication: 10,
  fcPrice: 0.1,
  welcome: 30,
  packs: [
    { id: "p50", fc: 50, bonus: 0, price: 5 },
    { id: "p120", fc: 120, bonus: 20, price: 10 },
    { id: "p260", fc: 260, bonus: 60, price: 20 },
    { id: "p500", fc: 500, bonus: 150, price: 35 },
  ],
};
EF.apps = (fc) => Math.floor(fc / EF.CREDITS.perApplication);
EF.PLANS = [
  { id: "explorer", name: "Explorer", price: 0, who: "For sponsors who want to try the platform.", features: ["1 active opportunity", "Basic proposal management"] },
  { id: "starter", name: "Starter", price: 39, who: "For small businesses.", features: ["3 active opportunities", "Automated screening"] },
  { id: "professional", name: "Professional", price: 99, who: "For established businesses.", recommended: true, features: ["10 active opportunities", "Advanced matching", "Budget tracking", "Approval workflow"] },
  { id: "enterprise", name: "Enterprise", price: 249, from: true, who: "For large corporations.", features: ["Custom approval workflow", "Advanced analytics", "Integration options", "Dedicated support"] },
];
EF.plan = (id) => EF.PLANS.find((p) => p.id === id);
EF.REVIEW_SAMPLE = { proposals: 40, minutesBefore: 60, minutesAfter: 15, hourly: 12 };

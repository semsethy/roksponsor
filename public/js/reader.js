/* js/reader.js */
/* The deck reader: pulls the text out of a real file in the browser (PDF via the bundled pdf.js,
   PowerPoint and Word by unzipping their XML, text files as they are), then turns it into the request form.
   With live AI the mapping is done by the model (EF.live.mapDeck); otherwise by the rules below. */
(function () {
  const num = (v) => Number(String(v == null ? "" : v).replace(/[,\s]/g, "")) || 0;
  const clean = (t) => String(t || "").replace(/ /g, " ").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();

  /* ---------- zip (PPTX, DOCX) ---------- */
  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === "undefined") throw new Error("this browser can’t unzip files");
    const ds = new DecompressionStream("deflate-raw");
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }
  async function unzip(buf, want) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("not a valid Office file");
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    const dec = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + xlen + clen;
      if (!want(name)) continue;
      const lh = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
      const data = u8.subarray(lh, lh + csize);
      files[name] = dec.decode(method === 0 ? data : await inflateRaw(data));
    }
    return files;
  }
  const xmlText = (xml) => xml.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([\da-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, "&");
  function paras(xml, p, t) { // text of each paragraph: <a:p>…<a:t>x</a:t>…</a:p>
    const out = [];
    const reP = new RegExp(`<${p}[ >][\\s\\S]*?</${p}>`, "g"), reT = new RegExp(`<${t}(?: [^>]*)?>([\\s\\S]*?)</${t}>`, "g");
    for (const m of xml.match(reP) || []) {
      let s = "", x;
      while ((x = reT.exec(m))) s += xmlText(x[1]);
      if (/<(a|w):(tab|br)\b/.test(m) && !s.trim()) continue;
      if (s.trim()) out.push(s.trim());
    }
    return out;
  }
  async function readPptx(buf) {
    const files = await unzip(buf, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    const names = Object.keys(files).sort((a, b) => num(a.match(/(\d+)\.xml$/)[1]) - num(b.match(/(\d+)\.xml$/)[1]));
    return names.map((n, i) => ({ n: i + 1, text: paras(files[n], "a:p", "a:t").join("\n") }));
  }
  async function readDocx(buf) {
    const files = await unzip(buf, (n) => n === "word/document.xml");
    const xml = files["word/document.xml"] || "";
    /* Word has no pages we can see: a heading (or every ~18 paragraphs) starts a new "page" */
    const pages = [];
    let cur = [];
    for (const m of xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []) {
      let t = "", x;
      const re = /<w:t(?: [^>]*)?>([\s\S]*?)<\/w:t>/g;
      while ((x = re.exec(m))) t += xmlText(x[1]);
      t = t.trim();
      if (!t) continue;
      const head = /<w:pStyle w:val="(Heading|Title)/i.test(m);
      if ((head && cur.length) || cur.length >= 18) { pages.push(cur); cur = []; }
      cur.push(t);
    }
    if (cur.length) pages.push(cur);
    return pages.map((ls, i) => ({ n: i + 1, text: ls.join("\n") }));
  }

  /* ---------- PDF: pdf.js is bundled as text and started on first use (main thread, no worker file needed) ---------- */
  let pdfReady = null;
  function loadPdfjs() {
    if (pdfReady) return pdfReady;
    pdfReady = new Promise((res, rej) => {
      if (window.pdfjsLib) return res(window.pdfjsLib);
      const s = document.createElement("script");
      s.src = "/vendor/pdf.min.js";
      s.onload = () => { const lib = window.pdfjsLib; if (!lib) return rej(new Error("PDF reader didn’t start")); lib.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.js"; res(lib); };
      s.onerror = () => rej(new Error("PDF reader couldn’t load"));
      document.head.appendChild(s);
    });
    pdfReady.catch(() => { pdfReady = null; });
    return pdfReady;
  }
  async function readPdf(buf) {
    const lib = await loadPdfjs();
    const doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, useSystemFonts: false }).promise;
    const pages = [];
    const max = Math.min(doc.numPages, 40);
    for (let i = 1; i <= max; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      let s = "", lastY = null;
      for (const it of tc.items) {
        if (!("str" in it)) continue;
        const y = it.transform ? Math.round(it.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) s += "\n";
        else if (s && !/\s$/.test(s) && it.str && !/^\s/.test(it.str)) s += " ";
        s += it.str;
        if (it.hasEOL) s += "\n";
        lastY = y;
      }
      pages.push({ n: i, text: clean(s) });
    }
    try { doc.destroy(); } catch (e) {}
    return pages;
  }

  async function extract(file) {
    const name = String(file.name || "").toLowerCase();
    let pages;
    if (/\.(txt|md)$/.test(name)) {
      const t = clean(await file.text());
      const parts = t.split(/\n\s*(?:---+|\f)\s*\n/);
      pages = (parts.length > 1 ? parts : t.split(/\n{2,}/).reduce((acc, para, i) => { const k = Math.floor(i / 4); (acc[k] = acc[k] || []).push(para); return acc; }, []).map((x) => x.join("\n\n"))).map((x, i) => ({ n: i + 1, text: clean(x) }));
    } else {
      const buf = await file.arrayBuffer();
      if (/\.pptx$/.test(name)) pages = await readPptx(buf);
      else if (/\.docx$/.test(name)) pages = await readDocx(buf);
      else if (/\.pdf$/.test(name)) pages = await readPdf(buf);
      else throw new Error("unsupported file type");
    }
    pages = pages.map((p) => ({ n: p.n, text: clean(p.text) })).filter((p) => p.text);
    if (!pages.length) throw new Error(/\.pdf$/.test(name) ? "no text found, it may be scanned images" : "no text found");
    return { pages, words: pages.reduce((s, p) => s + p.text.split(/\s+/).length, 0) };
  }

  /* ---------- rules: text → form ---------- */
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const iso = (y, m, d) => (y && m && d && m <= 12 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : "");
  const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
  function findDates(t) {
    const out = [];
    let m;
    const r1 = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:[–\\-—]|to)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}\\.?,?\\s+(\\d{4})`, "gi");
    while ((m = r1.exec(t))) { const mo = MONTHS[m[3].slice(0, 3).toLowerCase()]; out.push({ at: m.index, from: iso(m[4], mo, +m[1]), to: iso(m[4], mo, +m[2]) }); }
    const r2 = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}\\.?,?\\s+(\\d{4})`, "gi");
    while ((m = r2.exec(t))) { const mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; out.push({ at: m.index, from: iso(m[3], mo, +m[1]) }); }
    const r3 = new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*[–\\-—]\\s*(\\d{1,2}))?,?\\s+(\\d{4})`, "gi");
    while ((m = r3.exec(t))) { const mo = MONTHS[m[1].slice(0, 3).toLowerCase()]; out.push({ at: m.index, from: iso(m[4], mo, +m[2]), to: m[3] ? iso(m[4], mo, +m[3]) : "" }); }
    const r4 = /\b(20\d{2})-(\d{2})-(\d{2})\b/g;
    while ((m = r4.exec(t))) out.push({ at: m.index, from: iso(m[1], +m[2], +m[3]) });
    const r5 = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/g;
    while ((m = r5.exec(t))) out.push({ at: m.index, from: iso(m[3], +m[2], +m[1]) });
    return out.filter((d) => d.from).sort((a, b) => a.at - b.at || (b.to ? 1 : 0) - (a.to ? 1 : 0));
  }
  const TYPE_KW = [
    ["Conference", /\b(conference|summit|forum|congress)\b/i], ["Workshop", /\b(workshops?|bootcamp|hackathon|camp|training)\b/i],
    ["Festival", /\b(festival|fest|carnival|fair)\b/i], ["Concert", /\b(concert|gig|live music|music night)\b/i],
    ["Exhibition", /\b(exhibition|expo|showcase|gallery)\b/i], ["Sports event", /\b(marathon|run|tournament|league|race|match|sports?)\b/i],
    ["Youth programme", /\b(youth (programme|program|exchange|voyage)|exchange programme|delegates)\b/i], ["University event", /\b(universit\w+|campus|faculty|students? club)\b/i],
    ["Community event", /\b(community|charity|volunteer|ngo)\b/i],
  ];
  /* benefit ids → words a deck uses for them */
  const BEN_KW = {
    backdrop: /\b(backdrop|stage banner|step[- ]and[- ]repeat)\b/i, xstand: /\b(x-?stands?|roll-?ups?|standees?|banners?)\b/i, ticket: /\btickets?\b.*\blogo|\blogo\b.*\btickets?\b/i,
    certificate: /\bcertificates?\b/i, merch: /\b(t-?shirts?|merch\w*|tote bags?|lanyards?)\b/i, booklet: /\b(booklet|programme book|program book|profile book|brochure)\b/i,
    slide: /\b(master slide|slide deck|on[- ]screen slides?|presentation slides?)\b/i, email: /\b(e-?mail|newsletter)\b/i, website: /\bwebsite\b/i,
    recap: /\b(recap|after-?movie|photo report)\b/i, feedback: /\bfeedback form\b/i, videoend: /\b(end of (the|our) (intro |event )?video|video credits)\b/i,
    announce: /\b(announcement|announce|social media post|facebook post|instagram post)\b/i, thanks: /\b(thank-?you post|appreciation post|thanks post)\b/i,
    dedicated: /\bdedicated (sponsor )?post\b/i, crosspost: /\bcross-?post\w*\b/i, booth: /\bbooths?\b/i, display: /\bproduct display\b/i,
    leaflets: /\b(leaflets?|flyers?)\b/i, giftpack: /\b(gift (pack|bag)|goodie bag|swag bag)\b/i, pickup: /\b(pick-?up|drop-?off) (zone|point|area)\b/i,
    led: /\bled (screen|wall)\b/i, vip: /\bvip (seats?|tickets?|passes?)\b/i, tour: /\bdelegation tour\b/i, speak: /\b(speaking slot|keynote|speech slot|talk slot)\b/i,
    speech: /\bthank-?you speech\b/i, panel: /\bpanel(ist)?\b/i, ceremony: /\b(certificate of appreciation|appreciation ceremony|on stage recognition)\b/i,
    prize: /\b(present(s|ing)? (a |the )?prizes?|prize giving)\b/i, promovideo: /\b(sponsor video|promo(tional)? video|tvc)\b/i, feature: /\bfeatured in (the|our) (event )?video\b/i,
  };
  const QTY = (line, re) => { const m = line.match(new RegExp(`(\\d{1,3})\\s*(?:x\\s*)?(?:${re.source.replace(/^\\b\(|\)\\b$/g, "")})`, "i")); return m ? Math.min(99, +m[1]) : 1; };

  function builtinMap(pages, L) {
    const all = pages.map((p) => p.text).join("\n\n");
    const lines = pages.flatMap((p) => p.text.split("\n").map((t) => ({ t: t.trim(), n: p.n }))).filter((x) => x.t);
    const fill = {}, at = {};
    const pageOf = (re) => { const x = lines.find((l) => re.test(l.t)); return x ? x.n : 1; };

    /* name: the first short line that isn't a label */
    const nameLine = lines.find((l) => l.t.length >= 4 && l.t.length <= 80 && !/^(sponsorship|partnership)?\s*(proposal|deck|presentation|confidential|page \d+)$/i.test(l.t) && /[a-z]/i.test(l.t) && !/^(www\.|https?:)/i.test(l.t));
    if (nameLine) { fill.name = nameLine.t.replace(/\s*[–\-—|:]\s*(sponsorship|partnership)?\s*proposal.*$/i, "").replace(/\s+(sponsorship|partnership) proposal$/i, "").trim(); at.name = nameLine.n; }

    const ds = findDates(all);
    if (ds.length) { fill.dateFrom = ds[0].from; fill.dateTo = ds[0].to || ds[0].from; at.dateFrom = pageOf(/\d{4}/); }

    const vm = all.match(/\b(?:venue|location|where|place)\s*[:\-–]\s*([^\n]{3,80})/i) || all.match(/(?:·|\d{4}\s+[-–—|])\s*([A-Z][\w' ]+(?:,\s*(?:Phnom Penh|Siem Reap|Battambang|Kampot|Sihanoukville|Cambodia))+)/) || all.match(/\bat (?:the )?([A-Z][\w'&]+(?: [A-Z][\w'&]+){0,5},? (?:Phnom Penh|Siem Reap|Battambang|Kampot|Sihanoukville))/) || all.match(/\b(Koh Pich|Diamond Island|Olympic Stadium|Chaktomuk Hall|Sokha [\w ]+Hotel|[\w ]+ Hall,? Phnom Penh)/);
    if (vm) { fill.venue = vm[1].replace(/[.;]+$/, "").trim(); at.venue = pageOf(new RegExp(vm[1].slice(0, 12).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))); }

    const GW = "(?:guests|participants|attendees|delegates|students|people|visitors|audience members|runners|youths?)";
    let best = 0, bestN = 1;
    for (const l of lines) {
      const re = new RegExp(`(\\d[\\d,]{1,6})\\s*\\+?\\s*(?:\\w+\\s){0,2}${GW}\\b`, "gi");
      let m;
      while ((m = re.exec(l.t))) { const v = num(m[1]); if (v >= 10 && v <= 200000 && !/last (year|time|edition)|in 20\d\d|came|attended|joined/i.test(l.t.slice(Math.max(0, m.index - 30), m.index + m[0].length + 25)) && v > best) { best = v; bestN = l.n; } }
    }
    if (best) { fill.guests = best; at.guests = bestN; }
    const ly = all.match(/(\d[\d,]{1,6})\s*(?:\w+\s){0,2}(?:came|attended|joined|participated)\b[^.\n]{0,20}(?:last|in 20\d\d|previous)/i) || all.match(/last (?:year|time|edition)[^\d\n]{0,40}(\d[\d,]{1,6})/i);
    if (ly) fill.lastYear = num(ly[1]);

    for (const [t, re] of TYPE_KW) if (re.test((fill.name || "") + " " + all.slice(0, 1500))) { fill.type = t; at.type = 1; break; }
    const aud = /universit|students?\b/i.test(all) ? "Students" : /tourists?|visitors from abroad/i.test(all) ? "Tourists" : /famil(y|ies)|kids|children/i.test(all) ? "Families" : /professionals|founders|entrepreneurs|startups?/i.test(all) ? "Young professionals" : "";
    if (aud) { fill.audience = aud; at.audience = pageOf(/student|tourist|famil|professional|founder/i); }
    const age = all.match(/\b(?:aged?|ages)\s*(\d{2})\s*[–\-—to]+\s*(\d{2})\b/i);
    if (age) { const a = +age[1]; fill.age = a < 18 ? "Under 18" : a < 25 ? "18–24" : a < 35 ? "25–34" : a < 45 ? "35–44" : "45+"; }
    else if (fill.audience === "Students") fill.age = "18–24";

    /* description: the longest prose lines near the front */
    const prose = lines.filter((l) => l.n <= 4 && (l.n > 1 || pages.length < 3) && !findDates(l.t).length && l.t.length > 40 && /[a-z]{3,}.*[.!]?/.test(l.t) && !/\$\s?\d/.test(l.t)).sort((a, b) => a.n - b.n);
    if (prose.length) { fill.description = prose.slice(0, 3).map((x) => x.t.replace(/([^.!?])$/, "$1.")).join(" ").slice(0, 700); at.description = prose[0].n; }
    else {
      const bullets = lines.filter((l) => l.n >= 2 && l.n <= 3 && l.t.length > 12).slice(0, 4).map((x) => x.t.replace(/^[•\-–*]\s*/, "").replace(/([^.!?])$/, "$1."));
      if (bullets.length) { fill.description = bullets.join(" "); at.description = 2; }
    }

    /* benefits */
    const benefits = {};
    let benPage = 0;
    for (const l of lines) for (const [id, re] of Object.entries(BEN_KW)) if (!benefits[id] && re.test(l.t) && EF.benefit(id, L)) { benefits[id] = EF.benefit(id, L).qty ? QTY(l.t, re) : 1; benPage = benPage || l.n; }
    if (Object.keys(benefits).length) { fill.benefits = benefits; at.benefits = benPage; }

    /* the ask */
    const a = EF.emptyAsk();
    const askLines = lines.filter((l) => /\b(ask|request|seek|looking for|need|support from|sponsor(ship)? (of|amount)|we propose|contribution)\b/i.test(l.t));
    const cashLine = askLines.find((l) => /\$\s?\d|\d[\d,]*\s?(usd|dollars)/i.test(l.t)) || lines.find((l) => /\bsponsor\w*\b/i.test(l.t) && /\$\s?\d/.test(l.t));
    if (cashLine) { const m = cashLine.t.match(/\$\s?([\d,]{2,})|([\d,]{3,})\s?(?:usd|dollars)/i); const v = num(m[1] || m[2]); if (v >= 50 && v <= 500000) { Object.assign(a.cash, { on: true, amount: v, note: (cashLine.t.match(/\bfor ([^.;\n]{4,60})/i) || [])[1] || "" }); at.ask = cashLine.n; } }
    /* promo codes: only for products this sponsor lists; matched by name, else its first product when the deck asks for codes */
    const prods = EF.productsOf(L);
    let svcs = prods.filter((p) => new RegExp(`\\b${String(p).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*")}\\b`, "i").test(all));
    const wantsCodes = /\b(promo|codes?|vouchers?|discount)\b/i.test(all);
    if (!svcs.length && wantsCodes && prods.length) svcs = prods.slice(0, 1);
    if (svcs.length && L.asks.promo.on && (wantsCodes || /\brides? for\b/i.test(all))) {
      Object.assign(a.promo, { on: true, services: svcs });
      const pct = all.match(/(\d{1,2})\s?%\s*(?:off|discount)/i); if (pct) a.promo.pct = +pct[1];
      const cap = all.match(/cap(?:ped)?\s*(?:at|of)?\s*([\d,]{3,})\s*(?:khr|riel)/i) || all.match(/([\d,]{3,})\s*(?:khr|riel)\s*(?:cap|max)/i); if (cap) a.promo.cap = num(cap[1]);
      const codes = all.match(/([\d,]{2,})\s*(?:promo\s*)?(?:codes|vouchers)/i); if (codes) a.promo.codes = num(codes[1]);
      if (a.promo.cap || a.promo.codes || a.promo.pct) a.promo.perUser = 1;
      at.ask = at.ask || pageOf(/promo|code|voucher|ride|food/i);
    }
    const item = String(L.asks.subs.label || "").trim();
    const subs = item ? all.match(new RegExp(`(\\d{1,3})\\s*(?:x\\s*)?${item.split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i")) || all.match(/(\d{1,3})\s*(?:prizes?|subscriptions|vouchers?|gift cards?)\b/i) : null;
    if (subs) Object.assign(a.subs, { on: true, count: +subs[1], purpose: /prize|winner/i.test(all) ? "Prizes for the winners" : "" });
    if (a.cash.on || a.promo.on || a.subs.on) fill.ask = a;

    /* tiers: "Gold $2,500" lines */
    const tiers = [];
    const TN = /\b(title|presenting|platinum|diamond|gold|silver|bronze|regular|main|official|supporting|community|associate|partner)\b[^$\n]{0,20}\$\s?([\d,]{3,})/i;
    for (const l of lines) { const m = l.t.match(TN); if (m && !tiers.some((t) => t.name.toLowerCase() === m[1].toLowerCase())) tiers.push({ name: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), cash: num(m[2]), n: l.n }); }
    if (tiers.length >= 2) {
      tiers.sort((x, y) => y.cash - x.cash);
      const askCash = a.cash.on ? num(a.cash.amount) : 0;
      const named = tiers.find((t) => new RegExp(`\\b${t.name}\\b`, "i").test(askLines.map((x) => x.t).join(" ")));
      const main = tiers.find((t) => t.cash === askCash) || named || tiers[Math.floor(tiers.length / 2)];
      if (!a.cash.on) { Object.assign(a.cash, { on: true, amount: main.cash }); fill.ask = a; }
      fill.tiers = tiers.map((t) => {
        const id = t.name.toLowerCase().replace(/\W+/g, "");
        if (t === main) return { id, name: t.name };
        const ta = EF.emptyAsk(); Object.assign(ta.cash, { on: true, amount: t.cash });
        return { id, name: t.name, ask: ta, benefits: {} };
      });
      fill.tierFor = main.name.toLowerCase().replace(/\W+/g, "");
      at.tiers = tiers[0].n;
    }

    /* extras: lines on the benefits page that none of the known benefits matched */
    const extras = benPage ? lines.filter((l) => l.n === benPage && l.t.length > 14 && !Object.values(BEN_KW).some((re) => re.test(l.t)) && /\b(logo|brand\w*|feature\w*|mention\w*|post\w*|banner|seats?|video|recogni\w+|report|coverage|interview|copies|placement|exposure|visibility)\b/i.test(l.t) && !/^(what|benefits|sponsor|partner|our)\b.{0,30}$/i.test(l.t)).slice(0, 2).map((l) => ({ text: l.t.replace(/^[•\-–*]\s*/, ""), page: l.n })) : [];
    return { fill, pages: at, extras };
  }

  /* slides for the in-app viewer: page title + up to 6 lines */
  function slidesOf(pages) {
    return pages.slice(0, 24).map((p, i) => {
      const ls = p.text.split("\n").map((x) => x.replace(/^[•\-–*▪●]\s*/, "").trim()).filter(Boolean);
      const t = (ls[0] || `Page ${p.n}`).slice(0, 80);
      const body = ls.slice(1).map((x) => (x.length > 110 ? x.slice(0, 108) + "…" : x)).slice(0, 6);
      return i === 0 ? { cover: true, t, l: body.slice(0, 3) } : { t, l: body.length ? body : [] };
    });
  }

  function sane(fill, L) { // keep only values the form can hold
    const out = {};
    const s = (v, n = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);
    if (s(fill.name, 100)) out.name = s(fill.name, 100);
    if (EF.typesOf(L).includes(fill.type)) out.type = fill.type;
    if (/^\d{4}-\d{2}-\d{2}$/.test(fill.dateFrom || "")) { out.dateFrom = fill.dateFrom; out.dateTo = /^\d{4}-\d{2}-\d{2}$/.test(fill.dateTo || "") && fill.dateTo >= fill.dateFrom ? fill.dateTo : fill.dateFrom; }
    if (s(fill.venue, 120)) out.venue = s(fill.venue, 120);
    if (s(fill.description, 900)) out.description = s(fill.description, 900);
    if (num(fill.guests) > 0) out.guests = Math.round(num(fill.guests));
    if (num(fill.lastYear) > 0) out.lastYear = Math.round(num(fill.lastYear));
    if (EF.AUDIENCES.includes(fill.audience)) out.audience = fill.audience;
    if (EF.AGES.includes(fill.age)) out.age = fill.age;
    if (fill.benefits && typeof fill.benefits === "object") {
      const b = {};
      for (const [id, q] of Object.entries(fill.benefits)) if (EF.benefit(id, L)) b[id] = Math.max(1, Math.min(99, Math.round(num(q)) || 1));
      if (Object.keys(b).length) out.benefits = b;
    }
    if (fill.ask && typeof fill.ask === "object") {
      const a = EF.emptyAsk(), f = fill.ask;
      if (f.promo && f.promo.on) { const sv = (Array.isArray(f.promo.services) ? f.promo.services : []).filter((x) => EF.productsOf(L).includes(x)); if (sv.length || EF.productsOf(L).length) Object.assign(a.promo, { on: true, services: sv.length ? sv : EF.productsOf(L).slice(0, 1), pct: num(f.promo.pct) || "", cap: num(f.promo.cap) || "", codes: num(f.promo.codes) || "", perUser: num(f.promo.perUser) || "" }); }
      if (f.subs && f.subs.on) Object.assign(a.subs, { on: true, count: num(f.subs.count) || "", purpose: s(f.subs.purpose, 80) || "" });
      if (f.cash && f.cash.on && num(f.cash.amount) > 0) Object.assign(a.cash, { on: true, amount: num(f.cash.amount), purpose: ["csr", "brand"].includes(f.cash.purpose) ? f.cash.purpose : "csr", note: s(f.cash.note, 80) || "" });
      if (a.promo.on || a.subs.on || a.cash.on) out.ask = a;
    }
    if (Array.isArray(fill.tiers) && fill.tiers.length >= 2 && fill.tierFor) {
      const ids = new Set();
      const tiers = fill.tiers.filter((t) => t && s(t.name, 30)).slice(0, 6).map((t) => {
        let id = String(t.id || t.name).toLowerCase().replace(/\W+/g, "") || "t" + Math.random().toString(36).slice(2, 6);
        while (ids.has(id)) id += "x";
        ids.add(id);
        return { ...t, id, name: s(t.name, 30) };
      });
      const main = tiers.find((t) => t.id === String(fill.tierFor).toLowerCase().replace(/\W+/g, "")) || tiers.find((t) => t.name === fill.tierFor);
      if (main && tiers.length >= 2) {
        out.tierFor = main.id;
        out.tiers = tiers.map((t) => {
          if (t === main) return { id: t.id, name: t.name };
          const one = sane({ ask: t.ask || (num(t.cash) ? { cash: { on: true, amount: t.cash } } : null), benefits: t.benefits }, L);
          return { id: t.id, name: t.name, ask: one.ask || EF.emptyAsk(), benefits: one.benefits || {} };
        });
      }
    }
    return out;
  }

  async function toRequest(text, file, L, D) {
    const pages = text.pages;
    const rules = builtinMap(pages, L);
    let fill = sane(rules.fill, L), at = rules.pages, extras = rules.extras, flags = [], by = "builtin";
    const live = EF.live && EF.live.on() ? await EF.live.mapDeck(pages, L) : null;
    if (live && live.fill) {
      const lf = sane(live.fill, L);
      if (Object.keys(lf).length >= 3) {
        fill = { ...fill, ...lf };
        if (!lf.tiers && fill.tiers) { /* keep the rules' tiers only if the model agreed on the asked amount */ }
        at = { ...at, ...(live.pages || {}) };
        if (Array.isArray(live.extras)) extras = live.extras.filter((x) => x && x.text).slice(0, 4).map((x) => ({ text: String(x.text).slice(0, 160), page: num(x.page) || undefined }));
        if (Array.isArray(live.flags)) flags = live.flags.filter((x) => x && x.text).slice(0, 3).map((x) => ({ text: String(x.text).slice(0, 120), why: String(x.why || "").slice(0, 160), page: num(x.page) || undefined, crit: ["event", "audience", "ask", "benefits"].includes(x.crit) ? x.crit : "event" }));
        by = "live";
      }
    }
    for (const k of Object.keys(at)) if (!(k in fill)) delete at[k];
    return { fill, pages: at, slides: slidesOf(pages), extras, flags, by };
  }

  /* the AI summary the sponsor sees first when live AI isn't there: built from the rules */
  function builtinNote(r, L) {
    const e = EF.score.evaluate(r, L);
    const v = e.value || {};
    const ask = [];
    if (r.ask.cash.on && num(r.ask.cash.amount)) ask.push(`$${num(r.ask.cash.amount).toLocaleString()} cash`);
    if (r.ask.promo.on) ask.push(`${EF.svcLabel(r.ask.promo)} promo codes`);
    if (r.ask.subs.on) ask.push(`${num(r.ask.subs.count) || "some"} ${EF.itemLabel(r.ask)}`);
    const nb = Object.keys(r.benefits || {}).length;
    const high = Object.keys(r.benefits || {}).filter((id) => EF.wantOf(id, L) === "high").length;
    const days = e.daysAway;
    const mis = e.mission.hits && e.mission.hits.length ? `It matches your focus on ${EF.ai.join(e.mission.hits.map((h) => EF.ai.lc(h.label)))}.` : "It doesn’t clearly match your focus areas.";
    const issues = e.flags.filter((f) => f.kind === "dealbreaker").map((f) => f.title.toLowerCase());
    return `${r.org} asks for ${ask.length ? EF.ai.join(ask) : "support"}${v.total ? ` (about $${Math.round(v.total).toLocaleString()} in all)` : ""} for ${num(r.guests).toLocaleString() || "an unknown number of"} ${String(r.audience || "guests").toLowerCase()} at ${r.name || "their event"}${days != null ? `, ${days} days from now` : ""}. In return you get ${nb} benefit${nb === 1 ? "" : "s"}, ${high} of them ones you rate highly. ${mis}${issues.length ? ` Watch out: ${EF.ai.join(issues)}.` : ""}`;
  }

  EF.reader = { extract, toRequest, builtinNote, builtinMap, slidesOf, sane };
})();

/* js/pdf.js */
/* A tiny PDF writer: sample invoices, proposal slides and the agreement.
   Standard Helvetica fonts (nothing embedded), ASCII text only. Works offline.
   Every file it draws is marked as a SAMPLE. */
(function () {
  const W = 595, H = 842, M = 56; // A4 in points, page margin
  const GREEN = "0.094 0.478 0.314", DEEP = "0.059 0.239 0.180", INK = "0.086 0.247 0.188", MUTED = "0.306 0.420 0.376", RULE = "0.827 0.894 0.859";
  const WARN = "0.478 0.322 0", WARN_BG = "1 0.945 0.8";
  // Helvetica / Helvetica-Bold advance widths (1/1000 em) for ASCII 32–126, from the standard AFM metrics; used to right-align.
  const AFM = { F1: [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584],
    F2: [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584] };
  const width = (t, size, bold) => [...t].reduce((n, c) => n + (AFM[bold ? "F2" : "F1"][c.charCodeAt(0) - 32] || 556), 0) * size / 1000;
  const clean = (t) => String(t).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, "-").replace(/·/g, "-").replace(/…/g, "...").replace(/[^\x20-\x7E\n]/g, "");
  const esc = (t) => clean(t).replace(/[\\()]/g, (c) => "\\" + c);

  function page(PH = H) {
    const ops = [];
    const api = {
      text(x, y, t, { size = 10, bold = false, color = INK, align = "left" } = {}) {
        const s = clean(t).replace(/\n/g, " "), dx = align === "right" ? width(s, size, bold) : 0;
        ops.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${color} rg ${(x - dx).toFixed(2)} ${(PH - y).toFixed(2)} Td (${esc(s)}) Tj ET`);
        return api;
      },
      rule(x1, y, x2, color = RULE, w = 0.75) { ops.push(`${color} RG ${w} w ${x1} ${PH - y} m ${x2} ${PH - y} l S`); return api; },
      box(x, y, w, h, color) { ops.push(`${color} rg ${x} ${PH - y - h} ${w} ${h} re f`); return api; },
      /* wrapped paragraph; returns the y below it */
      para(x, y, t, maxW, { size = 10, bold = false, color = INK, lead = 1.45 } = {}) {
        const lines = wrap(t, size, bold, maxW);
        lines.forEach((l, i) => api.text(x, y + i * size * lead, l, { size, bold, color }));
        return y + lines.length * size * lead;
      },
      ops,
    };
    return api;
  }

  function wrap(t, size, bold, maxW) {
    const out = [];
    for (const para of clean(t).split("\n")) {
      let line = "";
      for (const w of para.split(/\s+/)) {
        const tryL = line ? line + " " + w : w;
        if (width(tryL, size, bold) > maxW && line) { out.push(line); line = w; } else line = tryL;
      }
      out.push(line);
    }
    return out;
  }

  /* streams: one content stream per page. Objects: 1 catalog, 2 pages, 3 F1, 4 F2, 5 info, then page + contents pairs. */
  function build(streams, pw = W, ph = H, title = "RokSponsor sample invoice") {
    if (!Array.isArray(streams)) streams = [streams];
    const kids = streams.map((_, i) => `${6 + i * 2} 0 R`).join(" ");
    const objs = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      `<< /Type /Pages /Kids [${kids}] /Count ${streams.length} >>`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
      `<< /Title (${esc(title)}) /Producer (RokSponsor) >>`,
    ];
    streams.forEach((st, i) => {
      objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + i * 2} 0 R >>`);
      objs.push(`<< /Length ${st.length} >>\nstream\n${st}\nendstream`);
    });
    let out = "%PDF-1.4\n";
    const offsets = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("");
    out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return out; // ASCII only, so string length = byte length
  }

  /* inv: { number, issued, period, plan, amount, paidOn, billedTo: [lines] } — all display strings */
  function invoice(inv) {
    const p = page(), R = W - M;
    p.text(M, 72, "RokSponsor", { size: 22, bold: true, color: GREEN })
      .text(M, 90, "Sponsorship screening for event partnerships", { size: 9, color: MUTED })
      .text(R, 72, "Invoice", { size: 22, bold: true, color: DEEP, align: "right" })
      .text(R, 90, inv.number, { size: 10, color: MUTED, align: "right" });
    p.box(M, 112, R - M, 30, WARN_BG)
      .text(M + 12, 131, "SAMPLE - generated by the RokSponsor student project. Not a real invoice; no payment was taken.", { size: 9, bold: true, color: WARN });

    let y = 180;
    p.text(M, y, "Billed to", { size: 9, color: MUTED }).text(330, y, "Invoice date", { size: 9, color: MUTED }).text(R, y, inv.issued, { size: 10, align: "right" });
    inv.billedTo.forEach((l, i) => p.text(M, y + 18 + i * 15, l, { size: 11, bold: i === 0 }));
    p.text(330, y + 18, "Billing period", { size: 9, color: MUTED }).text(R, y + 18, inv.period, { size: 10, align: "right" })
      .text(330, y + 36, "Status", { size: 9, color: MUTED }).text(R, y + 36, `Paid ${inv.paidOn}`, { size: 10, bold: true, color: GREEN, align: "right" });

    y = 280;
    p.rule(M, y, R, INK, 1).text(M, y + 18, "Description", { size: 9, bold: true, color: MUTED })
      .text(420, y + 18, "Qty", { size: 9, bold: true, color: MUTED, align: "right" }).text(R, y + 18, "Amount", { size: 9, bold: true, color: MUTED, align: "right" })
      .rule(M, y + 28, R)
      .text(M, y + 50, `${inv.plan} plan - monthly subscription`, { size: 11 })
      .text(M, y + 66, inv.period, { size: 9, color: MUTED })
      .text(420, y + 50, "1", { size: 11, align: "right" }).text(R, y + 50, inv.amount, { size: 11, align: "right" })
      .rule(M, y + 82, R);
    y += 108;
    p.text(380, y, "Subtotal", { size: 10, color: MUTED }).text(R, y, inv.amount, { size: 10, align: "right" })
      .text(380, y + 18, "Tax", { size: 10, color: MUTED }).text(R, y + 18, "$0.00", { size: 10, align: "right" })
      .rule(380, y + 30, R, INK, 1)
      .text(380, y + 50, "Total paid", { size: 12, bold: true }).text(R, y + 50, inv.amount, { size: 12, bold: true, align: "right" });

    p.rule(M, 760, R)
      .text(M, 778, "Generated by RokSponsor.", { size: 8, color: MUTED })
      .text(M, 791, "Plan prices are proposed in the team's business model and have not been tested with customers.", { size: 8, color: MUTED });
    return build(p.ops.join("\n"));
  }

  /* proposal slides, 16:9. deck: { title, org, slides: [{ cover?, t, l: [] }] } */
  function slides(deck) {
    const SW = 842, SH = 474, SM = 56;
    const pages = deck.slides.map((sl, i) => {
      const p = page(SH);
      const lines = sl.l || [];
      if (sl.cover) {
        p.box(0, 0, SW, SH, DEEP);
        const y0 = p.para(SM, 190, sl.t, SW - SM * 2, { size: 34, bold: true, color: "1 1 1", lead: 1.15 });
        lines.forEach((l, j) => p.text(SM, y0 + 12 + j * 22, l, { size: 14, color: "0.867 0.949 0.898" }));
        p.text(SM, SH - 40, `${deck.org || ""}`, { size: 10, color: "0.867 0.949 0.898" });
      } else {
        p.box(0, 0, 8, SH, GREEN).text(SM, 80, sl.t, { size: 24, bold: true, color: DEEP });
        let y = 130;
        lines.slice(0, 9).forEach((l) => { if (y > SH - 60) return; p.box(SM, y - 8, 6, 6, GREEN); y = p.para(SM + 18, y, l, SW - SM * 2 - 18, { size: 15, color: INK, lead: 1.35 }) + 12; });
        p.text(SM, SH - 30, deck.title || "", { size: 9, color: MUTED }).text(SW - SM, SH - 30, `${i + 1} / ${deck.slides.length}`, { size: 9, color: MUTED, align: "right" });
      }
      p.text(SW - SM, 24, deck.sample || "Made with RokSponsor", { size: 8, color: sl.cover ? "0.867 0.949 0.898" : MUTED, align: "right" });
      return p.ops.join("\n");
    });
    return build(pages, SW, SH, deck.title || "Proposal");
  }

  /* a flowing A4 document: { title, sub, banner, blocks: [{ h } | { p } | { li: [] } | { kv: [[k, v]] } | { sign: [[who, name, date]] }] } */
  function doc(d) {
    const pages = [];
    let p, y;
    const R = W - M, maxW = R - M;
    const fresh = () => { if (p) pages.push(p); p = page(); y = 64; p.text(R, 40, "RokSponsor - SAMPLE", { size: 8, color: MUTED, align: "right" }); };
    const need = (h) => { if (y + h > H - 70) fresh(); };
    fresh();
    p.text(M, y + 10, d.title, { size: 22, bold: true, color: DEEP }); y += 30;
    if (d.sub) { y = p.para(M, y + 4, d.sub, maxW, { size: 10, color: MUTED }) + 6; }
    if (d.banner) { p.box(M, y, maxW, 26, WARN_BG).text(M + 10, y + 17, d.banner, { size: 8.5, bold: true, color: WARN }); y += 40; }
    for (const b of d.blocks) {
      if (b.h) { need(40); y += 10; p.text(M, y + 10, b.h, { size: 12.5, bold: true, color: GREEN }); y += 22; }
      if (b.p) { need(30); y = p.para(M, y + 4, b.p, maxW, { size: 10 }) + 6; }
      if (b.li) for (const t of b.li) { need(20); p.text(M + 4, y + 4, "-", { size: 10, color: MUTED }); y = p.para(M + 16, y + 4, t, maxW - 16, { size: 10 }) + 3; }
      if (b.kv) for (const [k, v] of b.kv) { need(18); p.text(M, y + 4, k, { size: 9.5, color: MUTED }); y = Math.max(y + 16, p.para(M + 140, y + 4, v, maxW - 140, { size: 10 }) + 2); }
      if (b.sign) { need(110); y += 14; const cw = maxW / b.sign.length; b.sign.forEach(([who, name, date], i) => { const x = M + i * cw; p.text(x, y + 8, who, { size: 9, color: MUTED }).text(x, y + 44, name || " ", { size: 13, bold: !!name, color: name ? DEEP : MUTED }).rule(x, y + 52, x + cw - 24, INK, 0.75).text(x, y + 68, date ? `Signed ${date}` : "Not signed yet", { size: 9, color: MUTED }); }); y += 90; }
    }
    pages.push(p);
    const total = pages.length;
    return build(pages.map((pg, i) => { pg.text(M, H - 40, d.foot || "Generated by RokSponsor.", { size: 8, color: MUTED }).text(R, H - 40, `Page ${i + 1} of ${total}`, { size: 8, color: MUTED, align: "right" }); return pg.ops.join("\n"); }), W, H, d.title);
  }

  async function save(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  }
  function download(name, pdf) { return save(name, new Blob([pdf], { type: "application/pdf" })); }
  /* a file the viewer attached this session (deck, chat file): saved back the same way */
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[data-file]");
    if (!a) return;
    const f = EF.blobs && EF.blobs.get(a.dataset.file);
    if (!f) return;
    e.preventDefault();
    save(f.name, f);
  });

  window.EF = window.EF || {};
  EF.pdf = { invoice, slides, doc, download, save };
})();

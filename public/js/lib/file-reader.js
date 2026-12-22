/* js/lib/file-reader.js: pulls the text out of a real file in the browser, page by page.
   PDF via the bundled pdf.js, PowerPoint and Word by unzipping their XML, text files as they are.
   Ported from public/js/reader.js (extraction only). Returns { pages: [{n, text}], words }. */

const num = (v) => Number(String(v == null ? "" : v).replace(/[,\s]/g, "")) || 0;
const clean = (t) => String(t || "").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === "undefined") throw new Error("this browser can’t unzip files");
  const out = new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")));
  return new Uint8Array(await out.arrayBuffer());
}
async function unzip(buf, want) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("not a valid Office file");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {}, dec = new TextDecoder();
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
function paras(xml, p, t) {
  const out = [];
  const reP = new RegExp(`<${p}[ >][\\s\\S]*?</${p}>`, "g"), reT = new RegExp(`<${t}(?: [^>]*)?>([\\s\\S]*?)</${t}>`, "g");
  for (const m of xml.match(reP) || []) {
    let s = "", x;
    while ((x = reT.exec(m))) s += xmlText(x[1]);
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

let pdfReady = null;
function loadPdfjs() {
  if (pdfReady) return pdfReady;
  pdfReady = new Promise((res, rej) => {
    if (window.pdfjsLib) return res(window.pdfjsLib);
    const s = document.createElement("script");
    s.src = new URL("../../vendor/pdf.min.js", import.meta.url).href;
    s.onload = () => { const lib = window.pdfjsLib; if (!lib) return rej(new Error("PDF reader didn’t start")); lib.GlobalWorkerOptions.workerSrc = new URL("../../vendor/pdf.worker.min.js", import.meta.url).href; res(lib); };
    s.onerror = () => rej(new Error("PDF reader couldn’t load"));
    document.head.appendChild(s);
  });
  pdfReady.catch(() => { pdfReady = null; });
  return pdfReady;
}
async function readPdf(buf, onPage) {
  const lib = await loadPdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, useSystemFonts: false }).promise;
  const pages = [], max = Math.min(doc.numPages, 40);
  for (let i = 1; i <= max; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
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
    if (onPage) onPage(i, max);
  }
  try { doc.destroy(); } catch (e) { /* ignore */ }
  return pages;
}

export function fileKind(name) {
  const n = String(name || "").toLowerCase();
  return /\.pdf$/.test(n) ? "PDF" : /\.pptx$/.test(n) ? "PPT" : /\.docx$/.test(n) ? "DOC" : /\.(txt|md)$/.test(n) ? "TXT" : "";
}

/* file: a File/Blob with a name. onPage(n, total) is called while PDFs are read. */
export async function extract(file, onPage) {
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
    else if (/\.pdf$/.test(name)) pages = await readPdf(buf, onPage);
    else throw new Error("unsupported file type");
  }
  pages = pages.map((p) => ({ n: p.n, text: clean(p.text) }));
  const withText = pages.filter((p) => p.text);
  if (!withText.length) throw new Error(/\.pdf$/.test(name) ? "no text found: it may be scanned images" : "no text found");
  return { pages, words: withText.reduce((s, p) => s + p.text.split(/\s+/).length, 0) };
}

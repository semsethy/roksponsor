// Local preview without the Vercel CLI: serves public/ and the api/ functions.
//   npm run dev   →  http://localhost:3000
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
try { process.loadEnvFile(path.join(root, ".env")); } catch { /* no .env: use the shell's variables */ }
const PORT = Number(process.env.PORT || 3000);
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".json": "application/json" };
const mods = {};

http.createServer(async (req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  if (p.startsWith("/api/")) {
    const name = p.slice(5).replace(/\/$/, "");
    if (!/^[a-z]+$/.test(name) || !fs.existsSync(path.join(root, "api", name + ".js"))) { res.writeHead(404); return res.end(); }
    mods[name] = mods[name] || (await import(path.join(root, "api", name + ".js"))).default;
    const chunks = []; for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString();
    try { req.body = raw ? JSON.parse(raw) : undefined; } catch { req.body = raw; }
    const shim = { code: 200, h: {}, setHeader(k, v) { this.h[k] = v; }, status(c) { this.code = c; return this; }, json(o) { res.writeHead(this.code, { ...this.h, "content-type": "application/json" }); res.end(JSON.stringify(o)); } };
    return mods[name](req, shim);
  }
  const pub = path.join(root, "public");
  let f = path.normalize(path.join(pub, p === "/" ? "index.html" : p));
  if (!f.startsWith(pub) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(pub, "index.html");
  res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
}).listen(PORT, () => console.log(`RokSponsor running at http://localhost:${PORT}`));

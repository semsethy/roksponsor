// dev.mjs: the web app locally, no dependencies, the way Vercel serves it.
//   node dev.mjs                              → http://localhost:5173
// Serves public/ and forwards /api/* to the FastAPI backend (BACKEND_URL, default http://localhost:8000), exactly like
// the rewrite in vercel.json. With no backend running, /api/config fails and the app runs in demo mode (data in the browser).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "public");
const PORT = Number(process.env.PORT || 5173);
const BACKEND = (process.env.BACKEND_URL || "http://localhost:8000").replace(/\/$/, "");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".md": "text/markdown; charset=utf-8" };

function proxy(req, res, p) {
  const target = new URL(BACKEND + p.replace(/^\/api/, "") + (new URL(req.url, "http://x").search || ""));
  const up = http.request(target, { method: req.method, headers: { ...req.headers, host: target.host } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on("error", () => { if (!res.headersSent) { res.writeHead(502, { "content-type": "application/json" }); res.end('{"error":"The backend isn\'t running."}'); } });
  req.pipe(up);
}

http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p === "/api" || p.startsWith("/api/")) return proxy(req, res, p);
  let f = path.normalize(path.join(root, p === "/" ? "index.html" : p));
  if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    if (path.extname(p)) { res.writeHead(404, { "content-type": "text/plain" }); return res.end("Not found"); }
    f = path.join(root, "index.html");
  }
  res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream", "cache-control": "no-store" });
  fs.createReadStream(f).pipe(res);
}).listen(PORT, () => console.log(`RokSponsor: http://localhost:${PORT}  (API → ${BACKEND})`));

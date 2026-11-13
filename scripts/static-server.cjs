// Webapp static server (SPA fallback) — cloudflared shu portga ulanadi.
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "webapp", "dist");
const PORT = Number(process.env.STATIC_PORT || 8011);
// DEF-018: eski MalakaPro jonli serveridagi PRIVAT ops dashboard (Claude usage) shu faylga qattiq yozilgan edi —
// ommaviy domenda ochilib qolmasin: endi FAQAT STATIC_USAGE_ROOT berilsagina yoqiladi (standart: O'CHIQ).
const USAGE_PREFIX = process.env.STATIC_USAGE_PREFIX || "/usage-f18f38e9f8";
const USAGE_ROOT = process.env.STATIC_USAGE_ROOT || "";
// Prefiks emas, KATALOG chegarasi bo'yicha tekshiruv (".../dist-secret" ".../dist" prefiksiga mos kelib qolardi).
function inside(root, target) {
  const rel = path.relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript", // pdf.js worker (module) — octet-stream bilan yuklanmaydi
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json",
};

// [Deploy] index.html hech qachon keshlanmaydi (har deploy darhol ko'rinadi);
// hashli /assets/* — abadiy kesh (fayl nomi build'da o'zgaradi).
function cacheHeader(p) {
  if (p === "/index.html" || p.endsWith(".html")) return "no-cache, must-revalidate";
  if (p.startsWith("/assets/")) return "public, max-age=31536000, immutable";
  return "public, max-age=3600";
}

function serveIndex(res) {
  fs.readFile(path.join(ROOT, "index.html"), (e, idx) => {
    if (e) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache, must-revalidate",
    });
    res.end(idx);
  });
}

http
  .createServer((req, res) => {
    let p;
    try {
      p = decodeURIComponent((req.url || "/").split("?")[0]);
    } catch {
      res.writeHead(400);
      res.end("bad request");
      return;
    }
    if (USAGE_ROOT && (p === USAGE_PREFIX || p.startsWith(USAGE_PREFIX + "/"))) {
      let up = p.slice(USAGE_PREFIX.length) || "/";
      if (up === "/") up = "/index.html";
      const ufp = path.join(USAGE_ROOT, up);
      if (!inside(USAGE_ROOT, ufp)) {
        res.writeHead(403);
        res.end();
        return;
      }
      fs.readFile(ufp, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end("not found");
          return;
        }
        res.writeHead(200, {
          "Content-Type": MIME[path.extname(ufp)] || "application/octet-stream",
          "Cache-Control": "no-cache, must-revalidate",
        });
        res.end(data);
      });
      return;
    }
    if (p === "/") p = "/index.html";
    const fp = path.join(ROOT, p);
    if (!inside(ROOT, fp)) {
      res.writeHead(403);
      res.end();
      return;
    }
    fs.readFile(fp, (err, data) => {
      if (err) {
        serveIndex(res); // SPA fallback
        return;
      }
      res.writeHead(200, {
        "Content-Type": MIME[path.extname(fp)] || "application/octet-stream",
        "Cache-Control": cacheHeader(p),
      });
      res.end(data);
    });
  })
  .listen(PORT, "127.0.0.1", () => {
    // eslint-disable-next-line no-console
    console.log(`[oliymat-static] webapp on 127.0.0.1:${PORT}`);
  });

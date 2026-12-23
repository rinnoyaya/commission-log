// 委託紀錄簿：離線快取。只快取 App 本身的檔案，你的紀錄不會經過這裡。
// 更新 App 時，把下面的版本號改掉（例如 v27），已安裝的人下次打開就會換成新版。
const VERSION = "v26";
const PREFIX = "commission-log-";       // 同一個 github.io 底下的小工具共用快取空間，用名字區分才不會互相刪掉
const CACHE = PREFIX + VERSION;
const CORE = ["./", "./index.html", "./manifest.webmanifest", "./icons/apple-touch-icon.png", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png"];
const HOME = new URL("./", self.location).pathname;

self.addEventListener("install", e => {
  // cache: "reload" → 安裝時一定從網路拿最新檔案，不用瀏覽器暫存的舊檔
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(CORE.map(u => new Request(u, {cache: "reload"}))))
    .then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  // 只刪除「自己的」舊版快取，不碰其他小工具的
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.map(async k => {
      if (k.startsWith(PREFIX)) return k !== CACHE && caches.delete(k);
      if (/^v\d+$/.test(k)){      // v25 以前的舊快取：只清掉屬於這個 App 的檔案
        const c = await caches.open(k);
        for (const r of await c.keys()) if (new URL(r.url).pathname.startsWith(HOME)) await c.delete(r);
      }
    })))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // 字型：先用快取，背景更新
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com"){
    e.respondWith(caches.open("fonts").then(async c => {
      const hit = await c.match(req);
      const net = fetch(req).then(r => { if (r.ok || r.type === "opaque") c.put(req, r.clone()); return r; });
      if (hit){ net.catch(() => {}); return hit; }
      return net;
    }));
    return;
  }
  if (url.origin !== location.origin || !url.pathname.startsWith(HOME)) return;
  // 頁面：有網路就拿最新版；離線、網站出錯，或網路太慢（超過 4 秒）就先用手機裡存好的版本
  if (req.mode === "navigate"){
    if (url.pathname !== HOME && url.pathname !== HOME + "index.html") return;
    e.respondWith((async () => {
      const cached = () => caches.open(CACHE).then(c => c.match("./index.html"));
      const net = fetch(HOME, {cache: "no-store"}).then(async r => {
        if (!r.ok) throw new Error("http " + r.status);
        const cp = r.clone(); (await caches.open(CACHE)).put("./index.html", cp); return r;
      });
      net.catch(() => {});
      try { return await Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error("slow")), 4000))]); }
      catch(_){ return (await cached()) || net; }
    })());
    return;
  }
  // 其他檔案（圖示等）：先用快取，沒有就上網拿並存起來
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req); if (hit) return hit;
    const r = await fetch(req); if (r.ok) c.put(req, r.clone()); return r;
  }));
});

/* Service Worker:ホーム画面に追加したアプリを、通信なしでも開けるようにする
 *  ・画面のファイル(SHELL)は、入れたときにまとめて保存。開くたびに保存したものをすぐ返し、裏で新しいものに入れ替える
 *  ・読み取りの部品(ocr/ 以下、Tesseract.js と学習データ 約13MB)は、初めて使ったとき、または
 *    「オフライン用に保存」を押したときに保存し、以後は保存したものを使う
 *  ・それ以外(tests/ など)は保存しない
 * 版を上げるときは VERSION を変える(古い保存は消える。読み取りの部品は OCR_VERSION を変えたときだけ消す) */
"use strict";
const VERSION = "pkopt-shell-2026-12-10t005";
const OCR_VERSION = "pkopt-ocr-2026-12-09a";
// vendor/yumekui/ は BOX の表示 v2 の部品(ポケスリUIカタログ v1 の写し。約220KB)。テストが JSON として読むので、配列の中にコメントを書かない
const SHELL = [
  "./", "index.html", "manifest.webmanifest", "css/style.css",
  "nito/nito-calc.js", "nito/LICENSE-pokesleep-tool.txt", "js/nito-db.js", "js/nito-prep.js", "js/nito-sim.js", "js/team-rule.js", "js/train-swap.js",
  "js/defs.js", "js/settings.js", "js/store.js", "js/candidates.js", "js/convert.js", "js/runner.js", "js/actual.js", "js/worker.js", "js/app.js",
  "js/ui/box.js", "js/ui/box-v2.js", "js/ui/menu.js", "js/ui/ocr.js", "js/ui/conditions.js", "js/ui/recipes.js", "js/ui/result.js", "js/ui/rebuild.js", "js/ui/scan.js",
  "engine/calc.js", "engine/optimizer-core.js", "engine/pokemon_data.json", "engine/energy_data.json",
  "icons/icon.svg", "icons/icon-32.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png", "icons/cc-pot.png", "icons/pot-fire.png",
  "vendor/yumekui/THIRD-PARTY-LICENSES.txt", "vendor/yumekui/v1/yumekui.js",
  "vendor/yumekui/v1/css/base.css", "vendor/yumekui/v1/css/buttons.css", "vendor/yumekui/v1/css/overlay.css", "vendor/yumekui/v1/css/tabs.css",
  "vendor/yumekui/v1/css/form.css", "vendor/yumekui/v1/css/pokemon.css", "vendor/yumekui/v1/css/box.css",
  "vendor/yumekui/v1/data/dict.js", "vendor/yumekui/v1/data/pokemon.js", "vendor/yumekui/v1/data/pokeicons.js", "vendor/yumekui/v1/data/icons.js", "vendor/yumekui/v1/data/skills.js",
  "vendor/yumekui/v1/js/pokemon-icon.js", "vendor/yumekui/v1/js/core.js", "vendor/yumekui/v1/js/icons.js", "vendor/yumekui/v1/js/overlay.js",
  "vendor/yumekui/v1/js/tabs.js", "vendor/yumekui/v1/js/form.js", "vendor/yumekui/v1/js/pokemon.js",
  "vendor/yumekui/v1/js/box/box-model.js", "vendor/yumekui/v1/js/box/box-item.js", "vendor/yumekui/v1/js/box/box-filter.js",
  "vendor/yumekui/v1/js/box/box-footer.js", "vendor/yumekui/v1/js/box/box-detail.js", "vendor/yumekui/v1/js/box/box-view.js"
];

self.addEventListener("install", ev => {
  ev.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", ev => {
  ev.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION && k !== OCR_VERSION && k.startsWith("pkopt-")) await caches.delete(k);
    await self.clients.claim();
  })());
});

const scopeUrl = new URL(self.registration.scope);
const rel = url => url.pathname.startsWith(scopeUrl.pathname) ? url.pathname.slice(scopeUrl.pathname.length) : null;

self.addEventListener("fetch", ev => {
  const req = ev.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== scopeUrl.origin) return;
  const path = rel(url);
  if (path === null) return;
  // 読み取りの部品:保存したものを優先
  if (path.startsWith("ocr/")) {
    ev.respondWith((async () => {
      const c = await caches.open(OCR_VERSION);
      const hit = await c.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    })());
    return;
  }
  const key = path === "" ? "./" : path;
  if (!SHELL.includes(key) && req.mode !== "navigate") return;
  // 画面のファイル:保存したものをすぐ返し、裏で更新する
  ev.respondWith((async () => {
    const c = await caches.open(VERSION);
    const cached = await c.match(req.mode === "navigate" ? "index.html" : req, { ignoreSearch: true });
    const update = fetch(req).then(res => { if (res.ok && SHELL.includes(key)) c.put(req, res.clone()); return res; }).catch(() => null);
    if (cached) { ev.waitUntil(update); return cached; }
    return (await update) || new Response("通信できず、保存したファイルもありません", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  })());
});

// 画面から:読み取りの部品をまとめて保存する
self.addEventListener("message", ev => {
  if (!ev.data || ev.data.type !== "cache-ocr") return;
  ev.waitUntil((async () => {
    const c = await caches.open(OCR_VERSION);
    let ok = 0, ng = 0;
    for (const u of ev.data.urls) {
      try { const res = await fetch(new URL(u, self.registration.scope), { cache: "no-cache" }); if (res.ok) { await c.put(new URL(u, self.registration.scope).href, res); ok++; } else ng++; }
      catch (e) { ng++; }
    }
    if (ev.source) ev.source.postMessage({ type: "cache-ocr-done", ok, ng });
  })());
});

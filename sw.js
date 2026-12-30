/* Service Worker:ホーム画面に追加したアプリを、通信なしでも・電波が弱くても開けるようにする
 *  ・画面のファイル(SHELL)は、入れたとき(install)に1つの版(VERSION)の保存先へまとめて保存する。開くときは、通信を待たず、その版の保存したものだけを返す(保存優先)。
 *    ファイルごとにネットと保存を選ぶと、電波が弱いとき一部だけ新しい js が混ざる(新旧が混ざると画面や計算が壊れうる)ので、1つの版の保存先だけを見る。Worker が読む js・json も同じ保存先から返る。
 *  ・新しい版は、sw.js が変わったとき(VERSION を上げたとき)に裏で全部入れ直し、そろってから入れ替わる(画面が「更新があります」を出し、読み直す)。
 *    画面のファイルを直したら、必ず VERSION を上げること(上げないと、保存したものがそのまま使われ続ける)
 *  ・読み取りの部品(ocr/ 以下、Tesseract.js と学習データ 約13MB)は、初めて使ったとき、または
 *    「オフライン用に保存」を押したときに保存し、以後は保存したものを使う
 *  ・それ以外(tests/ など)は保存しない
 * 版を上げるときは VERSION を変える(古い保存は消える。読み取りの部品は OCR_VERSION を変えたときだけ消す) */
"use strict";
const VERSION = "pkopt-shell-2026-12-30a";
const OCR_VERSION = "pkopt-ocr-2026-12-30a";
// テストが JSON として読むので、配列の中にコメントを書かない
const SHELL = [
  "./", "index.html", "manifest.webmanifest", "css/style.css",
  "nito/nito-calc.js", "nito/LICENSE-pokesleep-tool.txt", "js/nito-db.js", "js/nito-prep.js", "js/nito-sim.js", "js/team-rule.js", "js/train-swap.js", "js/cc-swap.js", "js/whistle.js", "js/otebu.js", "js/filler.js",
  "js/defs.js", "js/settings.js", "js/store.js", "js/candidates.js", "js/convert.js", "js/runner.js", "js/actual.js", "js/worker.js", "js/app.js",
  "js/ui/box.js", "js/ui/box-v2.js", "js/ui/menu.js", "js/ui/ocr.js", "js/ui/conditions.js", "js/ui/recipes.js", "js/ui/result.js", "js/ui/rebuild.js", "js/ui/scan.js", "js/ui/otebu.js", "js/ui/numpad.js",
  "engine/calc.js", "engine/optimizer-core.js", "engine/pokemon_data.json", "engine/energy_data.json",
  "icons/icon.svg", "icons/icon-32.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png", "icons/cc-pot.png", "icons/pot-fire.png"
];

self.addEventListener("install", ev => {
  // 入れるときは、ブラウザの一時保存(HTTPキャッシュ)の古い版を使わず、毎回サーバーから取る(1つでも失敗したら、この版は入れない=古い版のまま)
  ev.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(new URL(u, self.registration.scope).href, { cache: "reload" })))).then(() => self.skipWaiting()));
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
  const isNav = req.mode === "navigate";
  if (!SHELL.includes(key)) {
    // 画面のファイルでないもの(tests/ など):ふつうにネットへ。ページを開く操作だけは、つながらなければ保存した画面(index.html)を返す
    if (!isNav) return;
    ev.respondWith((async () => {
      try { return await fetch(req); }
      catch (e) { return (await (await caches.open(VERSION)).match("index.html", { ignoreSearch: true })) || new Response("通信できず、保存したファイルもありません", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }); }
    })());
    return;
  }
  // 画面のファイル:この版の保存先だけを見て、すぐ返す(通信は待たない)。保存先に無いとき(入れ替えの途中など)だけネットを見る
  ev.respondWith((async () => {
    const c = await caches.open(VERSION);
    const hit = await c.match(isNav && (key === "./" || key === "index.html") ? "index.html" : req, { ignoreSearch: true });
    if (hit) return hit;
    try { return await fetch(req); }
    catch (e) { return new Response("通信できず、保存したファイルもありません", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }); }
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

/* 画面全体:データの読み込み、状態、タブの切り替え */
(function () {
  "use strict";
  const PKO = window.PKO;
  const S = PKO.state = {
    box: [], cond: null, recipeLv: null, stock: {}, stockPresets: null, result: null,
    maskSpecies: false, db: [], ready: false
  };
  PKO.esc = PKS.esc;
  PKO.$ = id => document.getElementById(id);
  PKO.fmt = v => Math.round(v).toLocaleString("ja-JP");

  // 短い知らせ(BOXの表示の部品があればトースト、なければBOXのメッセージ欄)
  PKO.notify = function (msg) {
    if (window.YK && YK.Toast) YK.Toast.show(msg, { ms: 6000 });
    else { const el = PKO.$("boxV2Msg"); if (el) el.textContent = msg; }
  };
  PKO.saveBox = function () {
    // 新しく足した個体(まだ候補かどうか決めていない)は、候補が上限未満なら候補に入れ、上限なら入れない
    const f = PKO.fillNewCandidates(S.box, S.cond ? S.cond.candLimit : 200);
    if (f.left) PKO.notify(`候補が上限(${S.cond ? S.cond.candLimit : 200}匹)に達しているため、追加した${f.left}匹は候補に入れていません(BOXの「候補」で選べます)`);
    const ok = PKO.save("box", S.box);
    PKO.emit("box");
    return ok;
  };
  PKO.saveCond = function () {
    PKO.save("cond", S.cond);
    // 候補の上限を下げたら、超えた分(レベルの低い個体)を候補から外す
    if (S.box && PKO.fillNewCandidates(S.box, S.cond.candLimit).trimmed) { PKO.save("box", S.box); PKO.emit("box"); }
    PKO.emit("cond");
  };
  PKO.saveRecipeLv = function () { S.recipeLv.updatedAt = Date.now(); PKO.save("recipeLv", S.recipeLv); PKO.emit("recipeLv"); };
  PKO.saveStock = function () {
    if (S.stockPresets && Array.isArray(S.stockPresets.slots)) {
      const slot = S.stockPresets.slots[S.stockPresets.active];
      if (slot) slot.stock = Object.assign({}, S.stock);
      PKO.save("stockPresets", S.stockPresets);
    }
    PKO.save("stock", S.stock);
    PKO.emit("stock");
  };
  PKO.selectStockPreset = function (idx) {
    if (!S.stockPresets || !Array.isArray(S.stockPresets.slots)) return;
    const n = Math.floor(Number(idx));
    if (!Number.isFinite(n) || n < 0 || n >= S.stockPresets.slots.length) return;
    // 切り替え前に現在の手入力を現行スロットへ同期
    const prev = S.stockPresets.slots[S.stockPresets.active];
    if (prev) prev.stock = Object.assign({}, S.stock);
    S.stockPresets.active = n;
    S.stock = Object.assign({}, S.stockPresets.slots[n].stock);
    PKO.save("stockPresets", S.stockPresets);
    PKO.save("stock", S.stock);
    PKO.emit("stock");
  };
  PKO.renameStockPreset = function (idx, name) {
    if (!S.stockPresets || !Array.isArray(S.stockPresets.slots)) return "";
    const slot = S.stockPresets.slots[idx];
    if (!slot) return "";
    const trimmed = String(name ?? "").trim().slice(0, 20);
    slot.name = trimmed || PKO.defaultStockPresetName(idx);
    PKO.save("stockPresets", S.stockPresets);
    PKO.emit("stock");
    return slot.name;
  };
  PKO.copyStockPreset = function (fromIdx, toIdx) {
    if (!S.stockPresets || !Array.isArray(S.stockPresets.slots)) return false;
    const src = S.stockPresets.slots[fromIdx], dst = S.stockPresets.slots[toIdx];
    if (!src || !dst || fromIdx === toIdx) return false;
    if (fromIdx === S.stockPresets.active) src.stock = Object.assign({}, S.stock);
    dst.stock = Object.assign({}, src.stock);
    if (toIdx === S.stockPresets.active) S.stock = Object.assign({}, dst.stock);
    PKO.save("stockPresets", S.stockPresets);
    PKO.save("stock", S.stock);
    PKO.emit("stock");
    return true;
  };
  PKO.clearStockPreset = function (idx) {
    if (!S.stockPresets || !Array.isArray(S.stockPresets.slots)) return false;
    const slot = S.stockPresets.slots[idx];
    if (!slot) return false;
    slot.stock = {};
    if (idx === S.stockPresets.active) S.stock = {};
    PKO.save("stockPresets", S.stockPresets);
    PKO.save("stock", S.stock);
    PKO.emit("stock");
    return true;
  };

  // 簡単なイベント(ほかの画面へ変更を知らせる)
  const listeners = {};
  PKO.on = (name, fn) => { (listeners[name] = listeners[name] || []).push(fn); };
  PKO.emit = name => { for (const fn of listeners[name] || []) { try { fn(); } catch (e) { console.warn(e); } } };

  // タブ(recipes は条件タブのサブタブ、rebuild は今週タブに統合)
  PKO.showTab = function (name) {
    if (name === "recipes") {
      name = "cond";
      if (PKO.showCondSub) PKO.showCondSub("recipe");
    } else if (name === "rebuild") {
      name = "result";
      if (PKO.openRebuildDrawer) PKO.openRebuildDrawer(true);
    }
    if (!["box", "cond", "result", "actual"].includes(name)) name = "result";
    document.querySelectorAll("#tabs button, #mobTabs button").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
    document.querySelectorAll("section.tab").forEach(s => s.classList.toggle("hidden", s.id !== "tab_" + name));
    document.body.dataset.tab = name;
    const ui = PKO.load("ui", {}) || {};
    ui.tab = name; PKO.save("ui", ui);
  };

  function updateHeaderSummary() {
    const c = S.cond;
    const fEl = PKO.$("hdrField"), sEl = PKO.$("hdrSub");
    if (!c || !fEl || !sEl) return;
    const modeName = (PKO.MODES.find(m => m[0] === c.mode) || [, "ワカクサ本島"])[1];
    const genreName = c.genre || "全ジャンル";
    const candN = PKO.selectCandidates ? PKO.selectCandidates(S.box || [], c.candLimit).length : (S.box || []).length;
    fEl.textContent = modeName;
    sEl.textContent = `${genreName} · なべ${c.pot ?? 15}${c.camp ? " · キャンプ" : ""} · 候補${candN}匹`;
  }
  PKO.updateHeaderSummary = updateHeaderSummary;

  // ---- ホーム画面に追加・オフライン(Service Worker) ----
  // 開発中(localhost)は、古いファイルが返って紛らわしいので登録しない。試すときは localStorage に pkopt_sw_dev=1 を入れる
  const devHost = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  let swDev = false;
  try { swDev = localStorage.getItem("pkopt_sw_dev") === "1"; } catch (e) { /* 何もしない */ }
  PKO.swEnabled = "serviceWorker" in navigator && location.protocol !== "file:" && (!devHost || swDev);
  if (PKO.swEnabled) {
    // 新しい版に入れ替わったら読み直す。ただし、初めて開いたとき(前の版がない)は読み直さない。
    // 計算中・入力中・ダイアログが開いているときは読み直さず、「更新があります」を出して、押したら読み直す
    const hadController = !!navigator.serviceWorker.controller;
    let swReloaded = false;
    const swBusy = () => {
      if (PKO.optimizerBusy && PKO.optimizerBusy()) return true;
      if (document.querySelector("dialog[open]")) return true;
      const a = document.activeElement;
      return !!(a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)));
    };
    const swReload = () => { if (swReloaded) return; swReloaded = true; location.reload(); };
    const swNotice = () => {
      if (document.getElementById("swUpdate")) return;
      const bar = document.createElement("div");
      bar.id = "swUpdate"; bar.className = "sw-update"; bar.setAttribute("role", "status");
      bar.innerHTML = '<span>更新があります</span><button type="button" class="btn primary small">読み直す</button>';
      bar.querySelector("button").addEventListener("click", swReload);
      document.body.appendChild(bar);
    };
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || swReloaded) return;
      if (swBusy()) swNotice(); else swReload();
    });
    // 保存優先で開くので、新しい版は sw.js の更新確認で見つける。ホーム画面のアプリは開き直さず戻ってくることが多いので、画面に戻ったときも(5分以上あいたら)確かめる
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(reg => {
      let lastCheck = Date.now();
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "visible" || Date.now() - lastCheck < 5 * 60 * 1000) return;
        lastCheck = Date.now();
        reg.update().catch(() => { /* 通信できないときは何もしない */ });
      });
    }).catch(e => console.warn("Service Worker を登録できませんでした", e));
  }

  // 読み取りの部品を、通信なしでも使えるように保存する
  const OCR_CACHE = PKO.OCR_CACHE || "pkopt-ocr-2026-12-30a";   // defs.js・sw.js の OCR_VERSION と同じ名前
  PKO.ocrCacheStatus = async function () {
    if (!("caches" in window)) return "この端末では保存できません";
    try {
      const c = await caches.open(OCR_CACHE);
      const n = (await Promise.all(PKO.OCR_FILES.map(u => c.match(new URL(u, location.href).href, { ignoreSearch: true })))).filter(Boolean).length;
      return n === PKO.OCR_FILES.length ? "読み取りの部品は保存済みです(通信なしでも読み取れます)" : n ? `読み取りの部品は一部だけ保存されています(${n}/${PKO.OCR_FILES.length})` : "";
    } catch (e) { return ""; }
  };
  PKO.cacheOcrFiles = async function (el) {
    if (!PKO.swEnabled) { el.textContent = "ホーム画面のアプリとして開いたとき(または公開したページ)で使えます"; return; }
    el.textContent = "保存しています…(約13MB)";
    const reg = await navigator.serviceWorker.ready;
    const done = new Promise(ok => {
      const h = ev => { if (ev.data && ev.data.type === "cache-ocr-done") { navigator.serviceWorker.removeEventListener("message", h); ok(ev.data); } };
      navigator.serviceWorker.addEventListener("message", h);
    });
    reg.active.postMessage({ type: "cache-ocr", urls: PKO.OCR_FILES });
    const r = await done;
    el.textContent = r.ng ? `保存できなかったファイルがあります(${r.ng}件)。通信のよい場所でもう一度押してください` : await PKO.ocrCacheStatus();
  };

  function updateRunTopButton() {
    const btn = PKO.$("btnRunTop"), ico = PKO.$("btnRunTopIco"), lbl = PKO.$("btnRunTopLbl");
    if (!btn) return;
    const busy = PKO.optimizerBusy && PKO.optimizerBusy();
    btn.disabled = !!busy;
    const hasRes = !!(S.result && S.result.result);
    const stale = PKO.isResultStale ? PKO.isResultStale() : false;
    const mid = hasRes && !stale;
    btn.classList.toggle("is-rebuild", mid);
    if (ico) ico.textContent = busy ? "⏳" : (mid ? "🔄" : "▶");
    if (lbl) lbl.textContent = busy ? "計算中…" : "計算 ▾";
  }
  PKO.updateRunTopButton = updateRunTopButton;

  function openCalcSheet() {
    const dlg = PKO.$("calcSheetDlg"), body = PKO.$("calcSheetBody"), title = PKO.$("calcSheetTitle");
    if (!dlg || !body) return;
    const hasRes = !!(S.result && S.result.result);
    const stale = PKO.isResultStale ? PKO.isResultStale() : false;
    const mid = hasRes && !stale;
    const drawerOpen = PKO.isRebuildDrawerOpen ? PKO.isRebuildDrawerOpen() : false;
    const onRebuild = document.body.dataset.tab === "result" && drawerOpen;
    if (title) title.textContent = mid ? "今週の結果あり" : (stale ? "条件が変更されています" : "計算メニュー");
    const modelOf = id => (PKO.EFFORT_MODES || []).find(m => m.id === id) || (PKO.EFFORT_MODES || [])[1] || { id: "fast", name: "はやおきネイティオ", time: "" };
    const curEff = (PKO.effortModeOf && PKO.effortModeOf(S.cond && S.cond.effort)) ? S.cond.effort : "fast";
    let curM = modelOf(curEff);
    const rbItem = {
      key: "rb",
      primary: mid,
      ico: "🔄",
      titleOf: m => onRebuild ? `「${m.name}」で今の入力のまま立て直す` : `「${m.name}」で立て直す`,
      sub: onRebuild ? "現在の在庫・積み立てで日曜までを再計算" : (mid ? "実績の予定(週初)を残したまま今週の表を更新" : "途中から日曜までを再計算（立て直し入力を開く）"),
      run: () => {
        dlg.close();
        if (onRebuild) { const b = PKO.$("rbRun"); if (b && !b.disabled) b.click(); }
        else {
          PKO.showTab("result");
          if (PKO.openRebuildDrawer) PKO.openRebuildDrawer(true);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      }
    };
    const optItem = {
      key: "opt",
      primary: !mid,
      ico: "▶",
      titleOf: m => `「${m.name}」で週はじめから最適化`,
      sub: !mid ? (stale ? "条件・BOXの変更を反映して1週間を再計算" : "月曜〜日曜の1週間を最適化") : "⚠ 週はじめの予定を上書きします",
      run: () => {
        dlg.close();
        PKO.showTab("result");
        const r = PKO.$("btnRun");
        if (r && !r.disabled) r.click();
      }
    };
    const items = mid ? [rbItem, optItem] : [optItem, rbItem];
    body.innerHTML = "";
    // ① 計算モデル(4択)を選ぶ
    const effBox = document.createElement("div");
    effBox.className = "calc-effort-box";
    effBox.setAttribute("role", "radiogroup");
    effBox.setAttribute("aria-label", "計算モデルを選ぶ");
    effBox.innerHTML = `<div class="calc-effort-head"><span class="calc-effort-lbl">① 計算モデルを選ぶ</span><span class="calc-effort-hint" id="calcEffHint">${PKO.esc(curM.time || "")}</span></div>
      <div class="effort-grid">${(PKO.EFFORT_MODES || []).map(m => `<label class="effort-opt is-${PKO.esc(m.id)}${m.id === curEff ? " is-on" : ""}"><input type="radio" class="visually-hidden" name="calcEffort" value="${PKO.esc(m.id)}"${m.id === curEff ? " checked" : ""}><span class="effort-top"><span class="effort-name">${PKO.esc(m.name)}</span><span class="effort-check" aria-hidden="true"></span></span><span class="effort-meta">${m.rec ? '<span class="effort-badge">おすすめ</span>' : ""}<span class="effort-time">${PKO.esc(m.time)}</span></span></label>`).join("")}</div>`;
    body.appendChild(effBox);

    // ② 選んだモデルで実行
    const stepDiv = document.createElement("div");
    stepDiv.className = "calc-step-div";
    stepDiv.innerHTML = `<span>② 選んだモデルで実行</span>`;
    body.appendChild(stepDiv);

    const actBtns = [];
    items.forEach(it => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sheet-item" + (it.primary ? " is-calc-main" : "");
      btn.innerHTML = `<span class="sheet-ico${it.primary ? " is-calc-ico" : ""}">${it.ico}</span><span class="sheet-txt"><b class="calc-act-title">${PKO.esc(it.titleOf(curM))}</b><small>${PKO.esc(it.sub)}</small></span>`;
      btn.addEventListener("click", it.run);
      body.appendChild(btn);
      actBtns.push({ it, titleEl: btn.querySelector(".calc-act-title") });
    });

    effBox.addEventListener("change", ev => {
      const t = ev.target;
      if (!t || t.name !== "calcEffort") return;
      S.cond.effort = t.value;
      S.cond.scope = "both";
      PKO.saveCond();
      curM = modelOf(S.cond.effort);
      const hint = effBox.querySelector("#calcEffHint");
      if (hint) hint.textContent = curM.time || "";
      effBox.querySelectorAll(".effort-opt").forEach(el => {
        const inp = el.querySelector('input[name="calcEffort"]');
        el.classList.toggle("is-on", !!inp && inp.value === S.cond.effort);
      });
      actBtns.forEach(({ it, titleEl }) => { if (titleEl) titleEl.textContent = it.titleOf(curM); });
    });
    if (dlg.showModal) dlg.showModal();
  }

  async function init() {
    document.querySelectorAll("#tabs button, #mobTabs button").forEach(b => b.addEventListener("click", () => PKO.showTab(b.dataset.tab)));
    const qBtn = PKO.$("btnQuickCond");
    if (qBtn) qBtn.addEventListener("click", () => PKO.showTab("cond"));
    const topRun = PKO.$("btnRunTop");
    if (topRun) topRun.addEventListener("click", openCalcSheet);
    const calcDlg = PKO.$("calcSheetDlg");
    if (calcDlg) calcDlg.addEventListener("click", ev => { if (ev.target === calcDlg) calcDlg.close(); });
    // BOX「読取」シート内のボタン連携
    const impDlg = PKO.$("boxImportDlg");
    if (impDlg) {
      impDlg.addEventListener("click", ev => {
        const b = ev.target.closest("[data-sheet-open]");
        if (b) {
          impDlg.close();
          const d = PKO.$(b.dataset.sheetOpen);
          if (d) {
            // 誤マージ防止:取り込み・OCRダイアログを開くたびにチェックをOFFに戻す
            if (d.id === "importDlg") { const cb = PKO.$("importMerge"); if (cb) cb.checked = false; }
            if (d.id === "ocrDlg") { const cb = PKO.$("ocrMerge"); if (cb) cb.checked = false; }
            if (d.showModal) d.showModal();
          }
          return;
        }
        if (ev.target.closest("#btnSheetManualAdd")) { impDlg.close(); if (PKO.openBoxEdit) PKO.openBoxEdit(null); return; }
        if (ev.target.closest("#btnBoxExport")) { impDlg.close(); }
      });
    }
    const uiInit = PKO.load("ui", {}) || {};
    S.maskSpecies = !!uiInit.maskSpecies;
    PKO.initMenu();
    document.querySelectorAll(".engineVer").forEach(el => { el.textContent = PKO.ENGINE_VERSION; });

    // 保存データ
    const rawBox = PKO.load("box", []);
    S.box = (Array.isArray(rawBox) ? rawBox : []).map(PKO.sanitizeEntry).filter(Boolean).slice(0, PKO.BOX_MAX);
    S.cond = PKO.normalizeCond(PKO.load("cond", null));
    // 候補の選択がまだない個体(初めて開いたとき・前の版のデータ)は、レベルの高い順に上限まで候補にする。前の版の「必ず入れる(+)」「外す(−)」はそのまま引き継ぐ
    const f0 = PKO.fillNewCandidates(S.box, S.cond.candLimit);
    if (f0.added || f0.left || f0.trimmed) PKO.save("box", S.box);
    const rl = PKO.load("recipeLv", null);
    S.recipeLv = Object.assign({ mode: "uniform", uniform: 30, levels: {}, updatedAt: 0 }, rl && typeof rl === "object" ? rl : {});
    if (!S.recipeLv.levels || typeof S.recipeLv.levels !== "object") S.recipeLv.levels = {};
    const st = PKO.load("stock", {});
    S.stock = st && typeof st === "object" ? PKO.sanitizeStock(st) : {};
    const rawPresets = PKO.load("stockPresets", null);
    S.stockPresets = PKO.normalizeStockPresets(rawPresets, S.stock);
    if (!rawPresets) {
      PKO.save("stockPresets", S.stockPresets);
    } else {
      const curSlot = S.stockPresets.slots[S.stockPresets.active];
      S.stock = curSlot ? Object.assign({}, curSlot.stock) : {};
      PKO.save("stock", S.stock);
    }
    S.result = PKO.load("result", null);

    try {
      const [p, e] = await Promise.all([
        fetch("engine/pokemon_data.json").then(r => { if (!r.ok) throw new Error("pokemon_data.json " + r.status); return r.json(); }),
        fetch("engine/energy_data.json").then(r => { if (!r.ok) throw new Error("energy_data.json " + r.status); return r.json(); })
      ]);
      ENERGY = e; buildEnergyIndexes();
      pokemonDB = PKO.buildNitoDb(p, e);   // ポケモンのデータは、にとよんツールのもの(js/nito-db.js)
      PKO.useNito(); PKO.useTeamRule();
      S.db = pokemonDB; S.ready = true;
    } catch (err) {
      const el = PKO.$("loadError");
      el.textContent = "データを読み込めませんでした(" + err.message + ")。ページを再読み込みしてください。";
      el.classList.remove("hidden");
      return;
    }

    PKO.initBox(); PKO.initBoxV2(); PKO.initOcr(); PKO.initConditions(); PKO.initRecipes(); PKO.initRebuild(); PKO.initResult(); PKO.initScan(); if (PKO.initOtebu) PKO.initOtebu(); if (PKO.initNumpad) PKO.initNumpad();
    PKO.on("cond", () => { updateHeaderSummary(); updateRunTopButton(); });
    PKO.on("box", () => { updateHeaderSummary(); updateRunTopButton(); });
    PKO.on("recipeLv", updateRunTopButton);
    PKO.on("stock", updateRunTopButton);
    PKO.on("result", updateRunTopButton);
    PKO.on("rebuild", updateRunTopButton);
    updateHeaderSummary();
    updateRunTopButton();
    const ui = PKO.load("ui", {}) || {};
    PKO.showTab(ui.tab || (S.box.length ? "result" : "cond"));
  }
  init();
})();

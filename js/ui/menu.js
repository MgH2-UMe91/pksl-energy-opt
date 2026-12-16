/* 右上の「⋯」メニュー:設定のバックアップ・表示の切り替え(システム・ライト・ダークの3つのアイコン)・このアプリについて */
(function () {
  "use strict";
  const PKO = window.PKO, $ = id => document.getElementById(id);
  const THEME_KEY = "pkopt_theme";
  function loadTheme() {
    try { const t = localStorage.getItem(THEME_KEY); return t === "light" || t === "dark" ? t : "system"; } catch (e) { return "system"; }
  }
  function applyTheme(t) {
    const r = document.documentElement;
    if (t === "light" || t === "dark") r.setAttribute("data-theme", t); else r.removeAttribute("data-theme");
    document.querySelectorAll("[data-theme-set]").forEach(b => b.setAttribute("aria-pressed", b.dataset.themeSet === t ? "true" : "false"));
  }
  function saveTheme(t) {
    try { if (t === "system") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, t); } catch (e) { /* 覚えられなくても切り替えはできる */ }
  }
  PKO.setTheme = function (t) { t = t === "light" || t === "dark" ? t : "system"; saveTheme(t); applyTheme(t); };

  function loadMaskSpecies() {
    const ui = PKO.load("ui", {}) || {};
    return !!ui.maskSpecies;
  }
  function applyMaskSpecies(on) {
    const b = $("menuMaskSpecies");
    if (b) {
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.classList.toggle("is-on", !!on);
    }
  }
  PKO.setMaskSpecies = function (on) {
    on = !!on;
    if (PKO.state) PKO.state.maskSpecies = on;
    const ui = PKO.load("ui", {}) || {};
    ui.maskSpecies = on;
    PKO.save("ui", ui);
    applyMaskSpecies(on);
    PKO.emit("maskSpecies");
  };

  // BOXの書き出し(BOX画面の「エクスポート」):カードの中に3つのボタン
  // 書き出しのカード:最初は「CSVをコピー」「ファイルを保存」の2つ。「ファイルを保存」を押すと、同じカードの中に3つの形式を出す
  function showFiles(on) {
    $("exportFiles").classList.toggle("hidden", !on);
    $("btnExportFiles").setAttribute("aria-expanded", on ? "true" : "false");
    $("btnExportFiles").classList.toggle("is-on", on);
  }
  function openExport() {
    $("exportMsg").textContent = ""; $("exportMsg").className = "msg";
    $("exportText").value = ""; $("exportText").classList.add("hidden");
    showFiles(false);
    $("exportDlg").showModal();
  }

  // 設定のバックアップ(BOXは入れない)
  const say = (text, ok) => { const m = $("settingsMsg"); m.textContent = text; m.className = "msg " + (ok ? "ok" : "ng"); };
  function saveSettings() {
    const text = PKO.settingsBackupJson(PKO.state, loadTheme()), name = PKO.settingsBackupName();
    try {
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      say(`${name} を書き出しました`, true);
    } catch (e) { say("ファイルにできませんでした", false); }
  }
  function loadSettings(text) {
    const r = PKO.parseSettingsBackup(text);
    if (!r.ok) { say(r.error, false); return; }
    const d = r.data, when = d.exportedAt ? new Date(d.exportedAt) : null;
    const whenText = when && !isNaN(when) ? `(${when.getFullYear()}/${when.getMonth() + 1}/${when.getDate()} に書き出したもの)` : "";
    if (!confirm(`今の設定(条件・レシピLv・食材の備蓄・表示)を、このファイルの内容${whenText}で上書きします。BOX・最適化の結果・実績はそのままです。よろしいですか?`)) { say("読み込みをやめました", false); return; }
    const S = PKO.state;
    S.cond = d.cond; S.recipeLv = d.recipeLv;
    if (d.stockPresets) {
      S.stockPresets = PKO.normalizeStockPresets(d.stockPresets, d.stock);
      const curSlot = S.stockPresets.slots[S.stockPresets.active];
      S.stock = curSlot ? Object.assign({}, curSlot.stock) : Object.assign({}, d.stock);
    } else {
      S.stock = d.stock;
    }
    PKO.saveCond(); PKO.saveRecipeLv(); PKO.saveStock();
    PKO.setTheme(d.theme);
    if (typeof d.maskSpecies === "boolean") PKO.setMaskSpecies(d.maskSpecies);
    PKO.emit("condRerender"); PKO.emit("recipeRerender");
    say("設定を読み込みました", true);
  }

  function open(on) {
    const m = $("appMenu"), b = $("btnMenu");
    m.classList.toggle("hidden", !on);
    b.setAttribute("aria-expanded", on ? "true" : "false");
    if (on) { const first = m.querySelector("button"); if (first) first.focus(); }
  }
  const isOpen = () => !$("appMenu").classList.contains("hidden");

  PKO.initMenu = function () {
    applyTheme(loadTheme());
    applyMaskSpecies(loadMaskSpecies());
    // 上に貼りつく帯の高さ(BOX v2 の選択の帯をその下に出すため)
    const hdr = document.querySelector("header.top");
    const setHdr = () => document.documentElement.style.setProperty("--hdr", hdr.offsetHeight + "px");
    setHdr(); window.addEventListener("resize", setHdr);
    $("btnMenu").addEventListener("click", ev => { ev.stopPropagation(); open(!isOpen()); });
    $("appMenu").addEventListener("click", ev => {
      const b = ev.target.closest("button");
      if (!b) return;
      if (b.id === "menuMaskSpecies") PKO.setMaskSpecies(!PKO.isMaskSpecies());   // 押した瞬間に切り替えて再描画
      else if (b.id === "menuOtebu") { open(false); if (PKO.openOtebuDialog) PKO.openOtebuDialog(); }
      else if (b.id === "menuSettings") { open(false); $("settingsMsg").textContent = ""; $("settingsMsg").className = "msg"; $("settingsDlg").showModal(); }
      else if (b.dataset.themeSet) PKO.setTheme(b.dataset.themeSet);   // 押した瞬間に切り替わる。メニューは閉じない
      else if (b.id === "menuAbout") { open(false); $("aboutDlg").showModal(); }
    });
    document.addEventListener("click", ev => { if (isOpen() && !ev.target.closest("#appMenu")) open(false); });
    $("btnBoxExport").addEventListener("click", openExport);
    $("btnExportCopy").addEventListener("click", () => { showFiles(false); PKO.copyCsv(); });
    $("btnExportFiles").addEventListener("click", () => { const on = $("exportFiles").classList.contains("hidden"); showFiles(on); $("exportMsg").textContent = ""; $("exportMsg").className = "msg"; $("exportText").classList.add("hidden"); });
    $("btnSettingsSave").addEventListener("click", saveSettings);
    $("settingsFile").addEventListener("change", ev => {
      const f = ev.target.files && ev.target.files[0];
      if (!f) return;
      if (f.size > 1024 * 1024) { say("ファイルが大きすぎます。設定のバックアップではないようです", false); ev.target.value = ""; return; }
      const rd = new FileReader();
      rd.onload = () => { loadSettings(String(rd.result)); ev.target.value = ""; };
      rd.onerror = () => { say("ファイルを読み込めませんでした", false); ev.target.value = ""; };
      rd.readAsText(f);
    });
    // BOXタブのボタン → カード(ダイアログ)を開く。カードは、外側(暗いところ)をタップしても閉じる
    document.querySelectorAll("#exportDlg [data-export]").forEach(b => b.addEventListener("click", () => PKO.doExport(b.dataset.export)));
    document.querySelectorAll("[data-open]").forEach(b => b.addEventListener("click", () => {
      const d = $(b.dataset.open);
      if (d && !d.open) {
        if (d.id === "importDlg") { const cb = $("importMerge"); if (cb) cb.checked = false; }
        if (d.id === "ocrDlg") { const cb = $("ocrMerge"); if (cb) cb.checked = false; }
        d.showModal();
      }
    }));
    document.querySelectorAll("dialog.card-dlg, #aboutDlg, #exportDlg").forEach(d => d.addEventListener("click", ev => {
      if (ev.target !== d) return;
      const r = d.getBoundingClientRect();
      if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) d.close();
    }));
    document.addEventListener("keydown", ev => { if (ev.key === "Escape" && isOpen()) { open(false); $("btnMenu").focus(); } });
    // ⓘ の説明:タップで開閉(iPhone はホバーがないため)。ほかの所をタップ・Esc で閉じる
    const tipOpen = (btn, on) => { const t = $(btn.getAttribute("aria-controls")); if (!t) return; t.classList.toggle("hidden", !on); btn.setAttribute("aria-expanded", on ? "true" : "false"); };
    const closeTips = except => document.querySelectorAll('.infobtn[aria-expanded="true"]').forEach(b => { if (b !== except) tipOpen(b, false); });
    document.addEventListener("click", ev => {
      const b = ev.target.closest(".infobtn");
      if (b) { closeTips(b); tipOpen(b, b.getAttribute("aria-expanded") !== "true"); return; }
      if (!ev.target.closest(".infotip")) closeTips(null);
    });
    document.addEventListener("keydown", ev => { if (ev.key === "Escape") closeTips(null); });
  };
})();

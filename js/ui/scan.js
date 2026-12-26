/* 食材の画面・料理一覧・ホーム画面のスクショ読み取りと、確認・修正画面。実績の一覧と予測との比較 */
(function () {
  "use strict";
  const PKO = window.PKO, S = () => PKO.state, $ = id => document.getElementById(id), esc = s => PKS.esc(s);
  const fmt = v => Math.round(v).toLocaleString("ja-JP");
  const opt = (v, l, sel) => `<option value="${esc(v)}"${String(v) === String(sel ?? "") ? " selected" : ""}>${esc(l)}</option>`;
  const crop = src => src ? `<img class="ocr-crop" src="${src}" alt="">` : "";
  const loadImg = file => new Promise((ok, ng) => { const url = URL.createObjectURL(file); const im = new Image(); im.onload = () => { URL.revokeObjectURL(url); ok(im); }; im.onerror = () => { URL.revokeObjectURL(url); ng(new Error("画像を開けませんでした")); }; im.src = url; });
  const say = (el, t, ok) => { el.textContent = t; el.className = "msg " + (ok === undefined ? "" : ok ? "ok" : "ng"); };

  async function readAll(files, msgEl, fn) {
    say(msgEl, "読み取りの準備をしています(初回は数十秒かかります)…");
    await PKO.loadOcr();
    const out = [];
    let i = 0;
    for (const f of files) {
      say(msgEl, `読み取り中… ${++i}/${files.length}`);
      try { const r = await fn(await loadImg(f)); if (r && typeof r === "object") r.fileName = f.name; out.push(r); }
      catch (e) { out.push({ error: e.message }); }
    }
    return out;
  }
  const pickFiles = ev => { const fs = [...(ev.target.files || [])]; ev.target.value = ""; return fs; };

  /* ================= 食材の画面 → 備蓄 ================= */
  let bagTarget = "stock";   // 反映する先:"stock"(条件タブの備蓄)か "rebuild"(立て直しの今の在庫。T-014)
  const bagHome = () => { const h = $("scanBagHost"), slot = $("bagSlot"); if (h) { if (slot) slot.appendChild(h); else $("condHost").before(h); } };
  let bag = null;   // { stock:{名前:個数}, seen:Set, cells:[{crop, ing, count, score}], unknown:[...], cutCount, conflicts }
  function bagHtml() {
    const host = $("scanBagHost");
    let h = `<div class="panel${bag ? "" : " idle"}"><div class="msg" id="bagMsg"></div>`;
    if (bag) {
      const ings = ING_NAMES;
      h += `<h3>読み取り結果(直せます)</h3>
        ${bag.cutCount ? `<p class="note">下で切れていたマス ${bag.cutCount}個は使っていません。</p>` : ""}
        ${bag.conflicts.length ? `<p class="note" style="color:var(--warn)">⚠ 2枚で個数が違った食材:${bag.conflicts.map(esc).join("、")}(多いほうにしています)</p>` : ""}
        <div class="scan-rows">${ings.map(n => {
          const cell = bag.cells.find(c => c.ing === n);
          const low = cell && (cell.score < 0.85 || cell.count == null);
          return `<div class="scan-row ${low ? "low" : ""} ${bag.seen.has(n) ? "" : "unseen"}">${crop(cell && cell.crop)}<span>${esc(n)}${bag.seen.has(n) ? "" : '<br><small class="note">写っていない</small>'}${low ? " ⚠" : ""}</span><input type="number" min="0" step="1" inputmode="numeric" data-bag="${esc(n)}" value="${bag.stock[n] ?? 0}"></div>`;
        }).join("")}</div>
        ${bag.unknown.length ? `<h3>食材を決められなかったマス(${bag.unknown.length})</h3><div class="scan-rows">${bag.unknown.map((c, i) => `<div class="scan-row low">${crop(c.crop)}<select data-bagu="${i}">${opt("", "(使わない)", "")}${ings.map(n => opt(n, n, "")).join("")}</select><input type="number" min="0" data-bagun="${i}" value="${c.count ?? ""}" inputmode="numeric"></div>`).join("")}</div>` : ""}
        <p class="note" id="bagSum"></p>
        <div class="btnrow"><button type="button" class="btn primary" id="bagApply">備蓄(手入力)に反映する</button><button type="button" class="btn" id="bagClear">やめる</button></div>`;
    }
    host.innerHTML = h + "</div>";
    updateBagSum();
  }
  function updateBagSum() {
    const el = $("bagSum");
    if (!el || !bag) return;
    const s = Object.values(bag.stock).reduce((a, b) => a + (Number(b) || 0), 0);
    el.textContent = `合計 ${s} 個` + (s > PKO.STOCK_MAX ? `（${PKO.STOCK_MAX}個超過・そのまま計算可）` : "");
    el.style.color = s > PKO.STOCK_MAX ? "var(--warn)" : "";
  }
  function setBag(results) {
    const ok = results.filter(r => !r.error);
    const m = Screens.mergeBag(ok, ING_NAMES);
    const cells = [], unknown = [];
    let cutCount = 0;
    for (const r of ok) for (const it of r.items) {
      if (it.cut) { cutCount++; continue; }
      // 同じ食材が2枚に写っていれば、名前がよく読めたほう(隠れていないほう)を確認画面に出す
      if (it.ing) { const j = cells.findIndex(c => c.ing === it.ing); if (j < 0) cells.push(it); else if (it.score > cells[j].score) cells[j] = it; } else unknown.push(it);
    }
    bag = { stock: m.stock, seen: new Set(m.seen), cells, unknown, cutCount, conflicts: m.conflicts };
    const errs = results.filter(r => r.error).length, found = ok.reduce((a, r) => a + r.found, 0);
    bagHtml();
    say($("bagMsg"), found ? `${found}マスを見つけ、${m.seen.length}種類の食材を読み取りました${errs ? `(読めなかった画像 ${errs}枚)` : ""}。確かめてから反映してください` : "食材のマスが見つかりませんでした。バッグ → 食材 の画面か確かめてください", found > 0);
  }
  function initBag() {
    bagHtml();
    $("condHost").addEventListener("change", async ev => {
      if (ev.target.id !== "bagFile") return;
      if (bagTarget === "rebuild") { bagTarget = "stock"; bagHome(); }
      const fs = pickFiles(ev); if (fs.length) setBag(await readAll(fs, $("bagMsg"), img => Screens.readBagScreen(img, ING_NAMES)));
    });
    // 立て直しのタブの「食材の画面を読む」:確かめる画面を立て直しのタブに出し、反映すると今の在庫に入れる
    $("rebuildHost").addEventListener("change", async ev => {
      if (ev.target.id !== "rbBagFile") return;
      const fs = pickFiles(ev); if (!fs.length) return;
      bagTarget = "rebuild";
      const slot = $("rbBagSlot"); if (slot) slot.appendChild($("scanBagHost"));
      setBag(await readAll(fs, $("bagMsg"), img => Screens.readBagScreen(img, ING_NAMES)));
    });
    $("scanBagHost").addEventListener("change", async ev => {
      const t = ev.target;
      if (t.dataset.bag) { bag.stock[t.dataset.bag] = Math.max(0, Math.floor(Number(t.value) || 0)); updateBagSum(); }
      else if (t.dataset.bagu !== undefined || t.dataset.bagun !== undefined) {
        const i = Number(t.dataset.bagu ?? t.dataset.bagun), u = bag.unknown[i];
        if (t.dataset.bagu !== undefined) u.assign = t.value; else u.count = Number(t.value);
        if (u.assign && u.count != null) { bag.stock[u.assign] = u.count; bag.seen.add(u.assign); bagHtml(); }
      }
    });
    $("scanBagHost").addEventListener("click", async ev => {
      if (ev.target.id === "bagApply" && bagTarget === "rebuild") {
        const st = Object.assign({}, bag.stock);
        bag = null; bagTarget = "stock"; bagHome(); bagHtml();
        PKO.setRebuildStock(st);
        const m = $("rbMsg"); if (m) { m.textContent = "食材の画面から今の在庫に反映しました"; m.className = "msg ok"; }
      } else if (ev.target.id === "bagApply") {
        S().stock = Object.assign({}, bag.stock);
        S().cond.stockInput = "manual";
        PKO.saveStock(); PKO.saveCond();
        const sp = S().stockPresets;
        const pName = sp && sp.slots && sp.slots[sp.active] ? `「${sp.slots[sp.active].name}」` : "備蓄";
        bag = null; bagHtml();
        say($("bagMsg"), `${pName}に反映しました(備蓄の入れ方を「手動」にしました)`, true);
        PKO.emit("condRerender");
      } else if (ev.target.id === "bagClear") { bag = null; if (bagTarget === "rebuild") { bagTarget = "stock"; bagHome(); } bagHtml(); }
    });
  }

  /* ================= 料理一覧 → レシピLv・なべ容量 ================= */
  let rec = null;   // { rows:[{recipe, lv, sure, how, crop, energy, check}], unknown:[], cutCount, pot, genre, total, conflicts }
  function recHtml() {
    const host = $("scanRecipeHost");
    let h = `<div class="msg" id="recMsg"></div>`;
    if (rec) {
      const names = RECIPES.map(r => r.jp);
      h += `<h3>読み取り結果(直せます)</h3>
        ${rec.cutCount ? `<p class="note">下で切れていたカード ${rec.cutCount}枚は使っていません。</p>` : ""}
        ${rec.conflicts.length ? `<p class="note" style="color:var(--warn)">⚠ 画面によって読み取りが違ったもの:${rec.conflicts.map(esc).join("、")}</p>` : ""}
        <div class="scan-recs">${rec.rows.map((r, i) => `<div class="scan-rec ${r.sure && !r.check ? "" : "low"}">
          <div class="rec-name">${esc(r.recipe)}${r.sure && !r.check ? "" : " ⚠"}</div>
          ${r.check ? `<div class="note rec-warn">${esc(r.check)}</div>` : ""}
          <div class="rec-body">${crop(r.crop)}<label class="rec-lv"><span>Lv</span><input type="number" min="1" step="1" inputmode="numeric" data-recl="${i}" value="${r.lv ?? ""}" aria-label="${esc(r.recipe)}のレベル"></label></div>
        </div>`).join("") || '<p class="note">料理を特定できませんでした。</p>'}</div>
        ${rec.unknown.length ? `<h3>料理を決められなかったカード(${rec.unknown.length})</h3><div class="scan-recs">${rec.unknown.map((c, i) => `<div class="scan-rec low">
          <div class="rec-name"><select data-recu="${i}" aria-label="料理">${opt("", "(使わない)", "")}${names.map(n => opt(n, n, "")).join("")}</select></div>
          <div class="rec-body">${crop(c.crop)}<label class="rec-lv"><span>Lv</span><input type="number" min="1" data-recun="${i}" value="${c.lvNum || ""}" inputmode="numeric" aria-label="レベル"></label></div>
        </div>`).join("")}</div>` : ""}
        ${rec.pot ? `<label class="check"><input type="checkbox" id="recPotOn" checked>なべ容量 <input type="number" id="recPot" value="${rec.pot}" style="width:80px;" inputmode="numeric"> 個を条件に入れる</label>` : ""}
        ${rec.genre ? `<label class="check"><input type="checkbox" id="recGenreOn">今週のジャンルを「${esc(rec.genre)}」にする</label>` : ""}
        ${rec.total ? `<p class="note">画面上部の総エナジー:${fmt(rec.total)}(実績は結果タブのホーム画面の読み取りで記録します)</p>` : ""}
        <p class="note">Lv71以上は、計算ではLv70として扱います(元ツール v6.10 と同じ)。</p>
        <div class="btnrow"><button type="button" class="btn primary" id="recApply">レシピLvに反映する</button><button type="button" class="btn" id="recClear">やめる</button></div>`;
    }
    host.innerHTML = h + "</div>";
  }
  function setRec(results) {
    const ok = results.filter(r => !r.error);
    const m = Screens.mergeRecipes(ok);
    const bonus = ENERGY.recipeLevelBonusPercent, unknown = [], rowsBy = {};
    let cutCount = 0;
    for (const r of ok) for (const it of r.items) {
      if (it.cut) { cutCount++; continue; }
      if (!it.recipe || !it.lv) { unknown.push(it); continue; }
      if (!rowsBy[it.recipe]) rowsBy[it.recipe] = it;
    }
    const rows = Object.entries(m.levels).map(([recipe, v]) => {
      const it = rowsBy[recipe] || {}, R = RECIPES.find(x => x.jp === recipe);
      let check = "";
      if (it.energy && R && v.lv <= bonus.length) {
        const e = Screens.expectedEnergy(R, v.lv, bonus);
        if (Math.abs(e - it.energy) > 1) check = `表示 ${it.energy} と Lv${v.lv} の見込み ${e} が合いません`;
      }
      return { recipe, lv: v.lv, sure: v.sure, how: v.how, crop: it.crop, energy: it.energy, check };
    }).sort((a, b) => RECIPES.findIndex(x => x.jp === a.recipe) - RECIPES.findIndex(x => x.jp === b.recipe));
    rec = { rows, unknown, cutCount, pot: m.pot, genre: m.genre, total: m.total, conflicts: m.conflicts };
    recHtml();
    const found = ok.reduce((a, r) => a + (r.found || 0), 0);
    say($("recMsg"), rows.length ? `${rows.length}品のレベルを読み取りました。確かめてから反映してください` : "料理カードが見つかりませんでした。料理一覧の画面か確かめてください", rows.length > 0 || found > 0);
  }
  function initRec() {
    recHtml();
    const onChange = async ev => {
      const t = ev.target;
      if (t.id === "recFile") { const fs = pickFiles(ev); if (fs.length) setRec(await readAll(fs, $("recMsg"), img => Screens.readRecipeScreen(img, RECIPES, ENERGY.recipeLevelBonusPercent))); }
      else if (t.dataset.recl !== undefined) { const r = rec.rows[Number(t.dataset.recl)]; r.lv = Math.max(1, Math.round(Number(t.value) || 1)); }
      else if (t.dataset.recu !== undefined || t.dataset.recun !== undefined) {
        const i = Number(t.dataset.recu ?? t.dataset.recun), u = rec.unknown[i];
        if (t.dataset.recu !== undefined) u.assign = t.value; else u.lvNum = Number(t.value);
        if (u.assign && u.lvNum) { rec.rows.push({ recipe: u.assign, lv: u.lvNum, sure: true, how: "手で選択", crop: u.crop }); rec.unknown.splice(i, 1); recHtml(); }
      }
    };
    $("scanRecipeHost").addEventListener("change", onChange);
    $("recipeHost").addEventListener("change", ev => { if (ev.target.id === "recFile") onChange(ev); });
    $("scanRecipeHost").addEventListener("click", async ev => {
      if (ev.target.id === "recApply") {
        const rl = S().recipeLv;
        for (const r of rec.rows) if (r.lv) rl.levels[r.recipe] = r.lv;
        rl.mode = "each";
        PKO.saveRecipeLv();
        const parts = [`${rec.rows.length}品のレベルを反映しました(計算は「レシピごと」にしました)`];
        if ($("recPotOn") && $("recPotOn").checked) { const v = Math.max(0, Math.floor(Number($("recPot").value) || 0)); if (v) { S().cond.pot = v; parts.push(`なべ容量を${v}個に`); } }
        if ($("recGenreOn") && $("recGenreOn").checked) { S().cond.genre = rec.genre; parts.push(`今週のジャンルを${rec.genre}に`); }
        PKO.saveCond();
        rec = null; recHtml();
        say($("recMsg"), parts.join("・"), true);
        PKO.emit("recipeRerender"); PKO.emit("condRerender");
      } else if (ev.target.id === "recClear") { rec = null; recHtml(); }
    });
  }

  /* ================= ホーム画面 → 実績 ================= */
  let homes = [];   // [{ crop, date, time, total, error, file, previewUrl }]
  let lastHomeShot = null;   // 直近で読み込んで記録したホーム画面スクショ { file, url }
  let includeHomeShot = true;
  let justRecorded = false;
  let editRecId = null;
  let weekSel = null;
  let wlogOpen = false;   // 笛の記録の一覧の開閉(取り消しで描き直しても残す)
  let predSource = "auto";   // "auto"(立て直しがあれば最新・なければ週はじめ) | "rebuild" | "plan"
  let actTableMode = "cum";  // "cum"(累計・案α) | "dailySum"(日別+計・案β)
  let actSelDay = null;      // 実績タブの選択中の曜日(0〜6。null は実績のある最後の曜日か月曜)
  let lastShareCtx = null;
  // にとよんツール準拠カラー(きのみ・スキル・料理) + 持ち越し(深緑)・笛(ローズ)
  const BD_COLORS = { carry: "#0d9488", berry: "#24d76a", skill: "#44a2fd", recipe: "#fab855", whistle: "#e85d8e" };
  const BD_SEGS = [["carry", "持ち越し"], ["berry", "きのみ"], ["skill", "スキル"], ["recipe", "料理"], ["whistle", "笛"]];
  const X_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const records = () => { const a = PKO.load("actual", []); return Array.isArray(a) ? a : []; };
  // 「前の日の1日分として記録する」の切り替えと、「木曜の1日分になります」の説明(T-052)
  const prevBlockedOf = (date, time) => !!(date && time && PKO.dayOfRecord(`${date}T${time}`, S().cond).prevBlocked);
  const prevNoteText = (date, time, prev) => {
    if (!date || !time) return "";
    const blocked = prevBlockedOf(date, time);
    return PKO.recordPlacementText(`${date}T${time}`, prev && !blocked, S().cond) + (blocked ? "(月曜4:00からは前の日の分にできません)" : "");
  };
  const prevBoxHtml = (cbAttrs, noteAttrs, checked, date, time) => {
    const blocked = prevBlockedOf(date, time);
    return `<label class="act-prev"><input type="checkbox" ${cbAttrs}${checked && !blocked ? " checked" : ""}${blocked ? " disabled" : ""}><span>前の日の1日分として記録する</span></label><p class="note act-prev-note" ${noteAttrs}>${esc(prevNoteText(date, time, checked))}</p>`;
  };
  const refreshPrev = (cb, note, dateEl, timeEl) => {
    if (!cb || !note || !dateEl || !timeEl) return;
    const blocked = prevBlockedOf(dateEl.value, timeEl.value);
    cb.disabled = blocked;
    if (blocked) cb.checked = false;
    note.textContent = prevNoteText(dateEl.value, timeEl.value, cb.checked);
  };
  const saveRecords = a => { a.sort((x, y) => String(x.at).localeCompare(String(y.at))); PKO.save("actual", a); };
  const parseNum = s => { const d = String(s ?? "").replace(/[^\d]/g, ""); return d === "" ? NaN : Number(d); };
  const fmtInput = v => { const n = parseNum(v); return Number.isFinite(n) ? n.toLocaleString("ja-JP") : ""; };
  const fmtK = v => {
    const n = Math.round(Number(v) || 0);
    return Math.abs(n) >= 1000 ? Math.round(n / 1000).toLocaleString("ja-JP") + "k" : String(n);
  };
  const predDailyAt = (w, d) => {
    const x = w.days[d];
    if (x && x.predDaily != null) return x.predDaily;
    const cur = x && x.predEnd;
    if (cur == null) return null;
    if (d === 0) return cur;
    const prev = w.days[d - 1] && w.days[d - 1].predEnd;
    return prev != null ? Math.max(0, cur - prev) : null;
  };
  // グラフの曜日の下の数値。kind: act = その日の獲得分、cum = その日の記録はあるが前の日がなく累計だけ出せる、pred = 予測のその日の分
  const dayLabel = (w, d) => {
    const x = w.days[d];
    if (!x) return null;
    if (x.daily != null) return { kind: "act", text: fmtK(x.daily) };
    if (x.cum != null) return { kind: "cum", text: "計" + fmtK(x.cum) };
    const p = predDailyAt(w, d);
    return p != null ? { kind: "pred", text: fmtK(p) } : null;
  };
  PKO.actualDayLabel = dayLabel;
  const shortNum = v => {
    if (v <= 0) return "0";
    return fmtK(v);
  };

  // グラフのY軸用にキリのいい目盛りを作る(div: 分割目安、既定5)
  function niceTicks(rawMax, div) {
    const target = Math.max(100000, rawMax || 0);
    const rough = target / (div || 5);
    const pow = Math.pow(10, Math.floor(Math.log10(rough)));
    const norm = rough / pow;
    const mult = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
    const step = mult * pow;
    const top = Math.ceil(target / step) * step;
    const ticks = [];
    for (let v = 0; v <= top + step * 0.01; v += step) ticks.push(Math.round(v));
    return { maxV: top, ticks };
  }

  // 主力メンバーの強み情報(種族名・Lv・食材絵文字・おてきの/きのみS/おてぼ/おてスピ/食確/スキ確)
  function memberDetail(p) {
    const box = S().box || [];
    const entry = box.find(b => b.id === p.id) || box.find(b => b.p === p.name && b.lv === p.level) || box.find(b => b.label === p.label);
    const species = p.name || (entry && entry.p) || p.label || "?";
    const poke = (S().db || []).find(d => d.name === species);
    const lv = entry ? entry.lv : (p.level || 1);
    const ings = (entry && PKO.entryIngs) ? PKO.entryIngs(entry, poke).filter(Boolean).map(n => PKO.ingEmoji(n)).join("") : "";
    const badges = [];
    if (entry) {
      const th = [10, 25, 50, 75, 100];
      const subs = (entry.subs || []).filter((_, i) => lv >= th[i]);
      const hasBFS = subs.includes("きのみの数S");
      const hasHB = subs.includes("おてぼ");
      if (hasBFS && hasHB) badges.push({ text: "おてきの", bg: "rgba(245, 158, 11, 0.28)", fg: "#fcd34d" });
      else if (hasBFS) badges.push({ text: "きのみS", bg: "rgba(245, 158, 11, 0.24)", fg: "#fbbf24" });
      else if (hasHB) badges.push({ text: "おてぼ", bg: "rgba(56, 189, 248, 0.24)", fg: "#7dd3fc" });

      const spTag = (subs.includes("おてスピM") ? "M" : "") + (subs.includes("おてスピS") ? "S" : "") + (entry.nu === "speedUp" ? "↑" : "");
      if (spTag) badges.push({ text: "おてスピ" + spTag, bg: "rgba(99, 102, 241, 0.28)", fg: "#a5b4fc" });

      const cat = p.category || (poke && poke.category) || "";
      if (cat === "食材") {
        const iTag = (subs.includes("食材確率M") ? "M" : "") + (subs.includes("食材確率S") ? "S" : "") + (entry.nu === "foodUp" ? "↑" : "");
        if (iTag) badges.push({ text: "食確" + iTag, bg: "rgba(34, 197, 94, 0.24)", fg: "#86efac" });
      } else if (cat === "スキル") {
        const sTag = (subs.includes("スキル確率M") ? "M" : "") + (subs.includes("スキル確率S") ? "S" : "") + (entry.nu === "skillUp" ? "↑" : "");
        if (sTag) badges.push({ text: "スキ確" + sTag, bg: "rgba(192, 132, 252, 0.26)", fg: "#e9d5ff" });
      }
    }
    return { species, lv, ings, badges };
  }

  function actualDetailCard(w, selDay) {
    const x = w.days[selDay];
    if (!x || !x.predBreakdown) return "";
    const bd = x.predBreakdown;
    const hasAct = x.daily != null;
    const cmpPred = x.predDailyCmp != null ? x.predDailyCmp : bd.total;
    const dDiff = hasAct ? x.daily - cmpPred : null;
    const diffCls = dDiff == null ? "" : (dDiff >= 0 ? "pos" : "neg");
    const diffStr = dDiff == null ? "–" : `${dDiff >= 0 ? "+" : ""}${fmtK(dDiff)}`;
    const rightRows = BD_SEGS.filter(([k]) => (bd[k] || 0) >= 0.5).map(([k, lbl]) =>
      `<div class="act-bd-row"><span class="act-bd-lbl"><i style="background:${BD_COLORS[k]}"></i>${lbl}</span><b>${fmtK(bd[k])}</b></div>`
    ).join("");
    return `<div class="act-day-card" aria-live="polite">
      <div class="act-day-left">
        <div class="act-day-ttl">${PKO.DAY_NAMES[selDay]}曜</div>
        <div class="act-bd-row"><span>${x.partialDay && hasAct ? "予測(記録の時刻まで)" : "予測"}</span><b>${fmtK(x.partialDay && hasAct ? cmpPred : bd.total)}</b></div>
        <div class="act-bd-row"><span>実績</span><b>${hasAct ? fmtK(x.daily) : "–"}</b></div>
        <div class="act-bd-row"><span>差</span><b class="${diffCls}">${diffStr}</b></div>
      </div>
      <div class="act-day-right">${rightRows}</div>
    </div>`;
  }

  function actualChartSvg(w, selDay) {
    const hasBd = w.days.some(x => x.predBreakdown);
    const vals = [];
    for (const x of w.days) { if (x.predEnd != null) vals.push(x.predEnd); if (x.cum != null) vals.push(x.cum); }
    const { maxV, ticks } = niceTicks(Math.max(100000, ...vals) * 1.04, hasBd ? 4 : 5);
    const W = 360, H = hasBd ? 156 : 210, pl = 54, pr = 14, pt = 14, pb = hasBd ? 10 : 42;
    const cw = W - pl - pr, ch = H - pt - pb;
    const xOf = d => pl + (d + 0.5) * (cw / 7);
    const yOf = v => pt + ch - (Math.max(0, v) / maxV) * ch;
    const grid = ticks.map((v, idx) => {
      const y = yOf(v);
      return `<line x1="${pl}" y1="${y.toFixed(1)}" x2="${W - pr}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-dasharray="${idx === 0 ? "" : "3,3"}" stroke-width="1"/>
        <text x="${pl - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--dim)" font-size="11.5">${shortNum(v)}</text>`;
    }).join("");
    const hi = hasBd ? `<rect x="${(pl + selDay * (cw / 7)).toFixed(1)}" y="${pt}" width="${(cw / 7).toFixed(1)}" height="${ch}" fill="var(--accent)" fill-opacity="0.09" rx="4"/>` : "";
    const xLabels = hasBd ? "" : PKO.DAY_NAMES.map((dn, d) => {
      const lb = dayLabel(w, d);
      return `<text x="${xOf(d).toFixed(1)}" y="${H - 22}" text-anchor="middle" fill="${d === 5 ? "#3b82f6" : d === 6 ? "#ef4444" : "var(--dim)"}" font-size="12" font-weight="700">${dn}</text>`
        + (lb ? `<text x="${xOf(d).toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="${lb.kind === "pred" ? "var(--dim)" : "var(--ok)"}" fill-opacity="${lb.kind === "act" ? "1" : "0.65"}" font-size="10.5" font-weight="${lb.kind === "act" ? "800" : "600"}">${lb.text}</text>` : "");
    }).join("");
    const predPts = w.days.filter(x => x.predEnd != null).map(x => `${xOf(x.d).toFixed(1)},${yOf(x.predEnd).toFixed(1)}`);
    const predLine = predPts.length >= 2 ? `<polyline fill="none" stroke="var(--accent)" stroke-opacity="0.65" stroke-width="2" stroke-dasharray="5,4" points="${predPts.join(" ")}"/>` : "";
    const predDots = w.days.filter(x => x.predEnd != null).map(x => `<circle cx="${xOf(x.d).toFixed(1)}" cy="${yOf(x.predEnd).toFixed(1)}" r="2.6" fill="var(--accent)" fill-opacity="0.75"/>`).join("");
    const actDays = w.days.filter(x => x.cum != null);
    const actPts = actDays.map(x => `${xOf(x.d).toFixed(1)},${yOf(x.cum).toFixed(1)}`);
    const actLine = actPts.length >= 2 ? `<polyline fill="none" stroke="var(--ok)" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" points="${actPts.join(" ")}"/>` : "";
    const actDots = actDays.map(x => `<circle cx="${xOf(x.d).toFixed(1)}" cy="${yOf(x.cum).toFixed(1)}" r="4" fill="var(--ok)" stroke="var(--panel)" stroke-width="1.5"/>`).join("");
    const lastAct = actDays[actDays.length - 1];
    const lastLbl = lastAct ? `<text x="${Math.min(W - pr, xOf(lastAct.d)).toFixed(1)}" y="${Math.max(pt + 12, yOf(lastAct.cum) - 8).toFixed(1)}" text-anchor="${lastAct.d >= 5 ? "end" : "middle"}" fill="var(--text)" font-size="11.5" font-weight="800">${shortNum(lastAct.cum)}</text>` : "";
    const topHits = hasBd ? w.days.map(x => `<rect data-actday="${x.d}" x="${(pl + x.d * (cw / 7)).toFixed(1)}" y="${pt}" width="${(cw / 7).toFixed(1)}" height="${ch + pb}" fill="transparent" style="cursor:pointer"/>`).join("") : "";

    let barPart = "";
    if (hasBd) {
      const hasCarry = w.days.some(x => x.predBreakdown && x.predBreakdown.carry >= 0.5);
      const hasWhistle = w.days.some(x => x.predBreakdown && x.predBreakdown.whistle >= 0.5);
      const activeSegs = BD_SEGS.filter(([k]) => (k !== "carry" || hasCarry) && (k !== "whistle" || hasWhistle));
      const dayVals = [];
      for (const x of w.days) {
        if (x.predBreakdown) dayVals.push(x.predBreakdown.total);
        if (x.daily != null) dayVals.push(x.daily);
      }
      const dScale = niceTicks(Math.max(100000, ...dayVals) * 1.08, 4);
      const BH = 158, bpt = 12, bpb = 38, bch = BH - bpt - bpb;
      const yDay = v => bpt + bch - (Math.max(0, v) / dScale.maxV) * bch;
      const bw = Math.min(26, (cw / 7) * 0.56);

      const bGrid = dScale.ticks.map((v, idx) => {
        const y = yDay(v);
        return `<line x1="${pl}" y1="${y.toFixed(1)}" x2="${W - pr}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-dasharray="${idx === 0 ? "" : "3,3"}" stroke-width="1"/>
          <text x="${pl - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--dim)" font-size="11.5">${shortNum(v)}</text>`;
      }).join("");

      const bars = w.days.map(x => {
        const cx = xOf(x.d), bx = cx - bw / 2, sel = x.d === selDay;
        const bd = x.predBreakdown;
        let acc = 0, segs = "";
        if (bd) {
          segs = BD_SEGS.filter(([k]) => (bd[k] || 0) >= 0.5).map(([k]) => {
            const v = bd[k], y1 = yDay(acc + v), y0 = yDay(acc);
            acc += v;
            return `<rect x="${bx.toFixed(1)}" y="${y1.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, y0 - y1).toFixed(1)}" fill="${BD_COLORS[k]}" fill-opacity="${sel ? "1" : "0.84"}" rx="1.5"/>`;
          }).join("");
        }
        const hit = `<rect data-actday="${x.d}" x="${(pl + x.d * (cw / 7)).toFixed(1)}" y="${bpt}" width="${(cw / 7).toFixed(1)}" height="${bch + bpb}" fill="transparent" style="cursor:pointer"/>`;
        return `<g>${sel ? `<rect x="${(bx - 4).toFixed(1)}" y="${bpt}" width="${(bw + 8).toFixed(1)}" height="${bch}" fill="var(--accent)" fill-opacity="0.1" rx="4"/>` : ""}${segs}${hit}</g>`;
      }).join("");

      // 日別実績スリム折れ線(②)
      const dActRows = w.days.filter(x => x.daily != null);
      let dLine = "";
      if (dActRows.length >= 2) {
        const pts = dActRows.map(x => `${xOf(x.d).toFixed(1)},${yDay(x.daily).toFixed(1)}`).join(" ");
        dLine += `<polyline fill="none" stroke="var(--panel)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" points="${pts}" style="pointer-events:none"/>
          <polyline fill="none" stroke="var(--text)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${pts}" style="pointer-events:none"/>`;
      }
      dLine += dActRows.map(x => {
        const up = x.predBreakdown ? x.daily >= (x.predDailyCmp != null ? x.predDailyCmp : x.predBreakdown.total) : true;
        return `<circle cx="${xOf(x.d).toFixed(1)}" cy="${yDay(x.daily).toFixed(1)}" r="3.2" fill="${up ? "#34d399" : "#fb7185"}" stroke="var(--panel)" stroke-width="1.2" style="pointer-events:none"/>`;
      }).join("");

      const bLabels = PKO.DAY_NAMES.map((dn, d) => {
        const lb = dayLabel(w, d), sel = d === selDay;
        return `<text x="${xOf(d).toFixed(1)}" y="${BH - 20}" text-anchor="middle" fill="${d === 5 ? "#3b82f6" : d === 6 ? "#ef4444" : (sel ? "var(--text)" : "var(--dim)")}" font-size="12" font-weight="${sel ? "800" : "700"}" style="pointer-events:none">${dn}</text>`
          + (lb ? `<text x="${xOf(d).toFixed(1)}" y="${BH - 5}" text-anchor="middle" fill="${lb.kind === "pred" ? "var(--dim)" : "var(--ok)"}" fill-opacity="${lb.kind === "act" ? "1" : "0.7"}" font-size="10.5" font-weight="${lb.kind === "act" ? "800" : "600"}" style="pointer-events:none">${lb.text}</text>` : "");
      }).join("");

      const barLeg = activeSegs.map(([k, l]) => `<span><i class="leg-sq" style="background:${BD_COLORS[k]}"></i>${l}</span>`).join("")
        + (dActRows.length ? `<span><i class="leg-dact"></i>日別実績</span>` : "");

      barPart = `<div class="act-chart-subhead">
          <span class="act-chart-ttl">日別予測内訳</span>
          <div class="act-chart-leg">${barLeg}</div>
        </div>
        <svg viewBox="0 0 ${W} ${BH}" class="act-chart-svg" role="img" aria-label="月曜から日曜の日別予測内訳と日別実績グラフ">
          ${bGrid}${bars}${dLine}${bLabels}
        </svg>
        ${actualDetailCard(w, selDay)}`;
    }

    return `<div class="act-chart-wrap">
      <div class="act-chart-subhead">
        <span class="act-chart-ttl">累計（予測 vs 実績）</span>
        <div class="act-chart-leg">
          <span><i class="leg-act"></i>実績</span>
          <span><i class="leg-pred"></i>予測</span>
        </div>
      </div>
      <svg viewBox="0 0 ${W} ${H}" class="act-chart-svg" role="img" aria-label="月曜から日曜の予測と実績の累計推移グラフ">
        ${grid}${hi}${predLine}${predDots}${actLine}${actDots}${lastLbl}${xLabels}${topHits}
      </svg>
      ${barPart}
    </div>`;
  }

  function randomBerryText(c) {
    if (!c) return "";
    if (PKO.isExMode ? PKO.isExMode(c.mode) : (c.mode === "wakakusa" || c.mode === "cyan" || c.mode === "lapis_ex")) {
      const m = c.main || "", subs = [c.sub1, c.sub2].filter(Boolean);
      if (m || subs.length) return `きのみ:${m ? "★" + m : ""}${m && subs.length ? "/" : ""}${subs.join("・")}`;
    } else if (c.mode === "normal" && Array.isArray(c.favs) && c.favs.length) {
      return `きのみ:${c.favs.join("・")}`;
    }
    return "";
  }

  function shareDateRange(week, last) {
    if (!week) return "";
    if (!last) return `${week}〜`;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(week);
    if (!m) return `${week}〜`;
    const end = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + last.d);
    const em = String(end.getMonth() + 1).padStart(2, "0");
    const ed = String(end.getDate()).padStart(2, "0");
    return last.d === 0 ? `${week}` : `${week}〜${em}-${ed}`;
  }

  // シェアに出す笛:「〇曜時点」の文(実績がある)ときは、最後の実績の時点までに吹いた分。実績がなければ週の合計
  function shareWhistle(ctx, last) {
    const w = ctx && ctx.w; if (!w || !w.whistle) return null;
    const x = last ? w.whistleAtLast : w.whistle;
    return x && x.count > 0 ? x : null;
  }

  // シェア画像の笛の文。実績があるときは、どの時点までの分かを添える
  function shareWhistleNote(ctx, last) {
    const w = shareWhistle(ctx, last);
    return w ? `笛 +${fmt(w.berryTotal)}(${w.count}回・きのみ分${last ? `・${PKO.DAY_NAMES[last.d]}曜まで` : ""})` : "";
  }
  PKO.shareWhistleNote = shareWhistleNote;   // テスト用

  function buildShareText(ctx) {
    const c = S().cond || PKO.defaultCond();
    const field = (PKO.MODES.find(m => m[0] === c.mode) || [, "ワカクサ本島"])[1];
    const genre = c.genre || "全ジャンル";
    const camp = c.camp ? "キャンチケあり" : "キャンチケなし";
    const rbt = randomBerryText(c);
    const actDays = ctx.w.days.filter(x => x.cum != null);
    const last = actDays[actDays.length - 1];
    const lines = [`🌙 ${field}（${genre}・${camp}${rbt ? " / " + rbt : ""}） ${shareDateRange(ctx.week, last)}`];
    if (last) {
      let diffStr = "";
      if (last.pred != null) {
        const d = last.cum - last.pred;
        const pct = last.pred > 0 ? (d / last.pred * 100).toFixed(1) : "0.0";
        diffStr = `（予測比 ${d >= 0 ? "+" : ""}${fmt(d)} / ${d >= 0 ? "+" : ""}${pct}%）`;
      }
      lines.push(`📊 ${PKO.DAY_NAMES[last.d]}曜時点 累計 ${fmt(last.cum)}${diffStr}`);
    } else if (ctx.w && ctx.w.days && ctx.w.days[6] && ctx.w.days[6].predEnd != null) {
      lines.push(`📈 週間予測 ${fmt(ctx.w.days[6].predEnd)}`);
    } else if (ctx.result && ctx.result.dayTot) {
      lines.push(`📈 週間予測 ${fmt(ctx.result.dayTot.reduce((a, b) => a + b, 0))}`);
    }
    const wsh = shareWhistle(ctx, last);
    if (wsh) lines.push(`📯 笛 +${fmt(wsh.berryTotal)}(${wsh.count}回・きのみ分)`);
    if (ctx.topPokes.length) lines.push(`⭐ 主力：${ctx.topPokes.map(p => memberDetail(p).species).join("・")}`);
    lines.push("#ポケモンスリープ #編成ナビ");
    return lines.join("\n");
  }

  function renderShareCanvas(ctx, homeImg) {
    const W = 1200, H = 675;
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const g = cv.getContext("2d");
    const useShot = !!(homeImg && homeImg.complete && homeImg.naturalWidth > 0);
    // 背景グラデーション
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#0f172a");
    bg.addColorStop(0.55, "#172038");
    bg.addColorStop(1, "#1e1b4b");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    // 装飾の淡い光
    const glow = g.createRadialGradient(980, 120, 20, 980, 120, 380);
    glow.addColorStop(0, "rgba(129, 140, 248, 0.22)");
    glow.addColorStop(1, "rgba(129, 140, 248, 0)");
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H);

    const rrect = (x, y, w, h, r) => {
      g.beginPath();
      g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    };

    const c = S().cond || PKO.defaultCond();
    const field = (PKO.MODES.find(m => m[0] === c.mode) || [, "ワカクサ本島"])[1];
    const genre = c.genre || "全ジャンル";
    const camp = c.camp ? "キャンチケあり" : "キャンチケなし";
    const font = '"Hiragino Sans","Yu Gothic UI","Meiryo","Apple Color Emoji","Segoe UI Emoji",sans-serif';

    const lx = 34;
    const shotW = 312, shotGap = 24;
    const mainW = useShot ? (W - lx - shotW - shotGap - 34) : (W - lx * 2);

    if (useShot) {
      // 右端にホーム画面スクショを合成(端末の縦横比に合わせて上の時計と下メニューを自動トリミング、左右は切らない)
      const aspect = homeImg.naturalHeight / Math.max(1, homeImg.naturalWidth);
      const topRatio = aspect >= 1.9 ? 0.058 : 0.038;
      const botRatio = 0.112;
      const topCut = Math.round(homeImg.naturalHeight * topRatio);
      const botCut = Math.round(homeImg.naturalHeight * botRatio);
      const srcH = Math.max(1, homeImg.naturalHeight - topCut - botCut);
      const srcW = homeImg.naturalWidth;
      const sw = shotW;
      const sh = Math.min(594, Math.round(sw * (srcH / srcW)));
      const sx = W - 34 - sw;
      const sy = Math.round((H - sh) / 2);
      g.save();
      rrect(sx, sy, sw, sh, 22);
      g.clip();
      const scale = Math.max(sw / srcW, sh / srcH);
      const dw = srcW * scale, dh = srcH * scale;
      g.drawImage(homeImg, 0, topCut, srcW, srcH, sx + (sw - dw) / 2, sy + (sh - dh) / 2, dw, dh);
      g.restore();
      rrect(sx, sy, sw, sh, 22);
      g.strokeStyle = "rgba(255, 255, 255, 0.22)";
      g.lineWidth = 2.5;
      g.stroke();
    }

    // ヘッダ(左〜中央の上)
    g.fillStyle = "#f8fafc";
    g.font = `800 ${useShot ? 30 : 34}px ${font}`;
    const titleStr = `${field}  ·  ${genre}`;
    g.fillText(titleStr, lx, 68);
    const campX = lx + g.measureText(titleStr).width + 14;
    g.font = `800 16px ${font}`;
    const campW = g.measureText(camp).width + 20;
    rrect(campX, 44, campW, 30, 15);
    g.fillStyle = c.camp ? "rgba(245, 158, 11, 0.28)" : "rgba(148, 163, 184, 0.22)";
    g.fill();
    g.fillStyle = c.camp ? "#fcd34d" : "#cbd5e1";
    g.fillText(camp, campX + 10, 64);

    const actDays = ctx.w.days.filter(x => x.cum != null);
    const last = actDays[actDays.length - 1];
    g.fillStyle = "#94a3b8";
    g.font = `600 17px ${font}`;
    const rbt = randomBerryText(c);
    const wNote = shareWhistleNote(ctx, last);
    const subParts = [shareDateRange(ctx.week, last), rbt, wNote].filter(Boolean);
    g.fillText(subParts.join("   "), lx + 2, 100);

    const gap = 18;
    const memW = useShot ? Math.round(mainW * 0.50) : 520;
    const chW = mainW - memW - gap;
    const cardY = 122, cardH = 506;
    const rx = lx;

    // 左カード: KPI + 主力メンバー(種族名・Lv・食材絵文字・強みバッジ)
    rrect(rx, cardY, memW, cardH, 20);
    g.fillStyle = "rgba(30, 41, 59, 0.80)";
    g.fill();
    g.strokeStyle = "rgba(148, 163, 184, 0.22)";
    g.lineWidth = 2;
    g.stroke();

    g.fillStyle = "#94a3b8";
    g.font = `700 17px ${font}`;
    g.fillText(last ? `実績累計（${PKO.DAY_NAMES[last.d]}曜まで）` : "週間予測エナジー", rx + 20, cardY + 38);

    const weekPredEnd = ctx.w && ctx.w.days && ctx.w.days[6] && ctx.w.days[6].predEnd != null ? ctx.w.days[6].predEnd : null;
    const mainVal = last ? last.cum : (weekPredEnd != null ? weekPredEnd : (ctx.result && ctx.result.dayTot ? ctx.result.dayTot.reduce((a, b) => a + b, 0) : 0));
    g.fillStyle = "#ffffff";
    g.font = `800 ${useShot ? 44 : 50}px ${font}`;
    g.fillText(fmt(mainVal), rx + 18, cardY + 90);

    if (last && last.pred != null) {
      const diffV = last.cum - last.pred;
      const pctV = last.pred > 0 ? (diffV / last.pred * 100).toFixed(1) : "0.0";
      const pos = diffV >= 0;
      rrect(rx + 18, cardY + 104, memW - 36, 36, 10);
      g.fillStyle = pos ? "rgba(34, 197, 94, 0.18)" : "rgba(239, 68, 68, 0.2)";
      g.fill();
      g.fillStyle = pos ? "#4ade80" : "#f87171";
      g.font = `800 18px ${font}`;
      g.fillText(`予測比 ${pos ? "+" : ""}${fmt(diffV)} (${pos ? "+" : ""}${pctV}%)`, rx + 30, cardY + 128);
    }

    // 主力メンバー(稼働時間順・時間表記なし・2段構成でバッジ切れなし)
    g.fillStyle = "#cbd5e1";
    g.font = `700 16px ${font}`;
    g.fillText("今週の主力メンバー", rx + 20, cardY + 168);

    ctx.topPokes.slice(0, 5).forEach((p, idx) => {
      const d = memberDetail(p);
      const ry = cardY + 180 + idx * 62;
      rrect(rx + 16, ry, memW - 32, 55, 10);
      g.fillStyle = "rgba(15, 23, 42, 0.58)";
      g.fill();

      const hasB = d.badges.length > 0;
      const topY = hasB ? ry + 23 : ry + 34;
      let curX = rx + 26;
      g.fillStyle = "#f8fafc";
      g.font = `800 16px ${font}`;
      const maxChars = useShot ? 8 : 10;
      const spName = d.species.length > maxChars ? d.species.slice(0, maxChars) + "…" : d.species;
      g.fillText(spName, curX, topY);
      curX += g.measureText(spName).width + 7;

      g.fillStyle = "#94a3b8";
      g.font = `700 14px ${font}`;
      const lvStr = `Lv.${d.lv}`;
      g.fillText(lvStr, curX, topY);
      curX += g.measureText(lvStr).width + 8;

      if (d.ings) {
        g.font = `15px ${font}`;
        g.fillText(d.ings, curX, topY);
      }

      if (hasB) {
        let bx = rx + 26;
        g.font = `700 12.5px ${font}`;
        for (const b of d.badges) {
          const bw = g.measureText(b.text).width + 12;
          if (bx + bw > rx + memW - 22) break;
          rrect(bx, ry + 30, bw, 19, 9);
          g.fillStyle = b.bg;
          g.fill();
          g.fillStyle = b.fg;
          g.fillText(b.text, bx + 6, ry + 44);
          bx += bw + 5;
        }
      }
    });

    // 右カード: プランB 上下2段(上:累計折れ線 / 下:日別内訳積み上げ棒＋日別実績スリム折れ線)。予測がないときは1段折れ線
    const cxCard = rx + memW + gap;
    rrect(cxCard, cardY, chW, cardH, 20);
    g.fillStyle = "rgba(30, 41, 59, 0.80)";
    g.fill();
    g.strokeStyle = "rgba(148, 163, 184, 0.22)";
    g.lineWidth = 2;
    g.stroke();

    const hasShareBd = ctx.w.days.some(x => x.predBreakdown);
    const gx = cxCard + 68, gw = chW - 86;
    const cx = d => gx + (d + 0.5) * (gw / 7);

    if (hasShareBd) {
      // --- 上段：累計（予測 vs 実績） ---
      g.fillStyle = "#e2e8f0";
      g.font = `800 17px ${font}`;
      g.fillText("累計（予測 vs 実績）", cxCard + 18, cardY + 32);
      g.fillStyle = "#4ade80"; g.fillRect(cxCard + chW - 140, cardY + 22, 14, 4);
      g.fillStyle = "#cbd5e1"; g.font = `600 13.5px ${font}`; g.fillText("実績", cxCard + chW - 122, cardY + 30);
      g.fillStyle = "#818cf8"; g.fillRect(cxCard + chW - 76, cardY + 22, 14, 4);
      g.fillStyle = "#cbd5e1"; g.fillText("予測", cxCard + chW - 58, cardY + 30);

      const topY = cardY + 50, topH = 172;
      const vals = [];
      for (const x of ctx.w.days) { if (x.predEnd != null) vals.push(x.predEnd); if (x.cum != null) vals.push(x.cum); }
      const cumScale = niceTicks(Math.max(100000, ...vals) * 1.06, 3);
      const yCum = v => topY + topH - (Math.max(0, v) / cumScale.maxV) * topH;

      cumScale.ticks.forEach((v, idx) => {
        const y = yCum(v);
        g.strokeStyle = idx === 0 ? "rgba(148, 163, 184, 0.45)" : "rgba(148, 163, 184, 0.2)";
        g.lineWidth = 1.2;
        g.setLineDash(idx === 0 ? [] : [4, 4]);
        g.beginPath(); g.moveTo(gx, y); g.lineTo(gx + gw, y); g.stroke();
        g.setLineDash([]);
        g.fillStyle = "#94a3b8"; g.font = `600 13px ${font}`;
        const lbl = shortNum(v);
        g.fillText(lbl, gx - 8 - g.measureText(lbl).width, y + 4);
      });

      const pDays = ctx.w.days.filter(x => x.predEnd != null);
      if (pDays.length >= 2) {
        g.strokeStyle = "#818cf8"; g.lineWidth = 3; g.setLineDash([7, 5]);
        g.beginPath();
        pDays.forEach((x, i) => { if (i === 0) g.moveTo(cx(x.d), yCum(x.predEnd)); else g.lineTo(cx(x.d), yCum(x.predEnd)); });
        g.stroke(); g.setLineDash([]);
      }
      if (actDays.length >= 2) {
        g.strokeStyle = "#4ade80"; g.lineWidth = 4.2; g.lineCap = "round"; g.lineJoin = "round";
        g.beginPath();
        actDays.forEach((x, i) => { if (i === 0) g.moveTo(cx(x.d), yCum(x.cum)); else g.lineTo(cx(x.d), yCum(x.cum)); });
        g.stroke();
      }
      actDays.forEach(x => {
        g.beginPath(); g.arc(cx(x.d), yCum(x.cum), 5.5, 0, Math.PI * 2);
        g.fillStyle = "#4ade80"; g.fill();
        g.strokeStyle = "#0f172a"; g.lineWidth = 2; g.stroke();
      });

      // 区切り線
      const sepY = cardY + 240;
      g.strokeStyle = "rgba(148, 163, 184, 0.22)"; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(cxCard + 16, sepY); g.lineTo(cxCard + chW - 16, sepY); g.stroke();

      // --- 下段：日別内訳＋日別実績スリム折れ線 ---
      g.fillStyle = "#e2e8f0"; g.font = `800 16px ${font}`;
      g.fillText("日別内訳", cxCard + 18, sepY + 26);

      const hasCarryS = ctx.w.days.some(x => x.predBreakdown && x.predBreakdown.carry >= 0.5);
      const hasWhistleS = ctx.w.days.some(x => x.predBreakdown && x.predBreakdown.whistle >= 0.5);
      const actDailyRows = ctx.w.days.filter(x => x.daily != null);
      const activeSegsS = BD_SEGS.filter(([k]) => (k !== "carry" || hasCarryS) && (k !== "whistle" || hasWhistleS));
      let legX = cxCard + 94;
      g.font = `600 12px ${font}`;
      activeSegsS.forEach(([k, l]) => {
        g.fillStyle = BD_COLORS[k]; g.fillRect(legX, sepY + 16, 10, 10);
        g.fillStyle = "#cbd5e1"; g.fillText(l, legX + 13, sepY + 25);
        legX += g.measureText(l).width + 21;
      });
      if (actDailyRows.length && legX + 58 < cxCard + chW - 8) {
        g.strokeStyle = "#f8fafc"; g.lineWidth = 2.2;
        g.beginPath(); g.moveTo(legX, sepY + 21); g.lineTo(legX + 12, sepY + 21); g.stroke();
        g.fillStyle = "#cbd5e1"; g.fillText("実績", legX + 16, sepY + 25);
      }

      const botY = sepY + 42, botH = 166;
      const dVals = [];
      for (const x of ctx.w.days) { if (x.predBreakdown) dVals.push(x.predBreakdown.total); if (x.daily != null) dVals.push(x.daily); }
      const dayScale = niceTicks(Math.max(100000, ...dVals) * 1.08, 3);
      const yDay = v => botY + botH - (Math.max(0, v) / dayScale.maxV) * botH;
      const bw = Math.min(34, (gw / 7) * 0.54);

      dayScale.ticks.forEach((v, idx) => {
        const y = yDay(v);
        g.strokeStyle = idx === 0 ? "rgba(148, 163, 184, 0.45)" : "rgba(148, 163, 184, 0.2)";
        g.lineWidth = 1.2;
        g.setLineDash(idx === 0 ? [] : [4, 4]);
        g.beginPath(); g.moveTo(gx, y); g.lineTo(gx + gw, y); g.stroke();
        g.setLineDash([]);
        g.fillStyle = "#94a3b8"; g.font = `600 13px ${font}`;
        const lbl = shortNum(v);
        g.fillText(lbl, gx - 8 - g.measureText(lbl).width, y + 4);
      });

      ctx.w.days.forEach(x => {
        const bd = x.predBreakdown;
        if (!bd) return;
        const bx = cx(x.d) - bw / 2;
        let acc = 0;
        BD_SEGS.filter(([k]) => (bd[k] || 0) >= 0.5).forEach(([k]) => {
          const v = bd[k], y1 = yDay(acc + v), y0 = yDay(acc);
          acc += v;
          g.fillStyle = BD_COLORS[k];
          g.fillRect(bx, y1, bw, Math.max(1.5, y0 - y1));
        });
      });

      if (actDailyRows.length >= 2) {
        g.strokeStyle = "#0f172a"; g.lineWidth = 5; g.lineCap = "round"; g.lineJoin = "round";
        g.beginPath();
        actDailyRows.forEach((x, i) => { if (i === 0) g.moveTo(cx(x.d), yDay(x.daily)); else g.lineTo(cx(x.d), yDay(x.daily)); });
        g.stroke();
        g.strokeStyle = "#f8fafc"; g.lineWidth = 2.4;
        g.beginPath();
        actDailyRows.forEach((x, i) => { if (i === 0) g.moveTo(cx(x.d), yDay(x.daily)); else g.lineTo(cx(x.d), yDay(x.daily)); });
        g.stroke();
      }
      actDailyRows.forEach(x => {
        const up = x.predBreakdown ? x.daily >= (x.predDailyCmp != null ? x.predDailyCmp : x.predBreakdown.total) : true;
        g.beginPath(); g.arc(cx(x.d), yDay(x.daily), 4.2, 0, Math.PI * 2);
        g.fillStyle = up ? "#34d399" : "#fb7185"; g.fill();
        g.strokeStyle = "#0f172a"; g.lineWidth = 1.6; g.stroke();
      });

      PKO.DAY_NAMES.forEach((dn, d) => {
        g.fillStyle = d === 5 ? "#60a5fa" : d === 6 ? "#f87171" : "#cbd5e1";
        g.font = `700 15px ${font}`;
        g.fillText(dn, cx(d) - g.measureText(dn).width / 2, botY + botH + 22);
        const lb = dayLabel(ctx.w, d);
        if (lb) {
          g.fillStyle = lb.kind === "act" ? "#4ade80" : lb.kind === "cum" ? "rgba(74, 222, 128, 0.65)" : "rgba(148, 163, 184, 0.78)";
          g.font = `${lb.kind === "act" ? "800" : "600"} 12.5px ${font}`;
          g.fillText(lb.text, cx(d) - g.measureText(lb.text).width / 2, botY + botH + 40);
        }
      });
    } else {
      g.fillStyle = "#e2e8f0";
      g.font = `800 19px ${font}`;
      g.fillText("予測 vs 実績（累計）", cxCard + 20, cardY + 38);
      g.fillStyle = "#4ade80"; g.fillRect(cxCard + chW - 145, cardY + 26, 16, 5);
      g.fillStyle = "#cbd5e1"; g.font = `600 15px ${font}`; g.fillText("実績", cxCard + chW - 124, cardY + 35);
      g.fillStyle = "#818cf8"; g.fillRect(cxCard + chW - 78, cardY + 26, 16, 5);
      g.fillStyle = "#cbd5e1"; g.fillText("予測", cxCard + chW - 57, cardY + 35);

      const gy = cardY + 66, gh = 358;
      const vals = [];
      for (const x of ctx.w.days) { if (x.predEnd != null) vals.push(x.predEnd); if (x.cum != null) vals.push(x.cum); }
      const { maxV, ticks } = niceTicks(Math.max(100000, ...vals) * 1.04);
      const cy = v => gy + gh - (Math.max(0, v) / maxV) * gh;
      ticks.forEach((v, idx) => {
        const y = cy(v);
        g.strokeStyle = idx === 0 ? "rgba(148, 163, 184, 0.45)" : "rgba(148, 163, 184, 0.22)";
        g.lineWidth = 1.5;
        g.setLineDash(idx === 0 ? [] : [5, 5]);
        g.beginPath(); g.moveTo(gx, y); g.lineTo(gx + gw, y); g.stroke();
        g.setLineDash([]);
        g.fillStyle = "#94a3b8"; g.font = `600 15px ${font}`;
        const lbl = shortNum(v);
        g.fillText(lbl, gx - 8 - g.measureText(lbl).width, y + 5);
      });
      if (actDays.length >= 2) {
        g.strokeStyle = "#4ade80"; g.lineWidth = 5; g.lineCap = "round"; g.lineJoin = "round";
        g.beginPath();
        actDays.forEach((x, i) => { if (i === 0) g.moveTo(cx(x.d), cy(x.cum)); else g.lineTo(cx(x.d), cy(x.cum)); });
        g.stroke();
      }
      actDays.forEach(x => {
        g.beginPath(); g.arc(cx(x.d), cy(x.cum), 7, 0, Math.PI * 2);
        g.fillStyle = "#4ade80"; g.fill();
        g.strokeStyle = "#0f172a"; g.lineWidth = 2.5; g.stroke();
      });
      PKO.DAY_NAMES.forEach((dn, d) => {
        g.fillStyle = d === 5 ? "#60a5fa" : d === 6 ? "#f87171" : "#cbd5e1";
        g.font = `700 17px ${font}`;
        g.fillText(dn, cx(d) - 8, gy + gh + 26);
        const lb = dayLabel(ctx.w, d);
        if (lb) {
          g.fillStyle = lb.kind === "act" ? "#4ade80" : lb.kind === "cum" ? "rgba(74, 222, 128, 0.65)" : "rgba(148, 163, 184, 0.72)";
          g.font = `${lb.kind === "act" ? "800" : "600"} 13px ${font}`;
          g.fillText(lb.text, cx(d) - g.measureText(lb.text).width / 2, gy + gh + 46);
        }
      });
    }

    // フッター
    g.fillStyle = "#64748b";
    g.font = `600 16px ${font}`;
    g.fillText("編成ナビ for ポケモンスリープ（非公式）", rx, 654);
    return cv;
  }

  async function openShareModal() {
    const dlg = $("shareImgDlg"), wrap = $("shareImgWrap"), optEl = $("shareHomeOpt"), msg = $("shareImgMsg");
    if (!dlg || !wrap || !lastShareCtx) return;
    if (msg) { msg.textContent = ""; msg.className = "msg"; }
    let loadedImg = null;
    if (lastHomeShot && lastHomeShot.file) {
      try { loadedImg = await loadImg(lastHomeShot.file); } catch (e) { loadedImg = null; }
    }
    let curCv = null, curUrl = "";
    const redraw = () => {
      curCv = renderShareCanvas(lastShareCtx, includeHomeShot ? loadedImg : null);
      curUrl = curCv.toDataURL("image/png");
      wrap.innerHTML = `<img src="${curUrl}" alt="今週の実績シェア画像" class="share-img-preview">`;
    };
    redraw();
    if (optEl) {
      if (loadedImg) {
        optEl.classList.remove("hidden");
        optEl.innerHTML = `<label class="share-home-toggle">
          <input type="checkbox" id="chkIncludeHome"${includeHomeShot ? " checked" : ""}>
          <span>読み込んだホーム画面を1枚に合成（時計トリミング済み）</span>
          ${lastHomeShot.url ? `<img src="${lastHomeShot.url}" alt="読み込んだスクショ" class="share-home-thumb">` : ""}
        </label>`;
        const chk = optEl.querySelector("#chkIncludeHome");
        if (chk) chk.addEventListener("change", () => { includeHomeShot = chk.checked; redraw(); });
      } else {
        optEl.classList.add("hidden");
        optEl.innerHTML = "";
      }
    }
    const text = buildShareText(lastShareCtx);
    const fname = `pksl-week-${lastShareCtx.week}.png`;

    const bShare = $("btnShareNative"), bDl = $("btnShareDownload"), bCopy = $("btnShareCopyText");
    if (bShare) bShare.onclick = async () => {
      try {
        const blob = await new Promise(ok => curCv.toBlob(ok, "image/png"));
        const reportFile = new File([blob], fname, { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [reportFile] })) {
          await navigator.share({ files: [reportFile], text, title: "編成ナビ 実績レポート" });
          if (msg) say(msg, "共有シートを開きました", true);
          return;
        }
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
      // 非対応環境(PCブラウザ等): PNG保存＋X投稿画面を開く
      const a = document.createElement("a"); a.href = curUrl; a.download = fname; a.click();
      window.open(`https://x.com/intent/tweet?text=${encodeURIComponent(text)}`, "_blank", "noopener");
      if (msg) say(msg, "画像を保存し、Xの投稿画面を開きました（画像を添付して投稿してください）", true);
    };
    if (bDl) bDl.onclick = () => {
      const a = document.createElement("a"); a.href = curUrl; a.download = fname; a.click();
      if (msg) say(msg, "PNG画像を保存しました", true);
    };
    if (bCopy) bCopy.onclick = async () => {
      try { await navigator.clipboard.writeText(text); if (msg) say(msg, "テキストをコピーしました", true); }
      catch (e) { if (msg) say(msg, "コピーできませんでした", false); }
    };
    if (dlg.showModal) dlg.showModal();
  }

  // keepInputs:笛の記録の追加・取り消しと「隠す」の切り替えで描き直すときだけ、入力中の日付・時刻・総エナジーを残す
  function actualHtml(keepInputs) {
    const recs = records(), wake = S().cond;   // 条件(起床・料理の時刻)
    const wLogs = PKO.loadWhistleLogs ? PKO.loadWhistleLogs() : [];
    const weeks = PKO.weeksOf(recs, wake, wLogs);
    const curWeek = PKO.weekKey(PKO.weekStartOf(new Date()));
    if (!weekSel || (!weeks.includes(weekSel) && weekSel !== curWeek)) weekSel = weeks.find(k => k <= curWeek) || curWeek;   // 最初に開く週は今週まで(未来の日付の記録で、先の週が開かないように)
    const planRes = S().result && S().result.result;
    const rbRes = S().rebuild && S().rebuild.result;
    const hasRb = !!(rbRes && rbRes.rebuild);
    const activeSrc = hasRb ? (predSource === "plan" ? "plan" : "rebuild") : "plan";
    const result = activeSrc === "rebuild" ? PKO.combinedPrediction(planRes, rbRes, wake) : planRes;
    const w = PKO.actualWeek(recs, wake, weekSel, result, wLogs);
    const placements = PKO.recordPlacements(recs, wake);
    const diff = (a, b) => a == null || b == null ? "" : `<span class="${a >= b ? "pos" : "neg"}">${a >= b ? "+" : ""}${fmt(a - b)}</span>`;
    const rbStartDay = activeSrc === "rebuild" && hasRb ? Math.floor(rbRes.rebuild.startMeal / 3) : null;
    const rbNote = hasRb ? `${PKO.DAY_NAMES[Math.floor(rbRes.rebuild.startMeal / 3)]}曜${PKO.MEAL_NAMES[rbRes.rebuild.startMeal % 3]}ごはんから立て直し` : "";
    const srcRes = (activeSrc === "rebuild" && rbRes) ? rbRes : planRes;
    const topPokes = srcRes && Array.isArray(srcRes.pokes) ? srcRes.pokes.filter(p => p.hours > 0).sort((a, b) => b.hours - a.hours).slice(0, 5) : [];
    lastShareCtx = { week: weekSel, w, result, rbStartDay, topPokes, srcLabel: activeSrc === "rebuild" ? `立て直し反映(${rbNote})` : "週はじめの予定" };
    const wInfo = w.whistle && w.whistle.count > 0 ? w.whistle : null;
    const fmtMem = m => esc(PKO.formatPokeName ? PKO.formatPokeName(m) : (m.label || m.name || ""));
    const whistleBadgeHtml = wInfo
      ? `<div class="act-whistle-badge" role="note"><span>笛 <b>+${fmt(wInfo.berryTotal)}</b>（${wInfo.count}回・きのみ分）</span></div>`
      : "";
    const whistleListHtml = wInfo
      ? `<details class="fold act-whistle-fold"${wlogOpen ? " open" : ""}><summary>笛の記録(${wInfo.logs.length}件・計${wInfo.count}回)</summary><div class="inner">${wInfo.logs.slice().reverse().map(lg => {
          const mems = (lg.members || []).map(fmtMem).join("・");
          const dtStr = String(lg.at || "").replace("T", " ");
          return `<div class="wlog-row">
            <div class="wlog-main">
              <div class="wlog-top"><span class="wlog-dt">${esc(dtStr)}</span><b>+${fmt(lg.berryTotal)}</b><span class="pill pill-accent">${lg.count}回</span></div>
              <div class="note wlog-sub">${lg.field ? `${esc(lg.field)} · ` : ""}${mems}</div>
            </div>
            <button type="button" class="btn danger wlog-del-btn" data-wlogdel="${esc(lg.id)}" aria-label="${esc(dtStr)}の笛${lg.count}回の記録を取り消す">取り消す</button>
          </div>`;
        }).join("")}</div></details>`
      : "";

    let h = `<div class="panel">
      <div class="rlvhead">
        <h2>実績を記録</h2>
        <label class="btn primary small act-cam-btn" title="ホーム画面のスクショを読む"><input type="file" id="homeFile" accept="image/*" multiple class="visually-hidden" aria-label="ホーム画面のスクショから総エナジーを読む"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg><span>スクショを読む</span></label>
      </div>
      <div class="act-tip">💡 <b>翌朝の朝ごはん前</b>に記録するのがおすすめ！朝ごはん前の記録は自動で「前日1日分」として集計されます（日曜日は<b>日曜日の夜</b>に記録）。</div>
      <div class="msg" id="homeMsg"></div>
      ${justRecorded ? `<div class="act-post-cta"><span>✨ 記録しました！このまま朝のポストを作りますか？</span><button type="button" class="btn primary small btn-x" id="btnAfterRecShare">${X_SVG}<span>で共有</span></button></div>` : ""}
      ${homes.map((x, i) => `<div class="scan-home ${x.total == null || !x.time || x.unsure ? "low" : ""}">${crop(x.crop)}${x.error ? `<p class="msg ng">${esc(x.error)}</p>` : ""}
        <div class="grid2"><label class="field"><span>日付</span><input type="date" data-home="date" data-i="${i}" value="${esc(x.date)}"></label><label class="field"><span>時刻${x.time ? (x.timeFrom ? `(${esc(x.timeFrom)}から)` : "") : " ⚠"}</span><input type="time" data-home="time" data-i="${i}" value="${esc(x.time || "")}"></label></div>
        ${prevBoxHtml(`data-home="prev" data-i="${i}"`, `data-homenote="${i}"`, !!x.prev, x.date, x.time)}
        <label class="field"><span>総エナジー${x.total == null || x.unsure ? " ⚠" : ""}</span><input type="text" data-home="total" data-comma="1" data-i="${i}" value="${x.total != null ? esc(fmtInput(x.total)) : ""}" inputmode="numeric"></label>
        <div class="btnrow"><button type="button" class="btn primary small btn-x" data-homeaddpost="${i}">${X_SVG}<span>記録して共有</span></button><button type="button" class="btn small" data-homeadd="${i}">記録のみ</button><button type="button" class="btn small" data-homedrop="${i}">消す</button></div></div>`).join("")}
      ${homes.length ? "" : `<div class="act-quick">
        <div class="grid2"><label class="field"><span>日付</span><input type="date" id="manDate" value="${today()}"></label><label class="field"><span>時刻</span><input type="time" id="manTime" value="${nowHM()}"></label></div>
        ${prevBoxHtml('id="manPrev"', 'id="manPrevNote"', false, today(), nowHM())}
        <div class="act-quick-row">
          <input type="text" id="manTotal" data-comma="1" placeholder="ホーム画面の総エナジー" inputmode="numeric">
          <button type="button" class="btn primary" id="manAdd">記録する</button>
        </div>
      </div>`}
    </div>
    <div class="panel">
      <div class="rlvhead">
        <h2>予測と実績</h2>
        <select id="weekSel" class="act-week-sel" aria-label="週を選ぶ">${[...new Set([curWeek, ...weeks])].map(k => opt(k, k + "〜" + (k === curWeek ? " (今週)" : ""), weekSel)).join("")}</select>
      </div>
      ${hasRb ? `<div class="act-pred-sw" role="tablist" aria-label="予測の基準">
        <button type="button" class="act-sw-btn${activeSrc === "rebuild" ? " active" : ""}" data-predsrc="rebuild">立て直し後（最新）</button>
        <button type="button" class="act-sw-btn${activeSrc === "plan" ? " active" : ""}" data-predsrc="plan">週はじめの予定</button>
      </div><p class="note" style="margin:6px 0 8px;">${activeSrc === "rebuild" ? `立て直し(${esc(rbNote)})から先を新しい予測で塗り替えています。` : "週はじめに計算した予定と比べています。"}</p>` : ""}
      ${result ? "" : '<p class="note">最適化の結果がないため、予測は出せません。</p>'}
      ${whistleBadgeHtml}
      ${(() => {
        const lastActD = w.days.filter(x => x.cum != null).slice(-1)[0];
        const selDay = actSelDay != null ? actSelDay : (lastActD ? lastActD.d : 0);
        return actualChartSvg(w, selDay);
      })()}
      <div class="btnrow act-share-row">
        <button type="button" class="btn primary btn-x" id="btnActShareImg">${X_SVG}<span>で共有 / PNG保存</span></button>
      </div>
      <div class="msg" id="actShareMsg"></div>
      <div class="act-pred-sw act-tbl-sw" role="tablist" aria-label="表の表示切替">
        <button type="button" class="act-sw-btn${actTableMode === "cum" ? " active" : ""}" data-tblmode="cum" role="tab" aria-selected="${actTableMode === "cum"}">累計</button>
        <button type="button" class="act-sw-btn${actTableMode === "dailySum" ? " active" : ""}" data-tblmode="dailySum" role="tab" aria-selected="${actTableMode === "dailySum"}">日別＋計</button>
      </div>
      <div class="tablewrap"><table class="ing act-table">${(() => {
        const diffK = (a, b) => a == null || b == null ? "–" : `<span class="${a >= b ? "pos" : "neg"}">${a >= b ? "+" : ""}${fmtK(a - b)}</span>`;
        if (actTableMode === "dailySum") {
          const lastActX = w.days.filter(x => x.cum != null).slice(-1)[0];
          const rowsHtml = w.days.map(x => {
            const full = predDailyAt(w, x.d);
            const part = x.daily != null && x.partialDay && x.predDailyCmp != null;   // 途中までの記録の日は、記録の時刻までの予測で比べる
            const p = part ? x.predDailyCmp : full;
            return `<tr><td class="act-day">${PKO.DAY_NAMES[x.d]}</td><td>${p != null ? fmtK(p) : "–"}${part ? "<sup>*</sup>" : ""}</td><td>${x.daily != null ? fmtK(x.daily) : "–"}</td><td>${diffK(x.daily, p)}</td></tr>`;
          }).join("");
          const footHtml = `<tr class="act-sum-row"><td class="act-day">計${lastActX ? `<small>(${PKO.DAY_NAMES[lastActX.d]}まで)</small>` : ""}</td><td>${lastActX && lastActX.pred != null ? fmtK(lastActX.pred) : "–"}</td><td>${lastActX ? fmtK(lastActX.cum) : "–"}</td><td>${lastActX && lastActX.pred != null ? diffK(lastActX.cum, lastActX.pred) : "–"}</td></tr>`;
          return `<thead><tr><th>曜</th><th>日別予測</th><th>日別実績</th><th>日別の差</th></tr></thead><tbody>${rowsHtml}${footHtml}</tbody>`;
        }
        const rowsHtml = w.days.map(x => {
          const p = x.pred != null ? x.pred : x.predEnd;
          return `<tr><td class="act-day">${PKO.DAY_NAMES[x.d]}</td><td>${p != null ? fmtK(p) : "–"}</td><td>${x.cum != null ? fmtK(x.cum) : "–"}</td><td>${diffK(x.cum, x.pred)}</td></tr>`;
        }).join("");
        return `<thead><tr><th>曜</th><th>累計予測</th><th>累計実績</th><th>累計の差</th></tr></thead><tbody>${rowsHtml}</tbody>`;
      })()}</table></div>
      ${actTableMode === "dailySum" && w.days.some(x => x.daily != null && x.partialDay) ? '<p class="note">* 途中までの記録の日は、記録の時刻までの予測です。計は最後の記録の時刻までです。</p>' : ""}
      <p class="note">予測は最適化の結果から出した目安です(きのみ・スキルはその日の分を24時間に均等に、料理は条件タブの料理の時刻に足しています)。</p>
      ${whistleListHtml}
      <details class="fold"${editRecId ? " open" : ""}><summary>記録の一覧(${recs.length})</summary><div class="inner">${recs.slice().reverse().map(r => {
        if (editRecId === r.id) {
          const [edDate, edTime] = String(r.at || "").split("T");
          return `<div class="rec-edit-box">
            <div class="grid2"><label class="field"><span>日付</span><input type="date" id="edRecDate" value="${esc(edDate || today())}"></label><label class="field"><span>時刻</span><input type="time" id="edRecTime" value="${esc((edTime || "").slice(0, 5) || nowHM())}"></label></div>
            ${prevBoxHtml('id="edRecPrev"', 'id="edRecPrevNote"', r.forPrevDay === true, edDate || today(), (edTime || "").slice(0, 5) || nowHM())}
            <div class="act-quick-row"><input type="text" id="edRecTotal" data-comma="1" value="${esc(fmtInput(r.total))}" inputmode="numeric"><button type="button" class="btn primary small" data-recsave="${esc(r.id)}">保存</button><button type="button" class="btn small" id="edRecCancel">やめる</button></div>
          </div>`;
        }
        const pl = placements.get(r.id);
        const dayLabel = pl && !pl.beforeFirstMeal ? `${PKO.DAY_NAMES[pl.d]}曜の${r.forPrevDay === true && pl.full ? "1日分" : "分"}` : "どの曜日にも入りません";
        const fmtAt = at => String(at).slice(5, 10).replace(/^0/, "").replace("-0", "-").replace("-", "/") + " " + String(at).slice(11, 16);
        const unused = pl && !pl.used ? (pl.winner ? `使われていません(${PKO.DAY_NAMES[pl.d]}曜は ${fmtAt(pl.winner.at)} の記録を使用)` : "使われていません(月曜4:00〜朝ごはんの前は新しい週のはじめ)") : "";
        return `<div class="kv"><span>${esc(String(r.at).replace("T", " "))}<small class="rec-dow${unused ? " rec-unused" : ""}">${esc(dayLabel)}${unused ? ` · ${esc(unused)}` : ""}</small></span><b>${fmt(r.total)} <button type="button" class="btn small" data-recedit="${esc(r.id)}">編集</button> <button type="button" class="btn small danger" data-recdel="${esc(r.id)}">削除</button></b></div>`;
      }).join("") || '<p class="note">まだ記録がありません。</p>'}</div></details>
    </div>`;
    // 描き直しで、入力中の日付・時刻・総エナジーを消さない
    const keep = {}, keepHome = [], keepChk = {};
    if (keepInputs === true) {
      ["manDate", "manTime", "manTotal", "edRecDate", "edRecTime", "edRecTotal"].forEach(id => { const el = $(id); if (el) keep[id] = el.value; });
      // 読み取った記録の候補の日付・時刻・総エナジー(まだ確定していない入力)も残す
      ["manPrev", "edRecPrev"].forEach(id => { const el = $(id); if (el) keepChk[id] = el.checked; });
      $("actualHost").querySelectorAll("[data-home]").forEach(el => keepHome.push([el.dataset.home, el.dataset.i, el.value]));
    }
    $("actualHost").innerHTML = h;
    Object.keys(keep).forEach(id => { const el = $(id); if (el && keep[id] !== "") el.value = keep[id]; });
    keepHome.forEach(([k, i, v]) => { if (k === "prev") return; const el = $("actualHost").querySelector(`[data-home="${k}"][data-i="${i}"]`); if (el && v !== "") el.value = v; });
    Object.keys(keepChk).forEach(id => { const el = $(id); if (el && !el.disabled) el.checked = keepChk[id]; });
    refreshPrev($("manPrev"), $("manPrevNote"), $("manDate"), $("manTime"));
    refreshPrev($("edRecPrev"), $("edRecPrevNote"), $("edRecDate"), $("edRecTime"));
  }
  function addRecord(date, time, total, prev) {
    if (!date || !time || !Number.isFinite(total) || total < 0) return "日付・時刻・総エナジーを入れてください";
    if (prev && prevBlockedOf(date, time)) return "月曜4:00からは新しい週なので、前の日の分にはできません";
    const a = records();
    a.push(Object.assign({ id: PKS.newSavedId(), at: `${date}T${time}`, total: Math.round(total) }, prev ? { forPrevDay: true } : {}));
    saveRecords(a);
    weekSel = PKO.dayOfRecord(`${date}T${time}`, S().cond, !!prev).week;
    return null;
  }
  function initActual() {
    const host = $("actualHost");
    actualHtml();
    const sDlg = $("shareImgDlg");
    if (sDlg) sDlg.addEventListener("click", ev => { if (ev.target === sDlg) sDlg.close(); });
    host.addEventListener("input", ev => {
      const t = ev.target;
      if (!t || !t.dataset || !t.dataset.comma) return;
      const pos = t.selectionStart || 0;
      const digitsBefore = t.value.slice(0, pos).replace(/[^\d]/g, "").length;
      const formatted = fmtInput(t.value);
      if (t.value !== formatted) {
        t.value = formatted;
        let seen = 0, nextPos = formatted.length;
        for (let i = 0; i < formatted.length; i++) {
          if (/\d/.test(formatted[i])) seen++;
          if (seen >= digitsBefore) { nextPos = i + 1; break; }
        }
        if (digitsBefore === 0) nextPos = 0;
        try { t.setSelectionRange(nextPos, nextPos); } catch (e) {}
      }
      if (t.dataset.home === "total") {
        const x = homes[Number(t.dataset.i)];
        const n = parseNum(t.value);
        if (x) x.total = Number.isFinite(n) ? n : null;
      }
    });
    // 日付・時刻・「前の日の1日分」を変えるたびに、何曜日の分になるかをその場で出す
    const onPrevInput = ev => {
      const t = ev.target;
      if (!t) return;
      if (t.id === "manDate" || t.id === "manTime" || t.id === "manPrev") refreshPrev($("manPrev"), $("manPrevNote"), $("manDate"), $("manTime"));
      else if (t.id === "edRecDate" || t.id === "edRecTime" || t.id === "edRecPrev") refreshPrev($("edRecPrev"), $("edRecPrevNote"), $("edRecDate"), $("edRecTime"));
      else if (t.dataset && (t.dataset.home === "date" || t.dataset.home === "time" || t.dataset.home === "prev")) {
        const i = t.dataset.i, q = k => host.querySelector(`[data-home="${k}"][data-i="${i}"]`);
        refreshPrev(q("prev"), host.querySelector(`[data-homenote="${i}"]`), q("date"), q("time"));
        if (homes[Number(i)] && q("prev")) homes[Number(i)].prev = q("prev").checked;
      }
    };
    host.addEventListener("input", onPrevInput);
    host.addEventListener("change", onPrevInput);
    host.addEventListener("change", async ev => {
      const t = ev.target;
      if (t.id === "homeFile") {
        const fs = pickFiles(ev);
        if (!fs.length) return;
        const res = await readAll(fs, $("homeMsg"), img => Screens.readHomeScreen(img));
        // 日付はファイル名(Android の「Screenshot_20261202-103241」など)にあればそれ、なければ取り込んだ日。
        // 時刻は画面のステータスバー(iPhone)、写っていなければファイル名(Android)
        homes = res.map((r, idx) => { const fn = Screens.timeFromName(r.fileName); const f = fs[idx] || null; return { crop: r.crop || "", file: f, previewUrl: f ? URL.createObjectURL(f) : "", date: fn ? fn.date : today(), time: r.clock || (fn ? fn.time : ""), timeFrom: r.clock ? "" : fn ? "ファイル名" : "", total: r.total ?? null, unsure: r.total != null && r.totalSure === false, error: r.error || "" }; });
        justRecorded = false;
        actualHtml();
        say($("homeMsg"), "読み取りました。確かめて「記録してXでシェア」または「記録のみ」を押してください", true);
      } else if (t.dataset.home) {
        const x = homes[Number(t.dataset.i)];
        if (t.dataset.home === "total") { const n = parseNum(t.value); x.total = Number.isFinite(n) ? n : null; }
        else if (t.dataset.home === "prev") x.prev = t.checked;
        else x[t.dataset.home] = t.value;
      } else if (t.id === "weekSel") { weekSel = t.value; actualHtml(); }
    });
    host.addEventListener("click", async ev => {
      const t = ev.target.closest("button") || ev.target;
      const pbtn = t.closest("[data-predsrc]");
      if (pbtn) { predSource = pbtn.dataset.predsrc; actualHtml(true); return; }
      const tbtn = t.closest("[data-tblmode]");
      if (tbtn) { actTableMode = tbtn.dataset.tblmode; actualHtml(true); return; }
      const dHit = ev.target.closest("[data-actday]");
      if (dHit) { actSelDay = Number(dHit.dataset.actday); actualHtml(true); return; }
      if (t.id === "btnActShareImg" || t.id === "btnAfterRecShare") { justRecorded = false; openShareModal(); return; }
      if (t.id === "btnActCopyTxt" && lastShareCtx) {
        try { await navigator.clipboard.writeText(buildShareText(lastShareCtx)); say($("actShareMsg"), "実績テキストをコピーしました", true); }
        catch (e) { say($("actShareMsg"), "コピーできませんでした", false); }
        return;
      }
      if (t.dataset.homeadd !== undefined || t.dataset.homeaddpost !== undefined) {
        const openPost = t.dataset.homeaddpost !== undefined;
        const i = Number(openPost ? t.dataset.homeaddpost : t.dataset.homeadd), x = homes[i];
        const err = addRecord(x.date, x.time, Number(x.total), !!x.prev);
        if (err) { say($("homeMsg"), err, false); return; }
        if (x.file) {
          if (lastHomeShot && lastHomeShot.url && lastHomeShot.url !== x.previewUrl) { try { URL.revokeObjectURL(lastHomeShot.url); } catch (e) {} }
          lastHomeShot = { file: x.file, url: x.previewUrl || "" };
        }
        homes.splice(i, 1);
        justRecorded = !openPost;
        actualHtml();
        say($("homeMsg"), "記録しました", true);
        if (openPost) openShareModal();
      } else if (t.dataset.homedrop !== undefined) { homes.splice(Number(t.dataset.homedrop), 1); actualHtml(); }
      else if (t.id === "manAdd") {
        const err = addRecord($("manDate").value, $("manTime").value, parseNum($("manTotal").value), !!($("manPrev") && $("manPrev").checked));
        if (err) { say($("homeMsg"), err, false); return; }
        justRecorded = true;
        actualHtml(); say($("homeMsg"), "記録しました", true);
      } else if (t.dataset.recedit) {
        editRecId = t.dataset.recedit;
        actualHtml();
      } else if (t.id === "edRecCancel") {
        editRecId = null;
        actualHtml();
      } else if (t.dataset.recsave) {
        const d = $("edRecDate").value, tm = $("edRecTime").value, tot = parseNum($("edRecTotal").value);
        if (!d || !tm || !Number.isFinite(tot) || tot < 0) { say($("homeMsg"), "日付・時刻・総エナジーを正しく入れてください", false); return; }
        const prev = !!($("edRecPrev") && $("edRecPrev").checked);
        if (prev && prevBlockedOf(d, tm)) { say($("homeMsg"), "月曜4:00からは新しい週なので、前の日の分にはできません", false); return; }
        const a = records().map(r => r.id === t.dataset.recsave ? Object.assign({ id: r.id, at: `${d}T${tm}`, total: Math.round(tot) }, prev ? { forPrevDay: true } : {}) : r);
        saveRecords(a);
        weekSel = PKO.dayOfRecord(`${d}T${tm}`, S().cond, prev).week;
        editRecId = null;
        actualHtml();
        say($("homeMsg"), "記録を更新しました", true);
      } else if (t.dataset.recdel) {
        if (!confirm("この記録を削除します。よろしいですか?")) return;
        if (editRecId === t.dataset.recdel) editRecId = null;
        saveRecords(records().filter(r => r.id !== t.dataset.recdel)); actualHtml();
      } else if (t.dataset.wlogdel) {
        if (!confirm("この笛の記録を取り消します。よろしいですか?")) return;
        const rm = PKO.removeWhistleLog(t.dataset.wlogdel);
        PKO.emit("whistleLog");   // 下の PKO.on("whistleLog") が、入力中の値を残して描き直す
        const m = $("actShareMsg"); if (m) say(m, rm && rm.ok ? "笛の記録を取り消しました" : "笛の記録を取り消せませんでした(保存できませんでした)", !!(rm && rm.ok));
      }
    });
    PKO.on("result", actualHtml);
    PKO.on("rebuild", actualHtml);
    PKO.on("cond", actualHtml);
    host.addEventListener("toggle", ev => { if (ev.target && ev.target.classList && ev.target.classList.contains("act-whistle-fold")) wlogOpen = ev.target.open; }, true);
    PKO.on("whistleLog", () => actualHtml(true));
    PKO.on("maskSpecies", () => actualHtml(true));
  }

  PKO.initActual = initActual;   // テスト用
  PKO.initScan = function () { initBag(); initRec(); initActual(); };
})();

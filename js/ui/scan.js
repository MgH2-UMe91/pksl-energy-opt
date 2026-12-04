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
  let bag = null;   // { stock:{名前:個数}, seen:Set, cells:[{crop, ing, count, score}], unknown:[...], cutCount, conflicts }
  function bagHtml() {
    const host = $("scanBagHost");
    let h = `<div class="panel"><h2>食材の画面から備蓄を読む</h2>
      <p class="note">バッグ → 食材 の画面のスクショを選びます(上とスクロール後の2枚など)。食材名でまとめ、写っていない食材は0個とします。名前と個数の両方が写っているマスだけ使います。</p>
      <input type="file" id="bagFile" accept="image/*" multiple>
      <details class="fold" style="margin-top:6px;"><summary>文字で入力する</summary><div class="inner"><textarea id="bagText" placeholder="1行に「食材名 個数」(例:とくせんリンゴ 68)"></textarea><button type="button" class="btn small" id="bagTextGo">この文字を読み込む</button></div></details>
      <div class="msg" id="bagMsg"></div>`;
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
    el.textContent = `合計 ${s} 個` + (s > PKO.STOCK_MAX ? `(元ツールの上限 ${PKO.STOCK_MAX}個を超えています)` : "");
    el.style.color = s > PKO.STOCK_MAX ? "var(--ng)" : "";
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
    say($("bagMsg"), found ? `${found}マスを見つけ、${m.seen.length}種類の食材を読み取りました${errs ? `(読めなかった画像 ${errs}枚)` : ""}。確かめてから反映してください` : "食材のマスが見つかりませんでした。バッグ → 食材 の画面か確かめてください(文字で入力することもできます)", found > 0);
  }
  function initBag() {
    bagHtml();
    $("scanBagHost").addEventListener("change", async ev => {
      const t = ev.target;
      if (t.id === "bagFile") { const fs = pickFiles(ev); if (fs.length) setBag(await readAll(fs, $("bagMsg"), img => Screens.readBagScreen(img, ING_NAMES))); }
      else if (t.dataset.bag) { bag.stock[t.dataset.bag] = Math.max(0, Math.floor(Number(t.value) || 0)); updateBagSum(); }
      else if (t.dataset.bagu !== undefined || t.dataset.bagun !== undefined) {
        const i = Number(t.dataset.bagu ?? t.dataset.bagun), u = bag.unknown[i];
        if (t.dataset.bagu !== undefined) u.assign = t.value; else u.count = Number(t.value);
        if (u.assign && u.count != null) { bag.stock[u.assign] = u.count; bag.seen.add(u.assign); bagHtml(); }
      }
    });
    $("scanBagHost").addEventListener("click", async ev => {
      if (ev.target.id === "bagTextGo") {
        await PKO.loadOcr();
        const r = Screens.parseText($("bagText").value, ING_NAMES, RECIPES.map(x => x.jp));
        const items = Object.entries(r.stock).map(([ing, count]) => ({ ing, count, score: 1 }));
        setBag([{ items, found: items.length }]);
        if (r.bad.length) say($("bagMsg"), `読めなかった行:${r.bad.join(" / ")}`, false);
      } else if (ev.target.id === "bagApply") {
        S().stock = Object.assign({}, bag.stock);
        S().cond.stockInput = "manual";
        PKO.saveStock(); PKO.saveCond();
        bag = null; bagHtml();
        say($("bagMsg"), "備蓄に反映しました(備蓄の入れ方を「手動」にしました)", true);
        PKO.emit("condRerender");
      } else if (ev.target.id === "bagClear") { bag = null; bagHtml(); }
    });
  }

  /* ================= 料理一覧 → レシピLv・なべ容量 ================= */
  let rec = null;   // { rows:[{recipe, lv, sure, how, crop, energy, check}], unknown:[], cutCount, pot, genre, total, conflicts }
  function recHtml() {
    const host = $("scanRecipeHost");
    let h = `<div class="panel"><h2 class="withinfo">料理一覧のスクショからレシピLvを読む<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="recInfo">i</button></h2>
      <div class="infotip hidden" id="recInfo" role="note">テント横の鍋から→ レシピ(カレー・シチュー/サラダ/デザート・ドリンク)の画面を読み込むと料理名でまとめます。レベルの読み間違いがないか確認してください。</div>
      <input type="file" id="recFile" accept="image/*" multiple>
      <details class="fold" style="margin-top:6px;"><summary>文字で入力する</summary><div class="inner"><textarea id="recText" placeholder="1行に「料理名 レベル」(例:とくせんリンゴカレー 68)"></textarea><button type="button" class="btn small" id="recTextGo">この文字を読み込む</button></div></details>
      <div class="msg" id="recMsg"></div>`;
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
    say($("recMsg"), rows.length ? `${rows.length}品のレベルを読み取りました。確かめてから反映してください` : "料理カードが見つかりませんでした。料理一覧の画面か確かめてください(文字で入力することもできます)", rows.length > 0 || found > 0);
  }
  function initRec() {
    recHtml();
    $("scanRecipeHost").addEventListener("change", async ev => {
      const t = ev.target;
      if (t.id === "recFile") { const fs = pickFiles(ev); if (fs.length) setRec(await readAll(fs, $("recMsg"), img => Screens.readRecipeScreen(img, RECIPES, ENERGY.recipeLevelBonusPercent))); }
      else if (t.dataset.recl !== undefined) { const r = rec.rows[Number(t.dataset.recl)]; r.lv = Math.max(1, Math.round(Number(t.value) || 1)); }
      else if (t.dataset.recu !== undefined || t.dataset.recun !== undefined) {
        const i = Number(t.dataset.recu ?? t.dataset.recun), u = rec.unknown[i];
        if (t.dataset.recu !== undefined) u.assign = t.value; else u.lvNum = Number(t.value);
        if (u.assign && u.lvNum) { rec.rows.push({ recipe: u.assign, lv: u.lvNum, sure: true, how: "手で選択", crop: u.crop }); rec.unknown.splice(i, 1); recHtml(); }
      }
    });
    $("scanRecipeHost").addEventListener("click", async ev => {
      if (ev.target.id === "recTextGo") {
        await PKO.loadOcr();
        const r = Screens.parseText($("recText").value, ING_NAMES, RECIPES.map(x => x.jp));
        const items = Object.entries(r.recipes).map(([recipe, lv]) => ({ recipe, lv, hit: { sure: true, how: "文字で入力" } }));
        setRec([{ items, found: items.length }]);
        if (r.bad.length) say($("recMsg"), `読めなかった行:${r.bad.join(" / ")}`, false);
      } else if (ev.target.id === "recApply") {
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
  let homes = [];   // [{ crop, date, time, total, error }]
  let weekSel = null;
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const records = () => { const a = PKO.load("actual", []); return Array.isArray(a) ? a : []; };
  const saveRecords = a => { a.sort((x, y) => String(x.at).localeCompare(String(y.at))); PKO.save("actual", a); };

  function actualHtml() {
    const recs = records(), wake = S().cond;   // 条件(起床・料理の時刻)
    const weeks = PKO.weeksOf(recs, wake);
    const curWeek = PKO.weekKey(PKO.weekStartOf(new Date()));
    if (!weekSel || (!weeks.includes(weekSel) && weekSel !== curWeek)) weekSel = weeks[0] || curWeek;
    const result = S().result && S().result.result;
    const w = PKO.actualWeek(recs, wake, weekSel, result);
    const diff = (a, b) => a == null || b == null ? "" : `<span class="${a >= b ? "pos" : "neg"}">${a >= b ? "+" : ""}${fmt(a - b)}</span>`;
    let h = `<div class="panel"><h2>実績(ホーム画面の総エナジー)</h2>
      <p class="note">ホーム画面(または料理一覧)の上の「総エナジー」と、ステータスバーの時刻を読みます。日付と時刻は、ファイル名に日時があればそれを使い、なければ取り込んだ日にします(Android のスクショは時刻が写らないので、ファイル名の時刻を使います。どちらも直せます)。その日の実績は、翌日の朝ごはん(条件タブの時刻)より前の最後の1枚です。日曜は月曜4:00より前の最後の1枚で〆ます。</p>
      <input type="file" id="homeFile" accept="image/*" multiple>
      <div class="msg" id="homeMsg"></div>
      ${homes.map((x, i) => `<div class="scan-home ${x.total == null || !x.time || x.unsure ? "low" : ""}">${crop(x.crop)}${x.error ? `<p class="msg ng">${esc(x.error)}</p>` : ""}
        <div class="grid2"><label class="field"><span>日付</span><input type="date" data-home="date" data-i="${i}" value="${esc(x.date)}"></label><label class="field"><span>時刻${x.time ? (x.timeFrom ? `(${esc(x.timeFrom)}から)` : "") : " ⚠"}</span><input type="time" data-home="time" data-i="${i}" value="${esc(x.time || "")}"></label></div>
        <label class="field"><span>総エナジー${x.total == null || x.unsure ? " ⚠" : ""}</span><input type="number" data-home="total" data-i="${i}" value="${x.total ?? ""}" inputmode="numeric"></label>
        <div class="btnrow"><button type="button" class="btn primary small" data-homeadd="${i}">記録する</button><button type="button" class="btn small" data-homedrop="${i}">消す</button></div></div>`).join("")}
      <details class="fold"><summary>手で記録する</summary><div class="inner"><div class="grid2"><input type="date" id="manDate" value="${today()}"><input type="time" id="manTime" value="${nowHM()}"></div><input type="number" id="manTotal" placeholder="総エナジー" inputmode="numeric" style="margin-top:6px;"><div class="btnrow"><button type="button" class="btn small" id="manAdd">記録する</button></div></div></details>
      <h3>予測と実績(週)</h3>
      <label class="field"><span>週(月曜4:00から)</span><select id="weekSel">${[...new Set([curWeek, ...weeks])].map(k => opt(k, k + "〜" + (k === curWeek ? "(今週)" : ""), weekSel)).join("")}</select></label>
      ${result ? "" : '<p class="note">最適化の結果がないため、予測は出せません。</p>'}
      <div class="tablewrap"><table class="ing"><thead><tr><th>曜日</th><th>実績(累計)</th><th>その日の分</th><th>予測(同じ時刻)</th><th>差</th><th>予測(1日の終わり)</th></tr></thead><tbody>
      ${w.days.map(x => `<tr><td>${PKO.DAY_NAMES[x.d]}${x.rec ? `<br><small class="note">${esc(String(x.rec.at).slice(5, 16).replace("T", " "))}</small>` : ""}</td><td>${x.cum != null ? fmt(x.cum) : "–"}</td><td>${x.daily != null ? fmt(x.daily) : "–"}</td><td>${x.pred != null ? fmt(x.pred) : "–"}</td><td>${diff(x.cum, x.pred)}</td><td>${x.predEnd != null ? fmt(x.predEnd) : "–"}</td></tr>`).join("")}
      </tbody></table></div>
      <p class="note">予測は最適化の結果から出した目安です(きのみ・スキルはその日の分を24時間に均等に、料理は条件タブの料理の時刻に足しています)。予測は今の結果を使うので、別の週の比較には向きません。</p>
      <details class="fold"><summary>記録の一覧(${recs.length})</summary><div class="inner">${recs.slice().reverse().map(r => `<div class="kv"><span>${esc(String(r.at).replace("T", " "))}</span><b>${fmt(r.total)} <button type="button" class="btn small danger" data-recdel="${esc(r.id)}">削除</button></b></div>`).join("") || '<p class="note">まだ記録がありません。</p>'}</div></details>
    </div>`;
    $("actualHost").innerHTML = h;
  }
  function addRecord(date, time, total) {
    if (!date || !time || !Number.isFinite(total) || total < 0) return "日付・時刻・総エナジーを入れてください";
    const a = records();
    a.push({ id: PKS.newSavedId(), at: `${date}T${time}`, total: Math.round(total) });
    saveRecords(a);
    weekSel = PKO.dayOfRecord(`${date}T${time}`, S().cond).week;
    return null;
  }
  function initActual() {
    const host = $("actualHost");
    actualHtml();
    host.addEventListener("change", async ev => {
      const t = ev.target;
      if (t.id === "homeFile") {
        const fs = pickFiles(ev);
        if (!fs.length) return;
        const res = await readAll(fs, $("homeMsg"), img => Screens.readHomeScreen(img));
        // 日付はファイル名(Android の「Screenshot_20261202-103241」など)にあればそれ、なければ取り込んだ日。
        // 時刻は画面のステータスバー(iPhone)、写っていなければファイル名(Android)
        homes = res.map(r => { const fn = Screens.timeFromName(r.fileName); return { crop: r.crop || "", date: fn ? fn.date : today(), time: r.clock || (fn ? fn.time : ""), timeFrom: r.clock ? "" : fn ? "ファイル名" : "", total: r.total ?? null, unsure: r.total != null && r.totalSure === false, error: r.error || "" }; });
        actualHtml();
        say($("homeMsg"), "読み取りました。日付・時刻・総エナジーを確かめて「記録する」を押してください", true);
      } else if (t.dataset.home) {
        const x = homes[Number(t.dataset.i)];
        x[t.dataset.home] = t.dataset.home === "total" ? (t.value === "" ? null : Number(t.value)) : t.value;
      } else if (t.id === "weekSel") { weekSel = t.value; actualHtml(); }
    });
    host.addEventListener("click", ev => {
      const t = ev.target;
      if (t.dataset.homeadd !== undefined) {
        const i = Number(t.dataset.homeadd), x = homes[i];
        const err = addRecord(x.date, x.time, Number(x.total));
        if (err) { say($("homeMsg"), err, false); return; }
        homes.splice(i, 1); actualHtml(); say($("homeMsg"), "記録しました", true);
      } else if (t.dataset.homedrop !== undefined) { homes.splice(Number(t.dataset.homedrop), 1); actualHtml(); }
      else if (t.id === "manAdd") {
        const err = addRecord($("manDate").value, $("manTime").value, Number($("manTotal").value));
        if (err) { say($("homeMsg"), err, false); return; }
        actualHtml(); say($("homeMsg"), "記録しました", true);
      } else if (t.dataset.recdel) {
        if (!confirm("この記録を削除します。よろしいですか?")) return;
        saveRecords(records().filter(r => r.id !== t.dataset.recdel)); actualHtml();
      }
    });
    PKO.on("result", actualHtml);
    PKO.on("cond", () => { if ($("tab_result").classList.contains("hidden")) actualHtml(); });
  }

  PKO.initScan = function () { initBag(); initRec(); initActual(); };
})();

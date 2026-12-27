/* レシピLv画面:入力と平均 */
(function () {
  "use strict";
  const PKO = window.PKO, S = () => PKO.state, $ = id => document.getElementById(id), esc = s => PKS.esc(s);

  // 入力済みのレベルの単純平均(全体とジャンル別)。recipes: [{ jp, genre }]
  PKO.recipeAverages = function (levels, recipes) {
    const valid = v => v !== "" && v != null && Number.isFinite(Number(v)) && Number(v) >= 1;
    const calc = list => {
      const vals = list.map(r => levels[r.jp]).filter(valid).map(Number);
      return { n: vals.length, total: list.length, avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null, over70: vals.filter(v => v > 70).length };
    };
    const out = { all: calc(recipes) };
    for (const [g] of PKO.GENRES) out[g] = calc(recipes.filter(r => r.genre === g));
    return out;
  };

  function renderAvg() {
    const rl = S().recipeLv, wk = S().cond.genre;
    const a = PKO.recipeAverages(rl.levels, RECIPES);
    const f = x => x.avg == null ? "—" : x.avg.toFixed(1);
    const box = $("rlvAvg");
    if (!box) return;
    box.innerHTML = `<div><span class="note">全体</span><br><b>${f(a.all)}</b> <span class="note">入力済み ${a.all.n}/${a.all.total}</span></div>` +
      PKO.GENRES.map(([g, name]) => `<div class="${wk === g ? "this" : ""}"><span class="note">${esc(name)}${wk === g ? "(今週)" : ""}</span><br><b>${f(a[g])}</b> <span class="note">${a[g].n}/${a[g].total}</span></div>`).join("");
    const over = a.all.over70;
    $("rlvOver").textContent = over ? `Lv71以上が${over}件あります。計算ではLv70として扱います(元ツール v6.10 と同じ)。` : "";
  }

  // レシピごとのレベルは、料理のジャンル(カレー・サラダ・デザート)をタブで切り替えて表示する
  let genreSel = null;
  function currentGenre() {
    if (!genreSel) {
      const ui = PKO.load("ui", {}) || {};
      genreSel = ui.rgenre || S().cond.genre || PKO.GENRES[0][0];
    }
    if (!PKO.GENRES.some(([g]) => g === genreSel)) genreSel = PKO.GENRES[0][0];
    return genreSel;
  }

  // 計算に使うレベル(レシピごとのときは入力、空欄なら一律。1〜70に丸める)と、そのレベルでの料理のエナジー(ゲームの料理カードの表示と同じ式)
  function lvOf(r) {
    const rl = S().recipeLv, u = Math.round(Number(rl.uniform)) || 30;
    const v = rl.mode === "each" && rl.levels[r.jp] != null ? Math.round(Number(rl.levels[r.jp])) : u;
    return Math.min(ENERGY.recipeLevelBonusPercent.length, 70, Math.max(1, Number.isFinite(v) ? v : u));
  }
  PKO.recipeEnergyAt = function (r, lv) { return r.lv0 + Math.round(r.lv0 * ENERGY.recipeLevelBonusPercent[lv - 1] / 100); };
  // ジャンルの中で、エナジーの高い順(同じなら元の並び)
  PKO.sortRecipesByEnergy = function (list, lvFn) {
    return list.map((r, i) => ({ r, i, e: PKO.recipeEnergyAt(r, lvFn(r)) })).sort((a, b) => b.e - a.e || a.i - b.i);
  };
  const energyText = e => `${e.toLocaleString("ja-JP")}`;

  function listHtml(sel) {
    const rl = S().recipeLv;
    return PKO.sortRecipesByEnergy(RECIPES.filter(r => r.genre === sel), lvOf).map(({ r, e }) =>
      `<span>${esc(r.label)}</span><span class="rlvE" data-e="${esc(r.jp)}">${energyText(e)}</span><input type="number" min="1" step="1" inputmode="numeric" data-jp="${esc(r.jp)}" value="${esc(rl.levels[r.jp] ?? "")}" placeholder="${esc(rl.uniform ?? 30)}">`).join("");
  }
  // 並べ直す(レベルの欄で入力中の行が動かないよう、レシピごとの入力では呼ばない)
  function renderList() {
    const el = $("rlvList");
    if (el) el.innerHTML = listHtml(currentGenre());
  }
  // エナジーの数字だけ直す(並びは次に一覧を描くときに直す)
  function refreshEnergy() {
    document.querySelectorAll("#rlvList [data-e]").forEach(el => {
      const r = RECIPES.find(x => x.jp === el.dataset.e);
      if (r) el.textContent = energyText(PKO.recipeEnergyAt(r, lvOf(r)));
    });
  }

  function render() {
    const rl = S().recipeLv, wk = S().cond.genre, sel = currentGenre();
    $("recipeHost").innerHTML = `
    <div class="panel">
      <div class="rlvhead"><h2 class="withinfo">レシピレベル<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="recInfo">i</button></h2>
        <label class="iconbtn rlvadd" title="料理一覧のスクショを読む"><input type="file" id="recFile" accept="image/*" multiple class="visually-hidden" aria-label="料理一覧のスクショからレシピLvを読む"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg><span>料理一覧を読む</span></label></div>
      <div class="infotip hidden" id="recInfo" role="note">料理一覧のスクショからレシピLvを読めます。テント横の鍋から→ レシピ(カレー・シチュー/サラダ/デザート・ドリンク)の画面を読み込むと料理名でまとめます。レベルの読み間違いがないか確認してください。</div>
      <label class="field"><span>計算に使うレベル</span><select id="rlvMode">
        <option value="uniform"${rl.mode !== "each" ? " selected" : ""}>一律(下のレベルを全レシピに使う)</option>
        <option value="each"${rl.mode === "each" ? " selected" : ""}>レシピごと(空欄は一律のレベル)</option></select></label>
      <label class="field"><span>一律のレベル</span><input type="number" id="rlvUniform" min="1" max="70" step="1" value="${esc(rl.uniform ?? 30)}" inputmode="numeric"></label>
      <p class="note">レベルは1以上を入れられます。Lv71以上は、計算ではLv70として扱います(元ツール v6.10 の扱い)。</p>
      <h3>入力済みのレベルの平均</h3>
      <div class="avg" id="rlvAvg"></div>
      <p class="note" id="rlvOver" style="color:var(--warn);"></p>
    </div>
    <div class="panel">
      <h2>レシピごとのレベル</h2>
      <div class="subtabs" role="tablist">${PKO.GENRES.map(([g, name]) => `<button type="button" role="tab" data-rgenre="${esc(g)}" title="${esc(name)}" class="${g === sel ? "active" : ""} ${wk === g ? "this" : ""}" aria-selected="${g === sel}">${esc(g)}${wk === g ? "<small>今週</small>" : ""}</button>`).join("")}</div>
      <div class="rlv" id="rlvList">${listHtml(sel)}</div>
    </div>`;
    renderAvg();
  }

  function onInput(ev) {
    const t = ev.target, rl = S().recipeLv;
    if (t.id === "rlvMode") { rl.mode = t.value === "each" ? "each" : "uniform"; }
    else if (t.id === "rlvUniform") { const n = Math.round(Number(t.value)); if (!Number.isFinite(n) || n < 1) return; rl.uniform = Math.min(70, n); }
    else if (t.dataset.jp) {
      const n = Math.round(Number(t.value));
      if (t.value === "") delete rl.levels[t.dataset.jp];
      else if (Number.isFinite(n) && n >= 1) rl.levels[t.dataset.jp] = n;
      else return;
    } else return;
    PKO.saveRecipeLv();
    renderAvg();
    if (t.dataset.jp) refreshEnergy(); else renderList();
  }

  PKO.initRecipes = function () {
    $("recipeHost").addEventListener("change", onInput);
    $("recipeHost").addEventListener("click", ev => {
      const b = ev.target.closest("[data-rgenre]");
      if (!b) return;
      genreSel = b.dataset.rgenre;
      const ui = PKO.load("ui", {}) || {}; ui.rgenre = genreSel; PKO.save("ui", ui);
      render();
    });
    PKO.on("recipeRerender", render);
    PKO.on("cond", () => { const p = document.getElementById("condRecipePane"); if (p && !p.classList.contains("hidden")) return; render(); });
    render();
  };
})();

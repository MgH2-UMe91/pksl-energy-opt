/* すきま食材(なべの余り枠に入れる食材)の配り直し(T-032)。
 * engine の tlEval は「食事の順に、単価の高い食材から」入れるので、倍率の低い食事が高い食材を使い切り、安い食材は日曜にしか回らない。
 * 献立(dish.P)は変えず、最後の結果を作るときに1回だけ、すきまのエナジー Σ(個数 × 単価 × 食事の倍率)が最大になる配り方を線形計画で解き直す。
 * 週合計・料理ごとのエナジー・すきま食材アシストの表示は、すべてこの配り方を使う。
 * 守ること:
 *   - あとのレシピに要る分は食べない(食事 m までに入れられる量は、engine と同じ free[m])
 *   - 備蓄「自動」で余った備蓄の枠は、engine と同じ条件ですきまに回す
 * 先に engine/calc.js・engine/optimizer-core.js を読み込むこと。 */
"use strict";
(function (root) {
  const PKO = root.PKO = root.PKO || {};

  // 表示の個数(整数)。食材ごとの累計を切り捨てて、集まる見込みより多い提案にならないようにする。
  // 端数の繰り上がりが重なってなべの余り枠を超える食事は、超える分を後の食事に回す
  function shownCounts(ex, slots) {
    const cum = new Float64Array(KN), shown = new Int32Array(KN);
    return slots.map((slot, m) => {
      const its = [];
      for (let k = 0; k < KN; k++) {
        cum[k] += ex[m * KN + k];
        const n = Math.floor(cum[k] + 1e-6) - shown[k];
        if (n > 0 && slot > 1e-9) its.push({ k, n });
      }
      let over = its.reduce((a, it) => a + it.n, 0) - Math.floor(slot + 1e-6);
      its.sort((a, b) => b.n - a.n || a.k - b.k);
      for (const it of its) { if (over <= 0) break; const d = Math.min(over, it.n); it.n -= d; over -= d; }
      for (const it of its) shown[it.k] += it.n;
      return its.filter(it => it.n >= 1);
    });
  }

  // sim と dish は timelinePlan の結果。返り値 { dish(配り直したもの), byMeal:[21][[食材名, 個数, あとの料理でも使うなら1]] }。
  // 解けなかったときは null(呼ぶ側は engine の配り方のままにする)
  PKO.allocFiller = function (sim, dish, set, R) {
    const P = dish && dish.P;
    if (!P || !sim || !sim.supBy) return null;
    const T = buildTimeline(sim, dish.gs, dish.caps, set, R);

    // 備蓄の必要数(def)と、あとのレシピを食べないで使える量(free)。engine の tlEval と同じ
    const cum = new Float64Array(KN), def = new Float64Array(KN), needCum = new Float64Array(21 * KN);
    for (let m = 0; m < 21; m++) {
      const j = P[m], o = m * KN;
      if (j >= 0) { const nd = T.R[j].need; for (let k = 0; k < KN; k++) cum[k] += nd[k]; }
      for (let k = 0; k < KN; k++) { needCum[o + k] = cum[k]; const d = cum[k] - T.cumSup[o + k]; if (d > def[k]) def[k] = d; }
    }
    const free = new Float64Array(21 * KN);
    for (let k = 0; k < KN; k++) {
      let mn = Infinity;
      for (let m = 20; m >= 0; m--) { const a = def[k] + T.cumSup[m * KN + k] - needCum[m * KN + k]; if (a < mn) mn = a; free[m * KN + k] = mn; }
    }
    const spare = Math.max(0, T.stockN - def.reduce((a, b) => a + b, 0));

    const slots = P.map((j, m) => j >= 0 ? Math.max(0, T.cap[m] - T.R[j].count) : 0);
    // 変数:x = 集まった食材・必要分の備蓄の余り、y = 自動で余った備蓄の枠
    const vars = [];
    for (let m = 0; m < 21; m++) {
      if (slots[m] <= 1e-9) continue;
      for (let k = 0; k < KN; k++) {
        if (!(T.unit[k] > 0)) continue;
        if (free[m * KN + k] > 1e-9) vars.push({ m, k, y: false });
        if (spare > 1e-9 && (T.stockMode !== "recipe" || cum[k] - def[k] > 1e-9)) vars.push({ m, k, y: true });
      }
    }
    const x = [];
    if (vars.length) {
      const n = vars.length, A = [], b = [];
      const addRow = (pick, limit) => {
        const r = new Array(n).fill(0);
        let any = false;
        for (let q = 0; q < n; q++) if (pick(vars[q])) { r[q] = 1; any = true; }
        if (any) { A.push(r); b.push(limit); }
      };
      for (let m = 0; m < 21; m++) if (slots[m] > 1e-9) addRow(v => v.m === m, slots[m]);
      for (let k = 0; k < KN; k++) {
        const ms = vars.filter(v => v.k === k && !v.y).map(v => v.m);
        // free は後の食事ほど大きいか同じ。同じ値が続くあいだは、最後の食事の条件だけで足りる
        ms.forEach((m, i) => {
          if (i + 1 < ms.length && free[ms[i + 1] * KN + k] <= free[m * KN + k] + 1e-9) return;
          addRow(v => v.k === k && !v.y && v.m <= m, free[m * KN + k]);
        });
        if (T.stockMode === "recipe") addRow(v => v.k === k && v.y, Math.max(0, cum[k] - def[k]));
      }
      if (spare > 1e-9) addRow(v => v.y, spare);
      const c = vars.map(v => T.unit[v.k] * T.mul[v.m] / 1000);
      const res = lpMaximize(A, b, c);
      if (res.status !== "optimal") return null;
      for (let q = 0; q < n; q++) x.push(res.x[q] > 1e-7 ? res.x[q] : 0);
    }

    const ex = new Float64Array(21 * KN), stockVec = Array.from(def);
    vars.forEach((v, q) => { ex[v.m * KN + v.k] += x[q]; if (v.y) stockVec[v.k] += x[q]; });
    const extra = new Array(KN).fill(0);
    let extraVal = 0;
    const mealE = Array.from({ length: 21 }, (_, m) => {
      let e = P[m] >= 0 ? T.Edish[P[m]] * T.mul[m] : 0;
      for (let k = 0; k < KN; k++) {
        const v = ex[m * KN + k];
        extra[k] += v; extraVal += v * T.unit[k] * T.mul[m]; e += v * T.unit[k] * T.mul[m];
      }
      return e;
    });

    const byMeal = shownCounts(ex, slots).map((its, m) => its
      .map(it => [ING_NAMES[it.k], it.n, needCum[20 * KN + it.k] - needCum[m * KN + it.k] > 0.5 ? 1 : 0])
      .sort((a, b) => (a[2] - b[2]) || (b[1] - a[1])));

    const out = Object.assign({}, dish, {
      extra, mealE, extraVal, value: dish.recipeVal + extraVal,
      stock: set.stockVec ? dish.stock : stockVec
    });
    return { dish: out, byMeal };
  };

  // 画面の週合計と同じ数え方(timelinePlan の結果に、配り直しを入れたもの)。結果どうしを比べる所で使う
  PKO.filledWeekTotal = function (tl, set, R) {
    const f = PKO.allocFiller(tl.sim, tl.dish, set, R);
    return tl.sim.berryE + tl.sim.skillE + (f ? f.dish.value : tl.dish.value);
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

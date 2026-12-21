/* すきま食材(なべの余り枠に入れる食材)の配り直し(T-032)。
 * engine の tlEval は「食事の順に、単価の高い食材から」入れるので、倍率の低い食事が高い食材を使い切り、安い食材は日曜にしか回らない。
 * 献立(dish.P)は変えず、最後の結果を作るときに1回だけ、すきまのエナジー Σ(個数 × 単価 × 食事の倍率)が最大になる配り方を線形計画で解き直す。
 * 週合計・料理ごとのエナジー・すきま食材アシストの表示は、すべてこの配り方を使う。
 * 守ること:
 *   - あとのレシピに要る分は食べない(食事 m までに入れられる量は、engine と同じ free[m])
 *   - 備蓄「自動」で余った備蓄の枠は、engine と同じ条件ですきまに回す
 *   - T-047:食事 m のすきまには、次の4食(m+1〜m+4)のレシピで使う食材を入れない(余る見込みでも。m 自身のレシピの食材は、次の4食で使わなければ入れてよい)。
 *     残りは「m より後のレシピで使わない食材(tier A)」を先に、足りないときだけ「使うのが5食以上先の食材(tier B。表示は⚠)」を入れる。
 *     この優先は、エナジーの高さより先に効かせる(tier A の重みを大きくして1回の線形計画で解く)。入れられる食材がなければ、枠は空けたまま
 *   - 線形計画が解けなかったときは、同じ決まりの貪欲な配り方に切り替える(engine の配り方には戻さない)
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
        // T-047:その食事に配った食材だけを出す(超えた分の持ち越しが、次の4食で使う食材の食事に出ないように)
        if (n > 0 && slot > 1e-9 && ex[m * KN + k] > 1e-9) its.push({ k, n });
      }
      let over = its.reduce((a, it) => a + it.n, 0) - Math.floor(slot + 1e-6);
      its.sort((a, b) => b.n - a.n || a.k - b.k);
      for (const it of its) { if (over <= 0) break; const d = Math.min(over, it.n); it.n -= d; over -= d; }
      for (const it of its) shown[it.k] += it.n;
      return its.filter(it => it.n >= 1);
    });
  }

  const NEAR = 4;   // T-047:直近の食事の数。次の4食のレシピで使う食材は、すきまに入れない
  const TIER_W = 100;   // tier A(あとのレシピで使わない食材)の重み。1個あたりのエナジー(最大でも数)より十分大きく、先に効かせる

  // sim と dish は timelinePlan の結果。返り値 { dish(配り直したもの), byMeal:[21][[食材名, 個数, あとの料理でも使うなら1(⚠)]], greedy(線形計画が解けず貪欲に切り替えたとき true) }。
  // 解けなかったときも決まりを守る貪欲な配り方に切り替える。null を返すのは、献立・sim がないときだけ
  // opt.forceGreedy:テスト用(線形計画を使わない)
  PKO.allocFiller = function (sim, dish, set, R, opt) {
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

    // T-047:食事 m より後で、食材 k をレシピに使う最初の食事(なければ 99)
    const nextUse = new Int32Array(21 * KN).fill(99);
    for (let k = 0; k < KN; k++) {
      let nx = 99;
      for (let m = 20; m >= 0; m--) {
        nextUse[m * KN + k] = nx;
        if (P[m] >= 0 && T.R[P[m]].need[k] > 0) nx = m;
      }
    }

    const slots = P.map((j, m) => j >= 0 ? Math.max(0, T.cap[m] - T.R[j].count) : 0);
    // 変数:x = 集まった食材・必要分の備蓄の余り、y = 自動で余った備蓄の枠。次の4食のレシピに使う食材は作らない(T-047)。a = あとのレシピで使わない食材(tier A)
    const vars = [];
    for (let m = 0; m < 21; m++) {
      if (slots[m] <= 1e-9) continue;
      for (let k = 0; k < KN; k++) {
        if (!(T.unit[k] > 0)) continue;
        const nu = nextUse[m * KN + k];
        if (nu - m <= NEAR) continue;
        const a = nu === 99;
        if (free[m * KN + k] > 1e-9) vars.push({ m, k, y: false, a });
        if (spare > 1e-9 && (T.stockMode !== "recipe" || cum[k] - def[k] > 1e-9)) vars.push({ m, k, y: true, a });
      }
    }
    let x = [], greedy = false;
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
      const c = vars.map(v => T.unit[v.k] * T.mul[v.m] / 1000 + (v.a ? TIER_W : 0));
      const res = opt && opt.forceGreedy ? { status: "skip" } : lpMaximize(A, b, c);
      if (res.status === "optimal") {
        for (let q = 0; q < n; q++) x.push(res.x[q] > 1e-7 ? res.x[q] : 0);
      } else {
        // 解けなかったとき:食事の順に、tier A → tier B、同じなら単価×倍率の高い順に、枠・free・備蓄の量まで入れる(free は後の食事ほど大きいか同じなので、この順で守れる)
        greedy = true;
        x = new Array(n).fill(0);
        const usedX = new Float64Array(KN), usedYk = new Float64Array(KN);
        let usedY = 0;
        for (let m = 0; m < 21; m++) {
          let left = slots[m];
          if (left <= 1e-9) continue;
          const qs = [];
          vars.forEach((v, q) => { if (v.m === m) qs.push(q); });
          qs.sort((p, r) => (vars[r].a - vars[p].a) || (T.unit[vars[r].k] * T.mul[m] - T.unit[vars[p].k] * T.mul[m]) || (vars[p].y - vars[r].y) || (vars[p].k - vars[r].k));
          for (const q of qs) {
            if (left <= 1e-9) break;
            const v = vars[q];
            let cap = v.y ? Math.min(spare - usedY, T.stockMode === "recipe" ? Math.max(0, cum[v.k] - def[v.k]) - usedYk[v.k] : Infinity) : free[m * KN + v.k] - usedX[v.k];
            cap = Math.min(cap, left);
            if (cap <= 1e-9) continue;
            x[q] = cap; left -= cap;
            if (v.y) { usedY += cap; usedYk[v.k] += cap; } else usedX[v.k] += cap;
          }
        }
      }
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
    return { dish: out, byMeal, greedy };
  };

  // 画面の週合計と同じ数え方(timelinePlan の結果に、配り直しを入れたもの)。結果どうしを比べる所で使う
  PKO.filledWeekTotal = function (tl, set, R) {
    const f = PKO.allocFiller(tl.sim, tl.dish, set, R);
    return tl.sim.berryE + tl.sim.skillE + (f ? f.dish.value : tl.dish.value);
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

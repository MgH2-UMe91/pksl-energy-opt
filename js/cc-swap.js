/* 料理チャンスの交代の目安(T-027。2026-12-14 本人「案1で直す」)。
 * デデスワップ(pokesleep-adfree の adfree/dedenne/engine。読むだけ)と同じ式で、「大成功の率が何%になったら交代するか」を、
 * 平日の cap と日曜の cap の組み合わせを全部計算して選ぶ。コードは写さず、式だけ同じにしている。
 *   - 状態の表:積み上げ(0.001% 単位の整数)ごとに、料理チャンス役(A)・交代相手(B)が出ている確率
 *   - 刻みの中の順:起床のストック → ごはんの前のおてつだい → ごはん → 交代の判定 → ごはんの後のおてつだい
 *   - ごはん:行ごとの大成功率 p = min(1, (その日の基本 + 積み上げ) / 100)。料理 × (1 + p × (倍率 − 1)) を足し、
 *     大成功した分は積み上げ 0 へ(出ている子はそのまま)、しなかった分は持ち越す
 *   - 判定:率 < cap なら A、率 ≥ cap なら B。夜ごはんは翌日の基本と cap で比べる(日曜の夜ごはんは、月曜 4:00 に積み上げが 0 に戻るので 0 で比べる)。
 *     寝ている間のごはんは、起きたときに判定する
 *   - 積み上げは、出ている子のスキル(と、同じチームのほかの料理チャンス役)で増え、上限(+70%)で止まる。寝ている間に増えた分は、起きたときに足す
 *   - 週の始め:積み上げ = 持ち越し(上限まで)。出ている子は「基本 + 持ち越し < 平日 cap なら A」
 *   - 同点なら、交代の少ないほう(cap が高いほう。null がいちばん高い)
 * 入れる値(js/worker.js の PKO.ccSwapSteps が、1週間の計算から作る):
 *   steps: [{ day(暦の曜日 0〜6), sleep, eA, eB(その刻みで A・B が出ていたときのエナジー), incA, incB(A・B が出ていたときの積み上げの増え、%),
 *             meal(この刻みで作るごはん 0〜20。なければ -1), pre(ごはんの前の割合 0〜1) }]
 *   dish: 21食の、大成功する前の料理のエナジー。base: [平日, 日曜] の基本の率(%)、mult: [平日, 日曜] の倍率、stackMax(%)、
 *   initialStack(%)、startMeal(最初のごはん。立て直しでは途中から) */
"use strict";
(function (root) {
  const PKO = root.PKO = root.PKO || {};
  const KEY = 1000;   // 積み上げ 1% = 1000
  PKO.CC_SWAP_WEEKDAY_CAPS = [10, 20, 30, 40, 50, 60, 70, 80, null];
  PKO.CC_SWAP_SUNDAY_CAPS = [30, 40, 50, 60, 70, 80, 90, 100, null];

  // 小数の上げ幅を、累計で丸めた整数にする(誤差がたまらない)
  function rounder(o) { return { sum: o ? o.sum : 0, last: o ? o.last : 0 }; }
  function next(q, v) { q.sum += v * KEY; const r = Math.round(q.sum); const d = r - q.last; q.last = r; return d; }
  function addRow(t, k, a, b) {
    if (a === 0 && b === 0) return;
    const r = t.get(k);
    if (r) { r.a += a; r.b += b; } else t.set(k, { a, b });
  }
  function cloneT(t) { const o = new Map(); for (const [k, r] of t) o.set(k, { a: r.a, b: r.b }); return o; }
  // A の行を da、B の行を db だけ進める(上限で止める)
  function shift(t, da, db, maxKey) {
    if (da <= 0 && db <= 0) return t;
    const o = new Map();
    for (const [k, r] of t) { addRow(o, Math.min(maxKey, k + Math.max(0, da)), r.a, 0); addRow(o, Math.min(maxKey, k + Math.max(0, db)), 0, r.b); }
    return o;
  }

  PKO.ccSwapSearch = function (inp, opt) {
    opt = opt || {};
    const steps = inp.steps, dish = inp.dish;
    const baseW = inp.base[0], baseS = inp.base[1], multW = inp.mult[0], multS = inp.mult[1];
    const maxKey = Math.round(inp.stackMax * KEY);
    const startMeal = inp.startMeal || 0;
    const wCaps = opt.weekdayCaps || PKO.CC_SWAP_WEEKDAY_CAPS, sCaps = opt.sundayCaps || PKO.CC_SWAP_SUNDAY_CAPS;
    const baseOf = d => d === 6 ? baseS : baseW;   // d = 7 は次の週の月曜(平日)
    const capOf = (d, wc, sc) => d === 6 ? sc : wc;
    const judgeDayOf = m => m % 3 === 2 ? Math.floor(m / 3) + 1 : Math.floor(m / 3);
    // 日曜の cap を初めて使う刻み(土曜の夜ごはんの判定)。それより前は平日の cap ごとに1回だけ計算する
    const startDay = Math.floor(startMeal / 3);
    const firstJudge = startDay === 6 ? 0 : -1;   // 日曜から始めるときは、週の始めの判定から日曜の cap を使う
    let branch = firstJudge === 0 ? 0 : steps.findIndex(s => s.meal >= 0 && judgeDayOf(s.meal) >= 6);
    if (branch < 0) branch = steps.length;

    function init(wc, sc) {
      const st = Math.min(inp.stackMax, Math.max(0, inp.initialStack || 0));
      const cap = capOf(startDay, wc, sc);
      const inA = cap === null || baseOf(startDay) + st < cap;
      return { t: new Map([[Math.round(st * KEY), inA ? { a: 1, b: 0 } : { a: 0, b: 1 }]]), total: 0, rA: rounder(), rB: rounder(), stA: 0, stB: 0, wasSleep: false, pend: -1 };
    }
    function cloneS(s) {
      // 丸めの状態も写す(枝分かれのあとも、同じ並びで丸める)
      const c = Object.assign({}, s, { t: cloneT(s.t) });
      c.rA = rounder(s.rA); c.rB = rounder(s.rB);
      return c;
    }
    function judge(s, jd, reset, wc, sc) {
      const cap = capOf(jd, wc, sc), base = baseOf(jd), o = new Map();
      for (const [k, r] of s.t) {
        const m = r.a + r.b, useB = cap !== null && base + (reset ? 0 : k / KEY) >= cap;
        addRow(o, k, useB ? 0 : m, useB ? m : 0);
      }
      s.t = o;
    }
    function helpPart(s, st, f) {
      if (!(f > 0)) return;
      let A = 0, B = 0;
      for (const r of s.t.values()) { A += r.a; B += r.b; }
      s.total += A * st.eA * f + B * st.eB * f;
      if (st.sleep) { s.stA += st.incA * f; s.stB += st.incB * f; return; }   // 寝ている間に増えた分は、起きたときに足す
      s.t = shift(s.t, next(s.rA, st.incA * f), next(s.rB, st.incB * f), maxKey);
    }
    function run(s, from, to, wc, sc) {
      for (let i = from; i < to; i++) {
        const st = steps[i];
        // ① 起床のストック
        if (!st.sleep && s.wasSleep) {
          s.t = shift(s.t, next(s.rA, s.stA), next(s.rB, s.stB), maxKey);
          s.stA = 0; s.stB = 0;
          if (s.pend >= 0) { judge(s, st.day, false, wc, sc); s.pend = -1; }
        }
        s.wasSleep = !!st.sleep;
        if (st.meal >= 0 && st.meal >= startMeal) {
          const pre = Math.min(1, Math.max(0, st.pre || 0));
          helpPart(s, st, pre);
          // ② ごはん
          const m = st.meal, d = Math.floor(m / 3), base = baseOf(d), mult = d === 6 ? multS : multW, E = dish[m] || 0, o = new Map();
          let sa = 0, sb = 0;
          for (const [k, r] of s.t) {
            const p = Math.min(1, Math.max(0, (base + k / KEY) / 100)), mass = r.a + r.b;
            s.total += mass * E * (1 + p * (mult - 1));
            sa += r.a * p; sb += r.b * p;
            addRow(o, k, r.a * (1 - p), r.b * (1 - p));
          }
          addRow(o, 0, sa, sb);
          s.t = o;
          // ③ 判定
          if (st.sleep) s.pend = m;
          else { const jd = judgeDayOf(m); judge(s, jd, jd === 7, wc, sc); }
          // ④ ごはんの後
          helpPart(s, st, 1 - pre);
        } else helpPart(s, st, 1);
        for (const [k, r] of s.t) if (r.a + r.b < 1e-15) s.t.delete(k);
      }
      return s;
    }
    const pairs = [];
    for (const wc of wCaps) {
      const s0 = run(init(wc, null), 0, branch, wc, null);
      for (const sc of sCaps) {
        const s = firstJudge === 0 ? run(init(wc, sc), 0, steps.length, wc, sc) : run(cloneS(s0), branch, steps.length, wc, sc);
        pairs.push({ weekdayCap: wc, sundayCap: sc, total: s.total });
      }
    }
    const rank = c => c === null ? 1000 : c;
    const better = (x, y) => {
      const eps = 1e-9 * Math.max(1, Math.abs(y.total));
      if (x.total > y.total + eps) return true;
      if (x.total < y.total - eps) return false;
      return rank(x.weekdayCap) + rank(x.sundayCap) > rank(y.weekdayCap) + rank(y.sundayCap);
    };
    let best = 0;
    for (let i = 1; i < pairs.length; i++) if (better(pairs[i], pairs[best])) best = i;
    const never = pairs.find(p => p.weekdayCap === null && p.sundayCap === null);
    return { weekdayCap: pairs[best].weekdayCap, sundayCap: pairs[best].sundayCap, total: pairs[best].total, neverTotal: never ? never.total : null, pairs };
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

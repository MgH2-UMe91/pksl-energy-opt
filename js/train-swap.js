/* 育成チームでの同期(探索の側。T-001 の「育成の入れ替え朝」を T-012 で同期ごとの「回復するチーム」に置き換えた)。計算(同期の直前の げんき・足りない分)は js/nito-sim.js の ★D。
 * 育成チームで同期する日(PKO.trainSwapDaysOf:set.plan.trainDays)がなければ、ここの包みは何もせず、元の関数の結果をそのまま返す。
 *  1. 減点:育成チームで同期する前の「100に足りない分の合計」(sim.trainShort)s に応じて、週合計を 1/(1 + 0.01 × s) 倍にする
 *     (1足りないごとに約1%。合計が正の値のまま、足りない分が多いほど低くなる)。
 *     evaluatePlan(簡易の評価)と timelinePlan(時間を考えた評価)を包む。探索のどの段階も、この2つで編成を比べている。
 *     結果の数値を出すときは減点を外す(PKO.trainSwapOff)。
 *  2. 固定の5体:engine の fullGen の最初の段階(固定の5体を山登りで探す。「5体固定の最良」として結果に出る編成)は、減点なしで探す。
 *     減点をかけると、1週間ずっとヒーラーを入れた弱い固定編成が選ばれ、比べる元の値が下がるため。
 *     チェックなしのときと同じ5体になる。そのあとの「有力な候補を選ぶ」「時間帯ごとの入れ替え」「仕上げ」は減点ありで探す。
 *     (段階の切り替えは fullGen の進み具合の文で見分ける。切り替わりの直前の数回の評価は減点なしになる)
 *  3. 育成チーム(要件定義書の案A):set.trainTeam(育成チームの候補。prepCandidate 済み、5匹まで)があれば、
 *     育成チームで同期する曜日の日中の2つの時間帯(朝〜昼・昼〜夜)を、育成チーム+(5匹に足りない分は探索の編成の前から)にして計算する。
 *     育成チームは探索の候補(C)には入れない。計算のときだけ C の後ろに足す(番号は C.length から)。
 *     set.trainTeam がなければ、日中の時間帯も今までどおり探索で選ぶ(案C)。2026-12-07 に案Cと決まり、画面からは渡さない(コードは残す)。
 * 先に nito-sim.js・team-rule.js を読み込むこと。PKO.useTrainSwap() は PKO.useNitoSim() のあと、PKO.useTeamRule() の前に呼ぶ
 * (編成のルールの大きな減点が、この減点の外側にくるように)。 */
"use strict";
(function (root) {
  const PKO = root.PKO;
  const WEIGHT = 0.01;   // 1足りないごとの減点の割合
  PKO.TRAIN_WEIGHT = WEIGHT;
  let off = false, fixedPhase = false;

  const on = set => !!(set && PKO.trainSwapDaysOf(set));
  const factor = s => 1 / (1 + WEIGHT * s);

  // 育成チームを足した候補と、日中の時間帯を育成チームにした編成
  const cacheC = new WeakMap();
  function withTrainees(C, set) {
    const tt = set.trainTeam;
    let m = cacheC.get(C);
    if (!m || m.tt !== tt) { m = { tt, all: C.concat(tt) }; cacheC.set(C, m); }
    return m.all;
  }
  PKO.trainSchedOf = function (sched, C, set) {
    const tt = set.trainTeam, days = PKO.trainSwapDaysOf(set);
    if (!days || !tt || !tt.length) return sched;
    const k = Math.min(tt.length, set.teamSize || 5), ids = Array.from({ length: k }, (_, j) => C.length + j);
    return sched.map((team, b) => {
      if (!days[Math.floor(b / 3)] || b % 3 === 2) return team;
      return ids.concat(team.slice(0, Math.max(0, team.length - k)));
    });
  };
  PKO.trainAllC = (C, set) => (on(set) && set.trainTeam && set.trainTeam.length) ? withTrainees(C, set) : C;

  function wrapSimulate(inner) {
    return function (sched, C, set, track) {
      if (!on(set) || !set.trainTeam || !set.trainTeam.length) return inner(sched, C, set, track);
      return inner(PKO.trainSchedOf(sched, C, set), withTrainees(C, set), set, track);
    };
  }
  function wrapEval(inner) {
    return function (sched, C, set, R) {
      const ev = inner(sched, C, set, R);
      const s = ev.sim && ev.sim.trainShort;
      if (off || fixedPhase || !(s > 0)) return ev;
      const raw = ev.sim.berryE + ev.sim.skillE + ev.dish.value;
      return Object.assign({}, ev, { total: ev.total - raw * (1 - factor(s)), trainShort: s });
    };
  }
  function wrapTimeline(inner) {
    return function (sched, C, set, R, ev0, iters) {
      const tl = inner(sched, C, set, R, ev0, iters);
      const s = tl.sim && tl.sim.trainShort;
      if (off || fixedPhase || !(s > 0)) return tl;
      const raw = tl.sim.berryE + tl.sim.skillE + tl.dish.value;
      return Object.assign({}, tl, { sim: Object.assign({}, tl.sim, { berryE: tl.sim.berryE - raw * (1 - factor(s)) }), trainShort: s });
    };
  }
  // 固定の5体を探す段階(進み具合の文が「固定の5体を探しています」のあいだ)は減点なし
  function wrapFullGen(inner) {
    return function* (C, set, R, effort, out) {
      if (!on(set)) { yield* inner(C, set, R, effort, out); return; }
      fixedPhase = true;
      try {
        const g = inner(C, set, R, effort, out);
        for (let r = g.next(); !r.done; r = g.next()) {
          if (fixedPhase && !(r.value && /固定の5体を探しています/.test(r.value.msg))) fixedPhase = false;
          yield r.value;
        }
      } finally { fixedPhase = false; }
    };
  }

  // engine の simulate・evaluatePlan・timelinePlan・fullGen を包む(engine の関数は名前で呼び合うので、差し替えが効く)
  let used = false;
  PKO.useTrainSwap = function () {
    if (used) return;   // 2回目は何もしない
    used = true;
    root.simulate = wrapSimulate(root.simulate);
    root.evaluatePlan = wrapEval(root.evaluatePlan);
    root.timelinePlan = wrapTimeline(root.timelinePlan);
    root.fullGen = wrapFullGen(root.fullGen);
  };
  PKO.trainSwapOff = v => { off = !!v; };
  PKO.setTrainSwapFixedPhase = v => { fixedPhase = !!v; };
})(typeof globalThis !== "undefined" ? globalThis : this);

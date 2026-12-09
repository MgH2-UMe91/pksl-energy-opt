/* 最適化の Worker。engine(元ツールの計算)を読み込み、元ツールの runOptimizer → renderOptResult と同じ手順で計算する。
 * 画面 → Worker: { type:"start", candidates, cond, recipeLv, stock, trainSwapTeam }, { type:"cancel" }(画面側で terminate する)
 *   trainSwapTeam(なくてよい):育成チーム(candidates と同じ形、5匹まで)。育成チームで同期する日の日中の時間帯に固定して計算する(案A。画面からは渡さない)
 *   simFix(なくてよい、テスト用):その計算の間だけ PKO.SIM_FIX を上書きする(例 { box: false } でボックスの回復を切る)
 * Worker → 画面: { type:"progress", p, msg, best }, { type:"done", result }, { type:"error", message } */
"use strict";
// 1匹ごとの数値は、にとよんツールの計算(nito/nito-calc.js・nito-db.js・nito-prep.js)に置き換える。
// 1週間の流れは元ツールの写し(nito-sim.js)で、料理のたびの げんき回復と睡眠中にためるスキルの数え方だけ、にとよんに合わせる。編成の探し方・料理は元ツールのまま
importScripts("../nito/nito-calc.js", "../engine/calc.js", "../engine/optimizer-core.js", "defs.js", "settings.js", "convert.js", "nito-db.js", "nito-prep.js", "nito-sim.js", "team-rule.js", "train-swap.js");

let dataReady = null;
function loadData() {
  if (!dataReady) dataReady = (async () => {
    const [p, e] = await Promise.all([
      fetch("../engine/pokemon_data.json").then(r => { if (!r.ok) throw new Error("pokemon_data.json " + r.status); return r.json(); }),
      fetch("../engine/energy_data.json").then(r => { if (!r.ok) throw new Error("energy_data.json " + r.status); return r.json(); })
    ]);
    ENERGY = e;
    buildEnergyIndexes();
    pokemonDB = PKO.buildNitoDb(p, e);   // ポケモンのデータは、にとよんのもの
    PKO.useNito();
    PKO.useNitoSim();   // 1週間の流れ:料理の げんき回復・睡眠中のスキルを、にとよんに合わせる
    PKO.useTrainSwap();   // 育成チームでの同期(その前に げんき100以上。育成チームで同期しなければ何もしない)
    PKO.useTeamRule();   // 伝説・幻は1チームに1匹まで(ラティアス+ラティオスは2匹まで)
  })();
  return dataReady;
}

onmessage = async ev => {
  const msg = ev.data || {};
  if (msg.type !== "start") return;
  try {
    await loadData();
    const keep = Object.assign({}, PKO.SIM_FIX);
    if (msg.simFix && typeof msg.simFix === "object") Object.assign(PKO.SIM_FIX, msg.simFix);
    let result;
    try { result = run(msg); } finally { Object.assign(PKO.SIM_FIX, keep); }
    postMessage({ type: "done", result });
  } catch (e) {
    postMessage({ type: "error", message: String(e && e.message || e), stack: String(e && e.stack || "") });
  }
};

// 元ツールの runOptimizer(optimizer.js 2825行目)と同じ準備・同じ探索
function run(msg) {
  const cond = PKO.normalizeCond(msg.cond);
  // 立て直し(T-014):msg.rebuild = { meal(まだ作っていない最初のごはん 0〜20), cooked, cc(積み立てた料理チャンス %), pot(なべの増加), stock(今の在庫 {食材名: 個数}), planSched(週はじめの予定の編成。番号の代わりに id) }
  // 今の在庫は手入力の備蓄として、そのごはんから使う。前の週からの持ち越しは使わず、積み立てた料理チャンスとなべの増加を最初のごはんに足す。元気は全員100とみなす
  const rbIn = msg.rebuild && typeof msg.rebuild === "object" ? msg.rebuild : null;
  const condCalc = rbIn ? Object.assign({}, cond, { stockInput: "manual", carryBoost: 0, carryPot: 0, carryCC: 0, e0: 100 }) : cond;
  const set = PKO.buildSettings(condCalc, msg.recipeLv, rbIn ? rbIn.stock : msg.stock, { TYPE_NAMES, ING_NAMES });
  campTicket = !!cond.camp;
  sleepTap = !!cond.sleepTap;
  applyTimesAndRate(cond, set.plan);   // 時刻・編成替え・睡眠の同期が正しくなければ、ここで理由を返す(T-012)
  if (rbIn) {
    const rb = PKO.rebuildStartOf(STEP_LIST, Math.floor(Number(rbIn.meal)), !!rbIn.cooked);
    if (!rb) throw new Error("今週のごはんは、もう残っていません");
    rb.cc = Math.min(70, Math.max(0, Number(rbIn.cc) || 0)) / 100;
    rb.pot = Math.max(0, Math.floor(Number(rbIn.pot) || 0));
    set.rebuild = rb;
  } else if (set.stockTotal > PKO.STOCK_MAX) throw new Error(`週末備蓄の合計が${PKO.STOCK_MAX}個を超えています(${set.stockTotal}個)`);
  if (set.ex.mode !== "normal" && new Set([set.ex.main, set.ex.sub1, set.ex.sub2]).size < 3) throw new Error("EXモードのメイン・サブのきのみは、3つとも違うタイプにしてください");
  // 育成チーム(育成チームで同期する日があるときだけ使う。画面からは渡さない)。育成チームの子は、探索の候補から外す
  const trainOn = !!PKO.trainSwapDaysOf(set);
  const trainIn = trainOn && Array.isArray(msg.trainSwapTeam) ? msg.trainSwapTeam.slice(0, set.teamSize) : [];
  const trainIdSet = new Set(trainIn.map(x => x && x.id).filter(x => x != null));
  const candIn = (msg.candidates || []).filter(x => !(x && x.id != null && trainIdSet.has(x.id)));
  const saved = candIn.map(x => PKS.sanitizeSaved(x));
  const ids = candIn.map(x => x.id);
  if (!saved.some(Boolean)) throw new Error("候補のポケモンがいません");
  const warnings = [];
  const C = [], Cid = [];
  const Ckey = [];   // 並び順を決めるための中身の印(番号と更新時刻は入れない。T-016)
  saved.forEach((s, i) => { const c = s && prepCandidate(s, set); if (c) { C.push(c); Cid.push(ids[i]); Ckey.push(candKey(s)); } });
  const trainC = [], trainId = [];
  trainIn.forEach(x => { const s = PKS.sanitizeSaved(x), c = s && prepCandidate(s, set); if (c) { trainC.push(c); trainId.push(x.id); } });
  set.trainTeam = trainC.length ? trainC : null;
  set.trainTeamIds = trainId;
  if (!C.length) throw new Error("候補のポケモンがデータにありません");
  if (C.length < set.teamSize) warnings.push(`候補が${C.length}体のため、${C.length}体で編成します`);
  const missing = C.filter(c => c.dataMissing).map(c => c.label);
  if (missing.length) warnings.push("食材確率またはスキル確率のデータが未登録のため、0として計算しています:" + missing.join("、"));
  const unsupported = C.filter(c => !c.kind && c.skillType).map(c => `${c.label}(${c.skillType})`);
  if (unsupported.length) warnings.push("スキル効果を反映していない候補(実際より弱く評価されます):" + unsupported.join("、"));
  const R = RECIPES.filter(r => !set.genre || r.genre === set.genre);
  if (R.some(r => r.estimated)) warnings.push("概算値のレシピ(" + R.filter(r => r.estimated).map(r => r.label).join("、") + ")は、基本エナジーを食材数から推定した値です");
  const effort = PKO.EFFORT[cond.effort] || 1;

  const search = { done: false };
  const gen = multiOrderGen(C, set, R, effort, orderPlanOf(cond.effort, C.length, set.teamSize), canonOrder(C, Ckey), search);
  let last = 0, lastMsg = "";
  for (const r of gen) {
    const now = Date.now();
    if (now - last > 150 || r.msg !== lastMsg) {
      last = now; lastMsg = r.msg;
      postMessage({ type: "progress", p: r.p, msg: r.msg });
    }
  }
  postMessage({ type: "progress", p: 1, msg: "献立を仕上げています…" });
  // 編成のルール(伝説・幻は1チームに1匹まで。ラティアス+ラティオスは2匹まで)
  const excess = PKO.schedRuleExcess(search.best, C);
  if (excess > 0) warnings.push(`候補が足りないため、伝説・幻のポケモンが1チームに2匹以上入る時間帯があります(のべ${excess}匹分)。伝説・幻以外の候補を増やしてください`);
  const CORE_ROLES = "好物のきのみ・食材・料理チャンス・げんきオール";
  if (set.scope === "both") {
    if (search.baselineSched) warnings.push(`「5体固定比」は、1週間ずっと同じ5体で組んだ場合の最良と比べた割合です(今回は${search.baseFrom === "core" ? "主要な役" : "全候補"}から選んだ5体)。`);
  } else {
    if (search.baselineSched) warnings.push("「5体固定比」は、1週間ずっと同じ5体で組んだ場合の最良と比べた割合です。");
    if (search.coreCount) warnings.push(`固定の5体は、主要な役(${CORE_ROLES})の${search.coreCount}体から選び、そのあとの入れ替えは全候補で探しました`);
  }
  if (search.refinedGain > 0) warnings.push(`仕上げの比較で、ポケモンの入れ替えにより、週合計が約${search.refinedGain.toFixed(1)}%上がりました`);
  PKO.teamRuleOff(true); PKO.trainSwapOff(true);   // 結果の数値は減点なしで出す
  try {
    const res = buildResult(search, C, Cid, set, R, warnings, cond);
    if (set.rebuild) {
      // 週はじめの予定の編成のまま続けた場合の見込み(同じ始まり・同じ在庫で)。予定の子が候補にいなければ出さない
      let planTotal = null;
      if (Array.isArray(rbIn.planSched) && rbIn.planSched.length === 21) {
        const sc = rbIn.planSched.map(b => (Array.isArray(b) ? b : []).map(id => Cid.indexOf(id)));
        if (sc.every(b => b.length && b.every(i => i >= 0))) {
          const tl = timelinePlan(sc, C, set, R, evaluatePlan(sc, C, set, R), 30000);
          planTotal = tl.sim.berryE + tl.sim.skillE + tl.dish.value;
        }
      }
      const rb = set.rebuild;
      res.rebuild = { startMeal: rb.startMeal, startBlock: rb.startBlock, meal: Math.floor(Number(rbIn.meal)), cooked: !!rbIn.cooked, cc: rb.cc, pot: rb.pot, stock: Object.assign({}, rbIn.stock || {}), planTotal };
    }
    return res;
  }
  finally { PKO.teamRuleOff(false); PKO.trainSwapOff(false); }
}

// 候補の並び順を変えて何回か探す(T-016)。engine の探索は乱数の種が決まっているので、同じ入力なら同じ結果になるが、
// 候補の並び順が変わるだけで週合計が数%〜十数%動き、よい編成を取りこぼすことがある。そこで:
//  ①並び順を何通りか変えて、engine の fullGen と同じ探索(固定の5体 → 時間帯ごとの入れ替え)を、仕上げの手前まで行う。
//    「両方試す」なら、並び順ごとに主要な役から始める探索と全候補から始める探索の両方を行う
//  ②できた編成を厳しい評価(strictTotal。engine の bothGen がよいほうを選ぶのと同じ評価)で並べ、上位と、届いた順(1回目)でできた編成に仕上げ(refineGen)をかけて、いちばん高いものを採る
//    (仕上げは1回で探索全体の6割ほどの時間がかかるので、全部にはかけない)
//  ③5体固定の最良(比べる元)は、①でできた固定の5体のうち、結果と同じ評価で週合計がいちばん高いものを採る
// 並び順:1回目は画面から届いた順(今までの探索と同じ)、2回目は決まった順(canonOrder)、3回目はその逆順、そのあとは固定の種で混ぜた順。
// 同じ入力なら同じ結果になる。届いた順が変わっても、2回目からは同じなので、結果の差は小さくなる
// runs:並び順の数、top:届いた順の編成のほかに仕上げをかける上位の数
const ORDER_PLAN = { fast: { runs: 3, top: 1 }, normal: { runs: 3, top: 1 }, deep: { runs: 3, top: 2 } };
// 候補が多いと、1回の探索が重くなるうえ、決まった順・逆順を足しても週合計が上がりにくい(100匹で測ると、時間は2.4倍で週合計は同じ)。
// そこで、候補の数で並び順の数を減らす:60匹まではそのまま、61〜89匹は2通り(届いた順・決まった順)、90匹からは1通り(届いた順だけ。今までの探索と同じ)
const ORDER_N = [[60, 3], [89, 2]];
function orderPlanOf(effortName, n, teamSize) {
  const p = ORDER_PLAN[effortName] || ORDER_PLAN.normal;
  if (n <= (teamSize || TEAM_SIZE)) return { runs: 1, top: 1 };   // 候補が5体以下なら、並び順で結果は変わらない
  const lim = ORDER_N.find(([max]) => n <= max);
  return { runs: Math.min(p.runs, lim ? lim[1] : 1), top: p.top };
}
// 決まった順:レベルの高い順、同じなら中身の印の順。画面から届いた並び順によらず、同じ候補なら同じ順になる
function candKey(s) { const o = Object.assign({}, s); delete o.id; delete o.updatedAt; delete o.createdAt; delete o.pin; return JSON.stringify(o); }
function canonOrder(C, Ckey) {
  return C.map((_, i) => i).sort((a, b) => (C[b].level - C[a].level) || (Ckey[a] < Ckey[b] ? -1 : Ckey[a] > Ckey[b] ? 1 : a - b));
}
function orderPerms(base, runs) {
  const n = base.length, perms = [], seen = new Set();
  const add = p => { const k = p.join(","); if (!seen.has(k)) { seen.add(k); perms.push(p); } };
  add(Array.from({ length: n }, (_, i) => i));   // 画面から届いた順(今までの探索と同じ。今までより下がらないように残す)
  add(base.slice());   // 決まった順
  add(base.slice().reverse());   // その逆順
  for (let k = 2; perms.length < runs && k < runs + 20; k++) {   // 固定の種で混ぜた順
    const rnd = makeRng(20261110 + k), a = base.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    add(a);
  }
  return perms.slice(0, runs);
}
// engine の fullGen(optimizer-core.js 1191行目)の写しから、最後の仕上げ(refineGen)を抜いたもの。探し方・乱数の種は engine と同じ
function* searchGen(C, set, R, effort, out) {
  const nAll = C.length, size = Math.max(1, Math.min(set.teamSize || TEAM_SIZE, nAll));
  let base = C.map((_, i) => i);
  out.coreCount = 0;
  if (set.scope !== "all") {
    const core = base.filter(i => isCoreRole(C[i]));
    if (core.length >= size && core.length < nAll) { base = core; out.coreCount = core.length; }
  }
  const n = base.length;
  const rnd = makeRng(20261110);
  const fixed = team => Array.from({ length: 21 }, () => team.slice());
  const evalTeam = team => evaluatePlan(fixed(team), C, set, R).total;
  let team, teamV, evals = 0;
  if (n <= size) {
    team = base.slice(0, size);
    teamV = evalTeam(team);
  } else {
    const restarts = Math.max(1, Math.round(2 * effort));
    const est = restarts * 4 * (n - size) * size + (nAll - size) * size;
    for (let r = 0; r < restarts; r++) {
      const idx = base.slice();
      for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
      let t = idx.slice(0, size), v = evalTeam(t);
      for (let pass = 0; pass < 15; pass++) {
        let bv = v, bm = null;
        for (let pos = 0; pos < size; pos++) for (const y of base) {
          if (t.includes(y)) continue;
          const t2 = t.slice(); t2[pos] = y;
          const v2 = evalTeam(t2); evals++;
          if (v2 > bv * (1 + 1e-9)) { bv = v2; bm = [pos, y]; }
          if (evals % 3 === 0) yield { p: Math.min(0.4, 0.4 * evals / est), msg: out.coreCount ? "主要な役の候補で、固定の5体を探しています…" : "固定の5体を探しています…" };
        }
        if (!bm) break;
        t[bm[0]] = bm[1]; v = bv;
      }
      if (!team || v > teamV) { team = t.slice(); teamV = v; }
    }
  }
  const scoreY = new Array(nAll).fill(-Infinity);
  if (nAll > size) {
    for (let pos = 0; pos < size; pos++) for (let y = 0; y < nAll; y++) {
      if (team.includes(y)) continue;
      const t2 = team.slice(); t2[pos] = y;
      const v2 = evalTeam(t2); evals++;
      if (v2 > scoreY[y]) scoreY[y] = v2;
      if (evals % 3 === 0) yield { p: 0.45, msg: "有力な候補を選んでいます…" };
    }
  }
  const others = [];
  for (let y = 0; y < nAll; y++) if (!team.includes(y)) others.push(y);
  others.sort((a, b) => scoreY[b] - scoreY[a]);
  others.length = Math.min(others.length, Math.max(8, Math.ceil(nAll * 0.25)));
  const poolIdx = team.concat(others);
  const Cp = poolIdx.map(i => C[i]);
  const sp = createSearch(Cp, set, R, { init: team.map((_, k) => k), phase1Iters: Math.max(1, Math.round(100 * effort)), phase2Iters: Math.max(1, Math.round(1500 * effort)), seed: 20261110 });
  while (!sp.done) {
    sp.step(3);
    yield { p: 0.5 + 0.5 * sp.progress(), msg: "時間帯ごとの入れ替えを探しています…" };
  }
  out.best = sp.best.map(b => b.map(k => poolIdx[k]));
  out.baselineSched = fixed(team);
  out.done = true;
}
function* multiOrderGen(C, set, R, effort, plan, base0, out) {
  const n = C.length, perms = orderPerms(base0, plan.runs);
  const scopes = set.scope === "both" ? ["core", "all"] : [set.scope];
  const jobs = perms.length * scopes.length, P1 = 0.65;   // 進み具合:①に65%、②に35%
  const sameSched = (a, b) => a.length === b.length && a.every((blk, i) => blk.length === b[i].length && blk.every((v, q) => v === b[i][q]));
  // 5体固定の週合計:結果に出すのと同じ時間を考えた評価(育成の入れ替え朝の減点なし)。bothGenBest の fixedTotal と同じ
  const fixedTotal = sc => {
    PKO.trainSwapOff(true);
    try { const tl = timelinePlan(sc, C, set, R, evaluatePlan(sc, C, set, R), 8000); return tl.sim.berryE + tl.sim.skillE + tl.dish.value; }
    finally { PKO.trainSwapOff(false); }
  };
  const found = [], fixedBy = {};
  let base = null;
  for (let k = 0; k < perms.length; k++) {
    const perm = perms[k], Ck = perm.map(i => C[i]);
    // この回の番号(並べ替えた候補の番号)を、元の候補の番号に戻す。育成チーム(C.length から後ろ)はそのまま
    const back = sc => sc.map(b => b.map(j => j < n ? perm[j] : j));
    for (let s = 0; s < scopes.length; s++) {
      const o = {}, job = k * scopes.length + s;
      const tag = `探索 ${job + 1}/${jobs}:`;
      for (const r of searchGen(Ck, Object.assign({}, set, { scope: scopes[s] }), R, effort, o)) yield { p: P1 * (job + r.p) / jobs, msg: tag + r.msg };
      const best = back(o.best);
      const dup = found.find(f => sameSched(f.best, best));
      if (dup) dup.first = dup.first || k === 0;
      else found.push({ best, v: strictTotal(best, C, set, R), scope: scopes[s], coreCount: o.coreCount, first: k === 0 });
      const bs = back(o.baselineSched), bv = fixedTotal(bs);
      if (!(fixedBy[scopes[s]] >= bv)) fixedBy[scopes[s]] = bv;
      if (!base || bv > base.v) base = { sched: bs, v: bv, scope: scopes[s], coreCount: o.coreCount };
    }
  }
  // ② 上位だけに仕上げをかけて、いちばん高いものを採る
  found.sort((a, b) => b.v - a.v);
  // 届いた順(1回目)の編成には必ず仕上げをかける(今までの探索がすることを全部含むので、今までより下がらない)
  const top = found.filter((f, i) => i < Math.max(1, plan.top) || f.first);
  let win = null;
  for (let t = 0; t < top.length; t++) {
    const f = top[t], s = { best: f.best.map(b => b.slice()) };
    const tag = top.length > 1 ? `仕上げ ${t + 1}/${top.length}:` : "仕上げ:";
    for (let g = refineGen(s, C, set, R), r = g.next(); !r.done; r = g.next()) yield { p: P1 + (1 - P1) * (t + Math.min(1, r.value || 0)) / top.length, msg: tag + "全候補で入れ替えを試しています…" };
    const v = s.refinedGain > 0 ? strictTotal(s.best, C, set, R) : f.v;
    if (!win || v > win.v) win = { best: s.best, v, refinedGain: s.refinedGain || 0, scope: f.scope, coreCount: f.coreCount };
  }
  out.best = win.best; out.bestEv = evaluatePlan(win.best, C, set, R);
  out.refinedGain = win.refinedGain;
  out.coreCount = win.scope === "all" ? 0 : win.coreCount;
  out.baselineSched = base.sched; out.baseline = evaluatePlan(base.sched, C, set, R);
  if (set.scope === "both") {
    out.baseFrom = base.scope; out.baseCoreCount = base.coreCount || 0;
    out.fixedTotals = { core: fixedBy.core ?? -Infinity, all: fixedBy.all ?? -Infinity };
  }
  out.orderTotals = found.map(f => f.v);
  out.done = true;
}

// 「両方試す」:engine の bothGen(optimizer-core.js 1268行目)と同じ探索。主要な役から始める探索と全候補から始める探索を両方行い、
// 週合計(厳しい評価)が高いほうの編成を採る。ここまでは engine と同じ。
// 違うのは「5体固定の最良」(比べる元):engine は採ったほうの探索の固定の5体を使うが、ここでは2つの探索の固定の5体のうち、
// 週合計(結果に出すのと同じ時間を考えた評価。育成の入れ替え朝の減点なし)が高いほうを使う(2026-12-08 決定、T-011)
function* bothGenBest(C, set, R, effort, out) {
  const a = {}, b = {};
  for (const r of fullGen(C, Object.assign({}, set, { scope: "core" }), R, effort, a)) yield { p: r.p * 0.48, msg: "（1/2）" + r.msg };
  for (const r of fullGen(C, Object.assign({}, set, { scope: "all" }), R, effort, b)) yield { p: 0.48 + r.p * 0.48, msg: "（2/2）" + r.msg };
  const w = strictTotal(a.best, C, set, R) >= strictTotal(b.best, C, set, R) ? a : b;
  yield { p: 0.99, msg: "よいほうを選んでいます…" };
  Object.assign(out, w);
  // 5体固定の最良:2つの探索の固定の5体を、結果と同じ評価で比べる
  const fixedTotal = o => {
    if (!o.baselineSched) return -Infinity;
    PKO.trainSwapOff(true);
    try { const tl = timelinePlan(o.baselineSched, C, set, R, o.baseline || evaluatePlan(o.baselineSched, C, set, R), 8000); return tl.sim.berryE + tl.sim.skillE + tl.dish.value; }
    finally { PKO.trainSwapOff(false); }
  };
  const fa = fixedTotal(a), fb = fixedTotal(b), base = fa >= fb ? a : b;
  out.baseline = base.baseline; out.baselineSched = base.baselineSched;
  out.baseFrom = base === a ? "core" : "all"; out.baseCoreCount = a.coreCount || 0;
  out.fixedTotals = { core: fa, all: fb };
  out.done = true;
}

// 条件タブの時刻と料理の大成功の基本の確率を、engine に渡す。
// engine のファイルは変えず、読み込んだ engine の値(STEP_LIST・ENERGY.greatSuccess)をこの Worker の中だけで差し替える。
// 刻み(STEP_LIST)は曜日ごとの段取り(js/settings.js の PKO.weekPlanOf・weekStepsOf)から作る(T-012)。
// 既定の時刻(起床の1・7・13時間後に料理、15.5時間後に就寝、編成替えは起床・中間・就寝)と10%なら、元ツールと同じ値のまま
function applyTimesAndRate(cond, plan) {
  plan = plan || PKO.weekPlanOf(cond);
  if (!plan.ok) throw new Error(plan.error);
  const t = plan.days[0];   // engine の SIM_BLOCKS・MEAL_T は月曜の値にしておく(計算には STEP_LIST を使う)
  SIM_BLOCKS[0].len = t.swapT[1] - t.swapT[0];
  SIM_BLOCKS[1].len = t.swapT[2] - t.swapT[1];
  SIM_BLOCKS[2].len = t.nextWakeH - t.swapT[2];
  for (let k = 0; k < 3; k++) MEAL_T[k] = t.mealT[k];
  STEP_LIST = PKO.weekStepsOf(plan);
  const G = ENERGY.greatSuccess, base = PKO.ccBaseOf(cond);
  const sundayAdd = G.sundayRate - G.baseRate;   // 元ツールのデータでは +20%
  G.baseRate = base;
  G.sundayRate = Math.min(1, base + sundayAdd);
}

// 元ツールの renderOptResult(optimizer.js 2283行目)の計算部分をデータで返す
function buildResult(search, C, Cid, set, R, warnings, cond) {
  const best = search.bestEv, base0 = search.baseline || search.bestEv;
  const tl = timelinePlan(search.best, C, set, R, best, 30000);
  const tlBase = (search.baselineSched && search.baselineSched !== search.best) ? timelinePlan(search.baselineSched, C, set, R, base0, 8000) : tl;
  const sim = tl.sim, dish = tl.dish;
  // 育成の入れ替え朝の育成チーム(案A)は、計算のときだけ候補の後ろに足している(番号は C.length から)
  const CA = PKO.trainAllC(C, set), CidA = CA === C ? Cid : Cid.concat(set.trainTeamIds || []);
  const bestTotal = sim.berryE + sim.skillE + dish.value;
  const baseTotal = tlBase.sim.berryE + tlBase.sim.skillE + tlBase.dish.value;
  const dayTot = [0, 1, 2, 3, 4, 5, 6].map(d => sim.dayE[d] + dish.mealE[3 * d] + dish.mealE[3 * d + 1] + dish.mealE[3 * d + 2]);
  const cc = PKO.ccExpect(sim.acc, ENERGY.greatSuccess, ENERGY.cookingChance.capPercent);

  // 料理(21食)
  const P = dish.P || new Array(21).fill(-1);
  const meals = P.map((j, m) => ({
    m, recipe: j >= 0 ? dish.R[j].jp : null, label: j >= 0 ? dish.R[j].label : null, genre: j >= 0 ? dish.R[j].genre : null,
    energy: dish.mealE ? dish.mealE[m] : 0, baseEnergy: j >= 0 ? dish.Edish[j] : 0,
    mu: dish.gs.mu[m], p: dish.gs.p[m], cap: dish.caps[m],
    ccAdd: sim.acc[m], ccStack: cc.stack[m], ccAfter: cc.after[m]
  }));
  const planned = P.filter(j => j >= 0).length;
  const toCook = 21 - (set.rebuild ? set.rebuild.startMeal : 0);   // 立て直しでは、過ぎたごはんは数えない(T-014)
  if (set.rebuild) { if (planned < toCook - 0.5) warnings.push(`集まる食材と今の在庫では、残り${toCook}食のうち${planned}食分しか作れません。食材を集める編成・なべ容量を見直してください`); }
  else if (planned < 20.5) warnings.push(`その食事の時点までに集まった食材が足りず、${planned}食分しか作れません。週末備蓄を増やすか、食材を集める編成・なべ容量を見直してください`);

  // 食材の集計(元ツールの ingTableHtml と同じ数え方)
  const cnt = new Map();
  P.forEach(j => { if (j >= 0) cnt.set(j, (cnt.get(j) || 0) + 1); });
  const usedR = new Array(KN).fill(0);
  for (const [j, n] of cnt) for (let k = 0; k < KN; k++) usedR[k] += n * dish.R[j].need[k];
  const useStock = set.stockTotal > 0 && dish.stock;
  const cols = CA.map((_, i) => i).filter(i => sim.onHours[i] > 0);
  const ingRows = [];
  for (let k = 0; k < KN; k++) {
    const per = cols.map(i => sim.by[i][k]);
    const st = useStock ? dish.stock[k] : 0;
    const total = per.reduce((a, b) => a + b, 0) + st;
    if (total < 0.5 && usedR[k] + dish.extra[k] < 0.5) continue;
    ingRows.push({ k, name: ING_NAMES[k], per, stock: st, total, usedR: usedR[k], usedE: dish.extra[k], short: usedR[k] - total });
  }
  ingRows.sort((a, b) => b.total - a.total);

  const pokes = CA.map((c, i) => ({
    i, id: CidA[i], trainee: i >= C.length, label: c.label, name: c.name, level: c.level, category: c.category, type: c.pokemon.type,
    skillType: c.skillType, kind: c.kind, slEff: c.slEff, approx: c.approx, bbGreat: c.bbGreat, val: c.val,
    isFav: c.isFav, isMain: c.isMain, cc: c.kind === "cc" || c.kind === "assist" || c.kind === "advance", pot: c.kind === "pot" || c.kind === "advance",
    hours: sim.onHours[i], genkiAvg: sim.onHours[i] > 0 ? sim.eSum[i] / sim.onHours[i] : 0, helps: sim.helpsTot[i]
  }));

  // 育成チームでの同期(T-012):同期ごとの、その直前に場にいるチーム(ふつうは寝ていたチーム)の げんきの見込み
  //  [{ day(タブの曜日), mday(同期する暦の曜日。7は次の週の月曜), no(同期1回目・2回目), role, clock(同期の時刻、分), score, ok, short,
  //     members:[{ i, bed(寝るとき), wake(起きたとき), meal(朝ごはんの刻みの後), heal(ためたスキルの回復), genki(同期の直前), ok }] }]
  const trainSwap = sim.trainSwap ? sim.trainSwap.map(t => ({
    day: t.day, mday: t.mday, no: t.no, role: t.role, clock: t.clock, score: t.score, ok: t.ok, short: t.short,
    members: t.members.map(m => ({ i: m.i, bed: m.bed, wake: m.wake, meal: m.meal, heal: m.heal, genki: m.genki, ok: m.ok }))
  })) : null;
  const plan = set.plan, DN = PKO.DAY_NAMES, clockOf = m => PKO.clockStr(m).replace(/^0/, "");
  const whenOf = t => `${t.mday > 6 ? "次の週の" : ""}${DN[t.mday % 7]}曜 ${clockOf(t.clock)}`;
  if (trainSwap) {
    for (const t of trainSwap) {
      if (t.ok) continue;
      const low = t.members.reduce((a, m) => m.genki < a.genki ? m : a);
      warnings.push(`育成チームでの同期:${whenOf(t)}(${DN[t.day]}曜の${t.role === "night" ? "夜の睡眠" : "昼寝"})の前に、場にいるチームの全員を元気${PKO.TRAIN_OK}以上にできる編成が見つかりませんでした(いちばん低い子:${CA[low.i].label} ${Math.floor(low.genki)})`);
    }
    if (!set.trainTeam) warnings.push("育成チームでの同期:育成チームを入れている時間(10〜30分)は、点とみなして計算しています");
  }
  // 睡眠の同期(T-013・T-012):計算に使ったスコアと、その理由。「毎日同じ」なら前の版と同じ文、曜日ごとなら曜日をつける
  const SS = PKO.sleepSyncOf(set);
  const dayList = f => plan.days.map((t, d) => f(t, d) ? DN[d] : null).filter(Boolean);
  const napOf = t => t.syncs.find(s => s.role === "nap"), nightOf = t => t.syncs.find(s => s.role === "night");
  const lowNap = dayList(t => { const x = napOf(t); return x && x.score === 0; });
  const capped = dayList(t => { const x = nightOf(t); return x && x.score < x.raw; });
  if (!plan.perDay) {
    if (lowNap.length) warnings.push(`昼寝の睡眠スコアが${PKO.NAP_MIN_SCORE}未満(1時間30分より短い睡眠)のため、昼寝の同期では元気が回復しない計算です`);
    if (capped.length) warnings.push(`睡眠スコアは1日100までのため、夜の睡眠のスコアは、昼寝(${SS.nap.eff})の残りの${SS.night.eff}で計算しています`);
  } else {
    if (lowNap.length) warnings.push(`${lowNap.join("・")}曜:昼寝の睡眠スコアが${PKO.NAP_MIN_SCORE}未満(1時間30分より短い睡眠)のため、昼寝の同期では元気が回復しない計算です`);
    if (capped.length) warnings.push(`${capped.join("・")}曜:睡眠スコアは1日100までのため、夜の睡眠(同期2回目)のスコアは「100 − 昼寝」で計算しています`);
  }

  return {
    engine: PKO.ENGINE_VERSION, seed: 20261110, at: Date.now(),
    total: bestTotal, baseTotal, gain: baseTotal > 0 ? (bestTotal / baseTotal - 1) * 100 : 0,
    breakdown: { berry: sim.berryE, skill: sim.skillE, recipe: dish.recipeVal || 0, extra: dish.extraVal || 0 },
    sched: PKO.trainSchedOf(search.best, C, set).map(b => b.slice()), baselineSched: search.baselineSched ? search.baselineSched[0].slice() : null,
    pokes, meals, dayTot, dayE: Array.from(sim.dayE),
    ing: { cols, rows: ingRows, useStock: !!useStock },
    extraList: dish.extra.map((v, k) => [ING_NAMES[k], v]).filter(x => x[1] >= 0.5),
    stockPlan: (set.stockTotal > 0 && !set.stockManual && dish.stock) ? dish.stock.map((v, k) => [ING_NAMES[k], v]).filter(x => x[1] >= 0.5) : null,
    stockN: set.stockN,
    warnings, genre: set.genre, teamSize: set.teamSize,
    trainSwap, trainTeam: CA === C ? null : CA.map((_, i) => i).filter(i => i >= C.length),
    // 「両方試す」のとき:2つの探索の5体固定の週合計と、比べる元に使ったほう("core" / "all")。ほかの範囲では null
    fixedTotals: search.fixedTotals || null, baseFrom: search.baseFrom || null,
    // 「毎日同じ」の睡眠の同期:{ night, nap } それぞれ { on, at, score(入れた値), eff(計算に使ったスコア) }
    sleepSync: SS,
    // 同期ごとの回復(最良の編成で):[{ d(刻みの日), t(その日の起床からの時間), day(タブの曜日), no(同期1回目・2回目), night(夜の睡眠か), score, team(直前に場にいたチーム), train(育成チームで同期), up:[[番号, 前, 後]](元気が変わった子) }]
    syncLog: sim.syncLog || null,
    condSnapshot: cond
  };
}

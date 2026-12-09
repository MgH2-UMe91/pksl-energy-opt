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
  const set = PKO.buildSettings(cond, msg.recipeLv, msg.stock, { TYPE_NAMES, ING_NAMES });
  campTicket = !!cond.camp;
  sleepTap = !!cond.sleepTap;
  applyTimesAndRate(cond, set.plan);   // 時刻・編成替え・睡眠の同期が正しくなければ、ここで理由を返す(T-012)
  if (set.stockTotal > PKO.STOCK_MAX) throw new Error(`週末備蓄の合計が${PKO.STOCK_MAX}個を超えています(${set.stockTotal}個)`);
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
  saved.forEach((s, i) => { const c = s && prepCandidate(s, set); if (c) { C.push(c); Cid.push(ids[i]); } });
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
  const gen = (set.scope === "both" ? bothGenBest : fullGen)(C, set, R, effort, search);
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
  try { return buildResult(search, C, Cid, set, R, warnings, cond); }
  finally { PKO.teamRuleOff(false); PKO.trainSwapOff(false); }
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
  if (planned < 20.5) warnings.push(`その食事の時点までに集まった食材が足りず、${planned}食分しか作れません。週末備蓄を増やすか、食材を集める編成・なべ容量を見直してください`);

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

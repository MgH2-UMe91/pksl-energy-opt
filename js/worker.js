/* 最適化の Worker。engine(元ツールの計算)を読み込み、元ツールの runOptimizer → renderOptResult と同じ手順で計算する。
 * 画面 → Worker: { type:"start", candidates, cond, recipeLv, stock }, { type:"cancel" }(画面側で terminate する)
 * Worker → 画面: { type:"progress", p, msg, best }, { type:"done", result }, { type:"error", message } */
"use strict";
// 1匹ごとの数値は、にとよんツールの計算(nito/nito-calc.js・nito-db.js・nito-prep.js)に置き換える。
// 1週間の流れは元ツールの写し(nito-sim.js)で、料理のたびの げんき回復と睡眠中にためるスキルの数え方だけ、にとよんに合わせる。編成の探し方・料理は元ツールのまま
importScripts("../nito/nito-calc.js", "../engine/calc.js", "../engine/optimizer-core.js", "defs.js", "settings.js", "convert.js", "nito-db.js", "nito-prep.js", "nito-sim.js", "team-rule.js");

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
    PKO.useTeamRule();   // 伝説・幻は1チームに1匹まで(ラティアス+ラティオスは2匹まで)
  })();
  return dataReady;
}

onmessage = async ev => {
  const msg = ev.data || {};
  if (msg.type !== "start") return;
  try {
    await loadData();
    const result = run(msg);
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
  applyTimesAndRate(cond);
  if (set.stockTotal > PKO.STOCK_MAX) throw new Error(`週末備蓄の合計が${PKO.STOCK_MAX}個を超えています(${set.stockTotal}個)`);
  if (set.ex.mode !== "normal" && new Set([set.ex.main, set.ex.sub1, set.ex.sub2]).size < 3) throw new Error("EXモードのメイン・サブのきのみは、3つとも違うタイプにしてください");
  const saved = (msg.candidates || []).map(x => PKS.sanitizeSaved(x)).filter(Boolean);
  const ids = (msg.candidates || []).map(x => x.id);
  if (!saved.length) throw new Error("候補のポケモンがいません");
  const warnings = [];
  const C = [], Cid = [];
  saved.forEach((s, i) => { const c = prepCandidate(s, set); if (c) { C.push(c); Cid.push(ids[i]); } });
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
  const gen = (set.scope === "both" ? bothGen : fullGen)(C, set, R, effort, search);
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
  if (search.coreCount) warnings.push(`固定の5体は、主要な役(好物のきのみ・食材・料理チャンス・げんきオール)の${search.coreCount}体から選び、そのあとの入れ替えは全候補で探しました`);
  if (search.refinedGain > 0) warnings.push(`仕上げの比較で、ポケモンの入れ替えにより、週合計が約${search.refinedGain.toFixed(1)}%上がりました`);
  PKO.teamRuleOff(true);   // 結果の数値は減点なしで出す
  try { return buildResult(search, C, Cid, set, R, warnings, cond); }
  finally { PKO.teamRuleOff(false); }
}

// 条件タブの時刻と料理の大成功の基本の確率を、engine に渡す。
// engine のファイルは変えず、読み込んだ engine の値(SIM_BLOCKS の長さ・MEAL_T・ENERGY.greatSuccess)をこの Worker の中だけで差し替える。
// 既定の時刻(起床の1・7・13時間後に料理、15.5時間後に就寝)と10%なら、元ツールと同じ値のまま
function applyTimesAndRate(cond) {
  const t = PKO.timingOf(cond);
  if (!t.ok) throw new Error(t.error);
  SIM_BLOCKS[0].len = t.blockStart[1];
  SIM_BLOCKS[1].len = t.awake - t.blockStart[1];
  SIM_BLOCKS[2].len = 24 - t.awake;
  for (let k = 0; k < 3; k++) MEAL_T[k] = t.mealT[k];
  buildSteps();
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
  const cols = C.map((_, i) => i).filter(i => sim.onHours[i] > 0);
  const ingRows = [];
  for (let k = 0; k < KN; k++) {
    const per = cols.map(i => sim.by[i][k]);
    const st = useStock ? dish.stock[k] : 0;
    const total = per.reduce((a, b) => a + b, 0) + st;
    if (total < 0.5 && usedR[k] + dish.extra[k] < 0.5) continue;
    ingRows.push({ k, name: ING_NAMES[k], per, stock: st, total, usedR: usedR[k], usedE: dish.extra[k], short: usedR[k] - total });
  }
  ingRows.sort((a, b) => b.total - a.total);

  const pokes = C.map((c, i) => ({
    i, id: Cid[i], label: c.label, name: c.name, level: c.level, category: c.category, type: c.pokemon.type,
    skillType: c.skillType, kind: c.kind, slEff: c.slEff, approx: c.approx, bbGreat: c.bbGreat, val: c.val,
    isFav: c.isFav, isMain: c.isMain, cc: c.kind === "cc" || c.kind === "assist" || c.kind === "advance", pot: c.kind === "pot" || c.kind === "advance",
    hours: sim.onHours[i], genkiAvg: sim.onHours[i] > 0 ? sim.eSum[i] / sim.onHours[i] : 0, helps: sim.helpsTot[i]
  }));

  return {
    engine: PKO.ENGINE_VERSION, seed: 20261110, at: Date.now(),
    total: bestTotal, baseTotal, gain: baseTotal > 0 ? (bestTotal / baseTotal - 1) * 100 : 0,
    breakdown: { berry: sim.berryE, skill: sim.skillE, recipe: dish.recipeVal || 0, extra: dish.extraVal || 0 },
    sched: search.best.map(b => b.slice()), baselineSched: search.baselineSched ? search.baselineSched[0].slice() : null,
    pokes, meals, dayTot, dayE: Array.from(sim.dayE),
    ing: { cols, rows: ingRows, useStock: !!useStock },
    extraList: dish.extra.map((v, k) => [ING_NAMES[k], v]).filter(x => x[1] >= 0.5),
    stockPlan: (set.stockTotal > 0 && !set.stockManual && dish.stock) ? dish.stock.map((v, k) => [ING_NAMES[k], v]).filter(x => x[1] >= 0.5) : null,
    stockN: set.stockN,
    warnings, genre: set.genre, teamSize: set.teamSize,
    condSnapshot: cond
  };
}

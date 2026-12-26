/* 最適化の Worker。engine(元ツールの計算)を読み込み、元ツールの runOptimizer → renderOptResult と同じ手順で計算する。
 * 画面 → Worker: { type:"start", candidates, cond, recipeLv, stock, trainSwapTeam }, { type:"cancel" }(画面側で terminate する)
 *   trainSwapTeam(なくてよい):育成チーム(candidates と同じ形、5匹まで)。育成チームで同期する日の日中の時間帯に固定して計算する(案A。画面からは渡さない)
 *   simFix(なくてよい、テスト用):その計算の間だけ PKO.SIM_FIX を上書きする(例 { box: false } でボックスの回復を切る)
 * Worker → 画面: { type:"progress", p, msg, best }, { type:"done", result }, { type:"error", message }
 *
 * 並列の探索(T-028):"start" に parallel(手伝いの Worker の数、2以上)があると、この Worker はまとめ役になり、
 * 並びごとの searchGen(A/B)と refineGen を、画面(js/runner.js)が起こす手伝いの Worker に任せる。順位付けから先は、この Worker で行う。
 * Worker → 画面: { type:"task", id, task }, { type:"tasks-end" } / 画面 → Worker: { type:"task-progress", id, p, msg }, { type:"task-done", id, result }
 * 画面 → 手伝い: { type:"task", id, msg("start" と同じ中身), task } / 手伝い → 画面: "task-progress"・"task-done"・"error"
 * parallel がなければ、この Worker だけで順番に計算する。どちらでも結果は同じ(乱数の種・候補の並び・選ぶ順は変えない) */
"use strict";
// 1匹ごとの数値は、にとよんツールの計算(nito/nito-calc.js・nito-db.js・nito-prep.js)に置き換える。
// 1週間の流れは元ツールの写し(nito-sim.js)で、料理のたびの げんき回復と睡眠中にためるスキルの数え方だけ、にとよんに合わせる。編成の探し方・料理は元ツールのまま
importScripts("../nito/nito-calc.js", "../engine/calc.js", "../engine/optimizer-core.js", "defs.js", "settings.js", "convert.js", "nito-db.js", "nito-prep.js", "nito-sim.js", "team-rule.js", "train-swap.js", "cc-swap.js", "whistle.js", "filler.js");

let dataReady = null, origGreatSuccess = null;
function loadData() {
  if (!dataReady) dataReady = (async () => {
    const [p, e] = await Promise.all([
      fetch("../engine/pokemon_data.json").then(r => { if (!r.ok) throw new Error("pokemon_data.json " + r.status); return r.json(); }),
      fetch("../engine/energy_data.json").then(r => { if (!r.ok) throw new Error("energy_data.json " + r.status); return r.json(); })
    ]);
    ENERGY = e;
    origGreatSuccess = e && e.greatSuccess ? { baseRate: e.greatSuccess.baseRate, sundayRate: e.greatSuccess.sundayRate } : null;
    buildEnergyIndexes();
    pokemonDB = PKO.buildNitoDb(p, e);   // ポケモンのデータは、にとよんのもの
    PKO.useNito();
    PKO.useNitoSim();   // 1週間の流れ:料理の げんき回復・睡眠中のスキルを、にとよんに合わせる
    PKO.useFirstCook();   // 立て直しの料理チャンス・なべの増加は、料理を作る最初のごはんに足す(T-035)
    PKO.useTrainSwap();   // 育成チームでの同期(その前に げんき100以上。育成チームで同期しなければ何もしない)
    PKO.useTeamRule();   // 伝説・幻は1チームに1匹まで(ラティアス+ラティオスは2匹まで)
  })();
  return dataReady;
}

const pending = new Map();   // まとめ役:手伝いに頼んだ仕事(番号 → { resolve, progress })
let taskSeq = 0;
function askHelper(task, progress) {
  const id = ++taskSeq;
  return new Promise(resolve => { pending.set(id, { resolve, progress }); postMessage({ type: "task", id, task }); });
}

onmessage = async ev => {
  const msg = ev.data || {};
  if (msg.type === "task-progress" || msg.type === "task-done") {
    const t = pending.get(msg.id);
    if (!t) return;
    if (msg.type === "task-progress") { if (t.progress) t.progress(msg.p, msg.msg); }
    else { pending.delete(msg.id); t.resolve(msg.result); }
    return;
  }
  if (msg.type !== "start" && msg.type !== "task") return;
  const input = msg.type === "task" ? msg.msg : msg;
  try {
    await loadData();
    const keep = Object.assign({}, PKO.SIM_FIX);
    if (input.simFix && typeof input.simFix === "object") Object.assign(PKO.SIM_FIX, input.simFix);
    let result;
    try { result = msg.type === "task" ? runTask(input, msg.id, msg.task) : await run(input); }
    finally { Object.assign(PKO.SIM_FIX, keep); }
    postMessage(msg.type === "task" ? { type: "task-done", id: msg.id, result } : { type: "done", result });
  } catch (e) {
    postMessage({ type: "error", message: String(e && e.message || e), stack: String(e && e.stack || "") });
  }
};

// 手伝いの Worker:探索1回分(並び順 × 始め方)、仕上げ1回分、または画面の週合計の仕上げを計算する
function runTask(msg, id, task) {
  const { set, C, R, effort } = prepare(msg);
  let gen;
  if (task.kind === "search") gen = searchJob(C, set, R, task.effort != null ? task.effort : effort, task.perm, task.scope);
  else if (task.kind === "refine") gen = refineJob(task.best, C, set, R);
  else if (task.kind === "tlRefine") gen = tlRefineJob(task.best, C, set, R, task.effortName);
  else throw new Error("不明なタスク:" + task.kind);
  let last = 0;
  for (let r = gen.next(); ; r = gen.next()) {
    if (r.done) return r.value;
    const now = Date.now();
    if (now - last > 150) { last = now; postMessage({ type: "task-progress", id, p: r.value.p, msg: r.value.msg }); }
  }
}

// 元ツールの runOptimizer(optimizer.js 2825行目)と同じ準備・同じ探索
function prepare(msg) {
  const cond = PKO.normalizeCond(msg.cond);
  // 立て直し(T-014):msg.rebuild = { meal(まだ作っていない最初のごはん 0〜20), cooked, cc(積み立てた料理チャンス %), pot(なべの増加), stock(今の在庫 {食材名: 個数}), planSched(週はじめの予定の編成。番号の代わりに id) }
  // 今の在庫は手入力の備蓄として、そのごはんから使う。前の週からの持ち越しは使わず、積み立てた料理チャンスとなべの増加を最初のごはんに足す。元気は rebuild.e0(既定100)。useBoxGenki なら BOX の現在げんきを使い、未設定の子は e0
  const rbIn = msg.rebuild && typeof msg.rebuild === "object" ? msg.rebuild : null;
  const rbE0 = rbIn && Number.isFinite(Number(rbIn.e0)) ? Math.min(150, Math.max(0, Number(rbIn.e0))) : 100;
  const condCalc = rbIn ? Object.assign({}, cond, { stockInput: "manual", carryBoost: 0, carryPot: 0, carryCC: 0, carryIngs: {}, e0: rbE0 }) : cond;
  const set = PKO.buildSettings(condCalc, msg.recipeLv, rbIn ? rbIn.stock : msg.stock, { TYPE_NAMES, ING_NAMES });
  campTicket = !!cond.camp;
  sleepTap = !!cond.sleepTap;
  applyTimesAndRate(cond, set.plan);   // 時刻・編成替え・睡眠の同期が正しくなければ、ここで理由を返す(T-012)
  if (rbIn) {
    const rb = PKO.rebuildStartOf(STEP_LIST, Math.floor(Number(rbIn.meal)), !!rbIn.cooked);
    if (!rb) throw new Error("今週のごはんは、もう残っていません");
    rb.cc = Math.min(70, Math.max(0, Number(rbIn.cc) || 0)) / 100;
    rb.pot = Math.max(0, Math.floor(Number(rbIn.pot) || 0));
    // きのみゾーンの引き継ぎ(上限24%)。rbIn.zone0({ タイプ: % }) か rbIn.zone(数値=エスパー) を受ける
    const zMax = PKO.ZONE_MAX || 24, zMap = {};
    if (rbIn.zone0 && typeof rbIn.zone0 === "object") {
      for (const [zt, zv] of Object.entries(rbIn.zone0)) {
        const n = Math.min(zMax, Math.max(0, Number(zv) || 0));
        if (n > 0) zMap[zt] = n;
      }
    } else {
      const z = Math.min(zMax, Math.max(0, Number(rbIn.zone) || 0));
      if (z > 0) zMap["エスパー"] = z;
    }
    rb.zone = zMap["エスパー"] || 0;
    rb.zone0 = Object.keys(zMap).length ? zMap : null;
    if (rb.zone0) set.zone0 = rb.zone0;
    set.rebuild = rb;
  }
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
  if (cond.mode === "lapis_ex") warnings.push("ラピスラズリ湖畔EXはゲーム未実装のため、シアンの砂浜EXと同じ補正(メイン時間−20%・スキルLv+1・所持+5／好物以外+35%)で仮計算しています");
  const C = [], Cid = [], Cgenki = [];
  const Ckey = [];   // 並び順を決めるための中身の印(番号と更新時刻は入れない。T-016)
  saved.forEach((s, i) => {
    const c = s && prepCandidate(s, set);
    if (c) {
      C.push(c); Cid.push(ids[i]); Ckey.push(candKey(s));
      const g = candIn[i] && Number.isFinite(Number(candIn[i].genki)) ? Math.min(150, Math.max(0, Number(candIn[i].genki))) : null;
      Cgenki.push(g);
    }
  });
  // 候補を決まった順(レベルの高い順、同じなら中身の印の順)に並べ直す(T-005)。画面から届いた順によらず、同じ候補なら同じ結果になる
  if (ORDER_CFG.canon) {
    const o = canonOrder(C, Ckey);
    const c2 = o.map(i => C[i]), i2 = o.map(i => Cid[i]), k2 = o.map(i => Ckey[i]), g2 = o.map(i => Cgenki[i]);
    C.splice(0, C.length, ...c2); Cid.splice(0, Cid.length, ...i2); Ckey.splice(0, Ckey.length, ...k2); Cgenki.splice(0, Cgenki.length, ...g2);
  }
  if (rbIn && rbIn.useBoxGenki && Cgenki.some(g => g !== null)) {
    set.initGenki = Cgenki.map(g => g !== null ? g : rbE0);
  }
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
  return { rbIn, cond, set, C, Cid, Ckey, R, warnings, effort };
}

async function run(msg) {
  const { rbIn, cond, set, C, Cid, Ckey, R, warnings, effort } = prepare(msg);
  let search = { done: false };
  const plan = orderPlanOf(cond.effort, C.length, set.teamSize), base0 = canonOrder(C, Ckey);
  let last = 0, lastMsg = "";
  const report = r => {
    const now = Date.now();
    if (now - last > 150 || r.msg !== lastMsg) {
      last = now; lastMsg = r.msg;
      postMessage({ type: "progress", p: r.p, msg: r.msg });
    }
  };
  if (cond.effort === "deep") {
    // じっくり(deep)は、いつもの(normal)と同じ探索も一緒に行い、両方に画面の週合計の仕上げをかけたあと、
    // 週合計(ルールの減点あり)の高いほうを採る。同じ条件でじっくりがいつものに負けないようにするため
    if (msg.parallel >= 2) {
      search = await runDeepParallel(C, set, R, effort, plan, base0, report);
      postMessage({ type: "tasks-end" });
    } else {
      search = runDeepSeq(C, set, R, effort, plan, base0, report);
    }
  } else {
    if (msg.parallel >= 2) {
      await multiOrderParallel(C, set, R, plan, base0, search, report);
      postMessage({ type: "tasks-end" });
    } else {
      for (const r of multiOrderGen(C, set, R, effort, plan, base0, search)) report(r);
    }
    // 画面の週合計での仕上げ(T-022)
    last = 0;
    for (const r of tlRefineGen(search, C, set, R, cond.effort)) {
      const now = Date.now();
      if (now - last > 150) { last = now; postMessage({ type: "progress", p: r.p, msg: r.msg }); }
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
    const res = buildResult(search, C, Cid, set, R, warnings, cond, msg);
    if (set.rebuild) {
      // 週はじめの予定の編成のまま続けた場合の見込み(同じ始まり・同じ在庫で)。予定の子が候補にいなければ出さない
      let planTotal = null;
      if (Array.isArray(rbIn.planSched) && rbIn.planSched.length === 21) {
        const sc = rbIn.planSched.map(b => (Array.isArray(b) ? b : []).map(id => Cid.indexOf(id)));
        if (sc.every(b => b.length && b.every(i => i >= 0))) {
          const tl = timelinePlan(sc, C, set, R, evaluatePlan(sc, C, set, R), 30000);
          planTotal = PKO.filledWeekTotal(tl, set, R);
        }
      }
      const rb = set.rebuild;
      // 料理チャンス・なべの増加を足した食事(料理を作る最初のごはん。何も作らなければ最初のごはん。T-035)
      const fc = res.meals.findIndex((x, m) => m >= rb.startMeal && x.recipe);
      res.rebuild = { startMeal: rb.startMeal, startBlock: rb.startBlock, meal: Math.floor(Number(rbIn.meal)), cooked: !!rbIn.cooked, cc: rb.cc, pot: rb.pot, zone: rb.zone || 0, zone0: rb.zone0 || null, cookMeal: fc >= 0 ? fc : rb.startMeal, stock: Object.assign({}, rbIn.stock || {}), planTotal };
    }
    return res;
  }
  finally { PKO.teamRuleOff(false); PKO.trainSwapOff(false); }
}

// 候補の並び順を変えて何回か探す(T-016・T-005)。engine の探索は乱数の種が決まっているので、同じ入力なら同じ結果になるが、
// 候補の並び順が変わるだけで週合計が数%〜十数%動き、よい編成を取りこぼすことがある。そこで:
//  ①並び順を何通りか変えて、engine の fullGen と同じ探索(固定の5体 → 時間帯ごとの入れ替え)を、仕上げの手前まで行う。
//    「両方試す」なら、並び順ごとに主要な役から始める探索と全候補から始める探索の両方を行う
//  ②できた編成を厳しい評価(strictTotal。engine の bothGen がよいほうを選ぶのと同じ評価)で並べ、並び順ごとによいほうに仕上げ(refineGen)をかけて、いちばん高いものを採る
//  ③5体固定の最良(比べる元)は、①でできた固定の5体のうち、結果と同じ評価で週合計がいちばん高いものを採る
// 並び順(T-005、2026-12-10):候補は run で決まった順(レベルの高い順)に並べ直してある。そのうえで、
//   きのみ順(1匹だけで1週間動かしたときのきのみのエナジー)・レベル順(決まった順のまま)・スキル順(スキルのエナジーの換算。orderKeys)の順に、runs 通り試す。
//   届いた順は使わない。同じ候補なら、届いた順によらず同じ結果になる。
// 仕上げ(refineGen)は、並び順ごとに、2つの探索(主要な役から・全候補から)のよいほうにかけ、いちばん高いものを採る
//   (前は上位とも届いた順の編成だけにかけていたので、仕上げの前の評価が低かった並び順のよい編成を取りこぼしていた。2026-12-09 の測定)
// runs:並び順の数
// refine: false は、並び順ごとの仕上げ(refineGen)をかけない。「さっと」(quick、T-028)だけ。画面の週合計での仕上げは TL_REFINE で軽くする
const ORDER_PLAN = { quick: { runs: 3, refine: false }, fast: { runs: 3 }, normal: { runs: 3 }, deep: { runs: 3 } };
// 候補が多いと、1回の探索が重くなる。候補の数で並び順の数を減らす(ORDER_N:[この数まで, 並び順の数])。それより多ければ1通り(きのみ順)。
// 2026-12-10 の測定(本人の設定):100匹は、じっくりなら1通りでも3通りと同じ週合計(157秒・447秒)、ふつうは1通りで 6,469,259・2通りで 6,527,703(155秒・296秒)。
// 54匹は、レベル順がないと固定の5体がよくならない(1通り 5,902,179、3通り 6,397,878)
const ORDER_N = [[60, 3], [89, 2]];
// 測る・試す用の切り替え(テストと測定のスクリプトが上書きする)。canon:決まった順に並べ直す、refineAll:並び順ごとに仕上げる、
// kinds:並び順の種類と順番、old:前の版(届いた順・決まった順・逆順、仕上げは上位 top と届いた順)、orderN:ORDER_N の代わり、restarts(effort):固定の5体を探す回数
const ORDER_CFG = { canon: true, refineAll: true, kinds: ["berry", "level", "skill"], old: false, top: { fast: 1, normal: 1, deep: 2 } };
function orderPlanOf(effortName, n, teamSize) {
  const p = ORDER_PLAN[effortName] || ORDER_PLAN.normal;
  const top = ORDER_CFG.top[effortName] || 1;
  const refine = p.refine !== false;
  if (n <= (teamSize || TEAM_SIZE)) return { runs: 1, top, refine };   // 候補が5体以下なら、並び順で結果は変わらない
  const lim = (ORDER_CFG.orderN || ORDER_N).find(([max]) => n <= max);
  return { runs: Math.min(p.runs, lim ? lim[1] : 1), top, refine };
}
// 決まった順:レベルの高い順、同じなら中身の印の順。画面から届いた並び順によらず、同じ候補なら同じ順になる
// 現在げんき・性別は並び順(=探索の結果)に影響させない。げんきを変えただけで週の結果が変わらないように
function candKey(s) { const o = Object.assign({}, s); delete o.id; delete o.updatedAt; delete o.createdAt; delete o.pin; delete o.genki; delete o.sex; return JSON.stringify(o); }
function canonOrder(C, Ckey) {
  return C.map((_, i) => i).sort((a, b) => (C[b].level - C[a].level) || (Ckey[a] < Ckey[b] ? -1 : Ckey[a] > Ckey[b] ? 1 : a - b));
}
// 前の版の並び順(届いた順・決まった順・逆順・固定の種で混ぜた順)。ORDER_CFG.old のときだけ使う(比べる用)
function orderPermsOld(base, runs) {
  const n = base.length, perms = [], seen = new Set();
  const add = p => { const k = p.join(","); if (!seen.has(k)) { seen.add(k); perms.push(p); } };
  add(Array.from({ length: n }, (_, i) => i));
  add(base.slice());
  add(base.slice().reverse());
  for (let k = 2; perms.length < runs && k < runs + 20; k++) {
    const rnd = makeRng(20261110 + k), a = base.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    add(a);
  }
  return perms.slice(0, runs);
}
// 並び順の物差し(T-005)。どれも C の番号ごとの値(大きいほど先)
//   berry:その子だけで1週間(21の時間帯ずっと)動かしたときのきのみのエナジー
//   skill:その子だけで動かしたときの、スキルのエナジー + スキルで増えた食材 × 食材の基礎エナジー
//         + 料理チャンスの積み上げ × (大成功の倍率 − 1) × そのごはんで作れるいちばん高い料理のエナジーの目安(レシピLvとフィールドボーナス込み、食材の数は見ない)。
//         チームに効くスキル(げんきオール・エール・いやしのはどう・おてつだいブースト/サポート・きのみバースト・りゅうせいぐん・料理パワーアップ・コピー)は、
//         1匹では見えないので、きのみ順の上位4匹(自分を除く)と組ませた5体固定の週合計の、スキルあり・なしの差にする
const TEAM_SKILLS = new Set(["all", "cheer", "heal2", "boost", "helpSup", "bb", "bbGroup", "pot", "copy"]);
function orderKeys(C, set, R) {
  const n = C.length, berry = new Float64Array(n), skill = new Float64Array(n), G = ENERGY.greatSuccess;
  const one = (i, CC) => simulate(Array.from({ length: 21 }, () => [i]), CC, set, false);
  const off = i => { const C0 = C.slice(); C0[i] = Object.assign({}, C[i], { kind: null }); return C0; };
  const caps = mealCapacities(new Float64Array(21), set);
  const lvB = r => ENERGY.recipeLevelBonusPercent[Math.min(ENERGY.recipeLevelBonusPercent.length, Math.max(1, (set.recipeLvMap && set.recipeLvMap[r.jp] != null ? set.recipeLvMap[r.jp] : set.recipeLv))) - 1] / 100;
  const refMeal = Array.from(caps, cap => { let v = 0; for (const r of R) if (r.count <= cap) v = Math.max(v, r.lv0 + Math.round(r.lv0 * lvB(r))); return v * (1 + set.field) * (set.dishMul || 1); });
  const sims = [];
  for (let i = 0; i < n; i++) { sims[i] = one(i, C); berry[i] = sims[i].berryE; }
  const byBerry = Array.from({ length: n }, (_, i) => i).sort((a, b) => berry[b] - berry[a] || a - b);
  for (let i = 0; i < n; i++) {
    const c = C[i];
    if (!c.kind) continue;
    if (TEAM_SKILLS.has(c.kind)) {
      const t = [i].concat(byBerry.filter(j => j !== i).slice(0, Math.max(0, (set.teamSize || TEAM_SIZE) - 1)));
      const sc = Array.from({ length: 21 }, () => t.slice());
      skill[i] = evaluatePlan(sc, C, set, R).total - evaluatePlan(sc, off(i), set, R).total;
      continue;
    }
    const s1 = sims[i], s0 = one(i, off(i));
    let v = s1.skillE + (s1.berryE - s0.berryE);
    for (let k = 0; k < KN; k++) v += (s1.supply[k] - s0.supply[k]) * ING_BASE[k];
    for (let m = 0; m < 21; m++) v += (s1.acc[m] - s0.acc[m]) * ((Math.floor(m / 3) === 6 ? G.sundayMultiplier : G.multiplier) - 1) * refMeal[m];
    skill[i] = v;
  }
  return { berry, skill };
}
function orderPerms(C, set, R, runs) {
  const n = C.length, level = Array.from({ length: n }, (_, i) => i);
  const kinds = ORDER_CFG.kinds.slice(0, Math.max(1, runs));
  const keys = kinds.some(k => k !== "level") ? orderKeys(C, set, R) : null;
  const by = k => level.slice().sort((a, b) => keys[k][b] - keys[k][a] || a - b);
  const perms = [], seen = new Set();
  for (const k of kinds) { const p = k === "level" ? level.slice() : by(k), s = p.join(","); if (!seen.has(s)) { seen.add(s); perms.push(p); } }
  return perms;
}
// 時間帯ごとの入れ替え(createSearch)を探す回数の倍率(T-035、2026-12-19)。engine の回数(100・1500 × 細かさ)のままだと、
// 始める固定の5体しだいで行き着く先が大きく変わり、EX 食材の週などで良い編成を見落とす(本人の BOX・EX ほのお/みず/こおり・はやおきで 6,833,026 → 7,126,693)
const SWAP_ITERS_MUL = 3;
// engine の fullGen(optimizer-core.js 1191行目)の写しから、最後の仕上げ(refineGen)を抜いたもの。乱数の種は engine と同じ。入れ替えを探す回数だけ SWAP_ITERS_MUL 倍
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
  // 固定の5体を探す段階は、育成チーム同期の減点を外す(T-001/T-016: searchGen でも train-swap.js の fixedPhase を効かせる)
  if (PKO.setTrainSwapFixedPhase) PKO.setTrainSwapFixedPhase(true);
  try {
    if (n <= size) {
      team = base.slice(0, size);
      teamV = evalTeam(team);
    } else {
      // 固定の5体を探す回数(T-005):週合計は固定の5体のよさで大きく変わる(本人の BOX で、ふつうの2回は 5,146,061、6回は 6,117,609)。
      // ふつうもじっくりと同じ6回、速いは2回にする。時間帯ごとの入れ替え(createSearch)の回数は、探索の細かさのまま
      const restarts = ORDER_CFG.restarts ? ORDER_CFG.restarts(effort) : effort >= 1 ? Math.max(6, Math.round(2 * effort)) : 2;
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
  } finally {
    if (PKO.setTrainSwapFixedPhase) PKO.setTrainSwapFixedPhase(false);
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
  const sp = createSearch(Cp, set, R, { init: team.map((_, k) => k), phase1Iters: Math.max(1, Math.round(100 * SWAP_ITERS_MUL * effort)), phase2Iters: Math.max(1, Math.round(1500 * SWAP_ITERS_MUL * effort)), seed: 20261110 });
  while (!sp.done) {
    sp.step(3);
    yield { p: 0.5 + 0.5 * sp.progress(), msg: "時間帯ごとの入れ替えを探しています…" };
  }
  out.best = sp.best.map(b => b.map(k => poolIdx[k]));
  out.baselineSched = fixed(team);
  out.done = true;
}
// 探す仕事の一覧:並び順 k × 始め方 s(この順に結果をまとめる)
function orderJobs(C, set, R, plan, base0) {
  const perms = ORDER_CFG.old ? orderPermsOld(base0, plan.runs) : orderPerms(C, set, R, plan.runs);
  const scopes = set.scope === "both" ? ["core", "all"] : [set.scope];
  const jobs = [];
  for (let k = 0; k < perms.length; k++) for (const scope of scopes) jobs.push({ k, perm: perms[k], scope });
  return { perms, scopes, jobs };
}
// 探索1回分:searchGen と、その編成の評価。ほかの回の結果は使わないので、別の Worker で動かせる
function* searchJob(C, set, R, effort, perm, scope) {
  const n = C.length, Ck = perm.map(i => C[i]), o = {};
  // この回の番号(並べ替えた候補の番号)を、元の候補の番号に戻す。育成チーム(C.length から後ろ)はそのまま
  const back = sc => sc.map(b => b.map(j => j < n ? perm[j] : j));
  yield* searchGen(Ck, Object.assign({}, set, { scope }), R, effort, o);
  const best = back(o.best), baselineSched = back(o.baselineSched);
  // 5体固定の週合計:結果に出すのと同じ時間を考えた評価(育成の入れ替え朝の減点なし)。bothGenBest の fixedTotal と同じ
  const fixedTotal = sc => {
    PKO.trainSwapOff(true);
    try { return PKO.filledWeekTotal(timelinePlan(sc, C, set, R, evaluatePlan(sc, C, set, R), 8000), set, R); }
    finally { PKO.trainSwapOff(false); }
  };
  return { best, baselineSched, coreCount: o.coreCount, v: strictTotal(best, C, set, R), bv: fixedTotal(baselineSched) };
}
// 探索の結果を、仕事の順にまとめる(まだ終わっていない回は null。飛ばす)
function collectSearches(jobs, results) {
  const sameSched = (a, b) => a.length === b.length && a.every((blk, i) => blk.length === b[i].length && blk.every((v, q) => v === b[i][q]));
  const found = [], fixedBy = {};
  let base = null;
  jobs.forEach(({ k, scope }, j) => {
    const r = results[j];
    if (!r) return;
    const dup = found.find(f => sameSched(f.best, r.best));
    if (dup) dup.first = dup.first || k === 0;
    else found.push({ best: r.best, v: r.v, scope, coreCount: r.coreCount, first: k === 0, k });
    if (!(fixedBy[scope] >= r.bv)) fixedBy[scope] = r.bv;
    if (!base || r.bv > base.v) base = { sched: r.baselineSched, v: r.bv, scope, coreCount: r.coreCount };
  });
  return { found, fixedBy, base };
}
// 仕上げをかける編成:並び順ごとに、よいほう(仕上げの前の評価)。前の版(ORDER_CFG.old)は上位 top と届いた順(1回目)の編成
function topOf(found, plan) {
  found.sort((a, b) => b.v - a.v);
  if (!plan.refine) return [];
  return ORDER_CFG.old || !ORDER_CFG.refineAll ? found.filter((f, i) => i < Math.max(1, plan.top) || f.first)
    : found.filter((f, i) => found.findIndex(g => g.k === f.k) === i);
}
// 仕上げ1回分
function* refineJob(best, C, set, R) {
  const s = { best: best.map(b => b.slice()) };
  for (let g = refineGen(s, C, set, R), r = g.next(); !r.done; r = g.next()) yield { p: Math.min(1, r.value || 0), msg: "全候補で入れ替えを試しています…" };
  return { best: s.best, refinedGain: s.refinedGain || 0, v: s.refinedGain > 0 ? strictTotal(s.best, C, set, R) : null };
}
// いちばん高いものを採って、結果にする
function finishOrder(C, set, R, out, found, base, fixedBy, top, refined) {
  // 仕上げをかけないとき(「さっと」)は、仕上げの前の評価がいちばん高い編成を採る(found は topOf で高い順に並んでいる)
  let win = top.length ? null : { best: found[0].best, refinedGain: 0, scope: found[0].scope, coreCount: found[0].coreCount };
  top.forEach((f, t) => {
    const s = refined[t], v = s.refinedGain > 0 ? s.v : f.v;
    if (!win || v > win.v) win = { best: s.best, v, refinedGain: s.refinedGain, scope: f.scope, coreCount: f.coreCount };
  });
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
// この Worker だけで順番に探す
function* multiOrderGen(C, set, R, effort, plan, base0, out) {
  const { jobs } = orderJobs(C, set, R, plan, base0), P1 = plan.refine ? 0.65 : 0.97;   // 進み具合:①に65%、②に35%(仕上げがなければ①だけ)
  const results = [];
  for (let j = 0; j < jobs.length; j++) {
    const tag = `探索 ${j + 1}/${jobs.length}:`;
    const g = searchJob(C, set, R, effort, jobs[j].perm, jobs[j].scope);
    let r = g.next();
    for (; !r.done; r = g.next()) yield { p: P1 * (j + r.value.p) / jobs.length, msg: tag + r.value.msg };
    results.push(r.value);
  }
  // ② 仕上げをかけて、いちばん高いものを採る
  const { found, fixedBy, base } = collectSearches(jobs, results);
  const top = topOf(found, plan), refined = [];
  for (let t = 0; t < top.length; t++) {
    const tag = top.length > 1 ? `仕上げ ${t + 1}/${top.length}:` : "仕上げ:";
    const g = refineJob(top[t].best, C, set, R);
    let r = g.next();
    for (; !r.done; r = g.next()) yield { p: P1 + (1 - P1) * (t + r.value.p) / top.length, msg: tag + r.value.msg };
    refined.push(r.value);
  }
  finishOrder(C, set, R, out, found, base, fixedBy, top, refined);
}
// 手伝いの Worker で同時に探す(T-028)。並び順の A と B がそろったら、その並び順の仕上げを先に始める。
// 仕上げの結果は、渡した編成だけで決まる。そろってから順番の計算と同じ選び方をして、先に始めた分に当てはまらないものは、そのとき頼む
async function multiOrderParallel(C, set, R, plan, base0, out, report) {
  const { perms, scopes, jobs } = orderJobs(C, set, R, plan, base0), P1 = plan.refine ? 0.65 : 0.97;
  const results = jobs.map(() => null), jobP = jobs.map(() => 0), refines = new Map();
  let done = 0, shown = 0, searchMsg = "固定の5体を探しています…";
  const progress = () => {
    const ps = [...refines.values()].map(x => x.p).sort((a, b) => b - a).slice(0, perms.length);
    const p = P1 * jobP.reduce((a, b) => a + b, 0) / jobs.length + (1 - P1) * ps.reduce((a, b) => a + b, 0) / perms.length;
    shown = Math.max(shown, Math.min(1, p));
    report({ p: shown, msg: done < jobs.length ? `探索 ${done}/${jobs.length} 完了:${searchMsg}` : "仕上げ:全候補で入れ替えを試しています…" });
  };
  const refine = best => {
    const key = JSON.stringify(best);
    let x = refines.get(key);
    if (!x) {
      x = { p: 0 };
      refines.set(key, x);
      x.result = askHelper({ kind: "refine", best }, p => { x.p = p; progress(); }).then(r => { x.p = 1; progress(); return r; });
    }
    return x.result;
  };
  progress();
  await Promise.all(jobs.map((job, j) =>
    askHelper({ kind: "search", perm: job.perm, scope: job.scope }, (p, m) => { jobP[j] = p; searchMsg = m; progress(); }).then(r => {
      results[j] = r; jobP[j] = 1; done++;
      if (plan.refine && done < jobs.length && jobs.every((o, i) => o.k !== job.k || results[i])) {
        const early = topOf(collectSearches(jobs, results).found, plan).find(f => f.k === job.k);
        if (early) refine(early.best);
      }
      progress();
    })));
  const { found, fixedBy, base } = collectSearches(jobs, results);
  const top = topOf(found, plan);
  const refined = await Promise.all(top.map(f => refine(f.best)));
  finishOrder(C, set, R, out, found, base, fixedBy, top, refined);
}
// 画面の週合計(ルールの減点あり)。tlRefineGen が動かなかったとき(候補5体以下など)の比較にも使う
function tlTotal(sched, C, set, R) {
  const tl = timelinePlan(sched, C, set, R, evaluatePlan(sched, C, set, R), TL_REFINE.iters);
  return tl.sim.berryE + tl.sim.skillE + tl.dish.value;
}
function pickBetterSearch(searchDeep, searchNormal, C, set, R) {
  const vDeep = searchDeep.tlRefine ? searchDeep.tlRefine.after : tlTotal(searchDeep.best, C, set, R);
  const vNormal = searchNormal.tlRefine ? searchNormal.tlRefine.after : tlTotal(searchNormal.best, C, set, R);
  return vNormal > vDeep ? searchNormal : searchDeep;
}
// じっくり(deep)の順番実行(コアが1つのとき):deep と normal をそれぞれ探索・仕上げして高いほうを採る
function runDeepSeq(C, set, R, effortDeep, planDeep, base0, report) {
  const searchDeep = { done: false }, searchNormal = { done: false };
  const planNormal = orderPlanOf("normal", C.length, set.teamSize), effortNormal = PKO.EFFORT.normal;
  for (const r of multiOrderGen(C, set, R, effortDeep, planDeep, base0, searchDeep)) report({ p: 0.55 * r.p, msg: r.msg });
  for (const r of tlRefineGen(searchDeep, C, set, R, "deep")) report({ p: 0.55 + 0.15 * ((r.p - 0.97) / 0.03), msg: r.msg });
  for (const r of multiOrderGen(C, set, R, effortNormal, planNormal, base0, searchNormal)) report({ p: 0.70 + 0.22 * r.p, msg: r.msg });
  for (const r of tlRefineGen(searchNormal, C, set, R, "normal")) report({ p: 0.92 + 0.08 * ((r.p - 0.97) / 0.03), msg: r.msg });
  return pickBetterSearch(searchDeep, searchNormal, C, set, R);
}
// じっくり(deep)の並列実行:deep と normal の探索・仕上げ・画面の週合計の仕上げを手伝いの Worker にまとめて任せる。
// 集計と選び方は runDeepSeq と同じなので、順番実行とまったく同じ結果になる
async function runDeepParallel(C, set, R, effortDeep, planDeep, base0, report) {
  const planNormal = orderPlanOf("normal", C.length, set.teamSize);
  const groups = [
    { effortName: "deep", effort: effortDeep, plan: planDeep, search: { done: false } },
    { effortName: "normal", effort: PKO.EFFORT.normal, plan: planNormal, search: { done: false } }
  ];
  for (const g of groups) {
    const oj = orderJobs(C, set, R, g.plan, base0);
    g.perms = oj.perms; g.jobs = oj.jobs;
    g.results = oj.jobs.map(() => null); g.jobP = oj.jobs.map(() => 0);
    g.tlP = 0;
  }
  const totalJobs = groups.reduce((a, g) => a + g.jobs.length, 0);
  const totalPerms = groups.reduce((a, g) => a + g.perms.length, 0);
  const refines = new Map();
  let doneJobs = 0, shown = 0, searchMsg = "固定の5体を探しています…";
  const progress = () => {
    const sSum = groups.reduce((a, g) => a + g.jobP.reduce((x, y) => x + y, 0), 0) / Math.max(1, totalJobs);
    const rPs = [...refines.values()].map(x => x.p).sort((a, b) => b - a).slice(0, totalPerms);
    const rSum = rPs.reduce((a, b) => a + b, 0) / Math.max(1, totalPerms);
    const tSum = groups.reduce((a, g) => a + g.tlP, 0) / groups.length;
    const p = 0.55 * sSum + 0.20 * rSum + 0.25 * tSum;
    shown = Math.max(shown, Math.min(1, p));
    const msg = doneJobs < totalJobs ? `探索 ${doneJobs}/${totalJobs} 完了:${searchMsg}`
      : tSum > 0 ? "画面の週合計で、入れ替えを見直しています…" : "仕上げ:全候補で入れ替えを試しています…";
    report({ p: shown, msg });
  };
  const refine = best => {
    const key = JSON.stringify(best);
    let x = refines.get(key);
    if (!x) {
      x = { p: 0 };
      refines.set(key, x);
      x.result = askHelper({ kind: "refine", best }, p => { x.p = p; progress(); }).then(r => { x.p = 1; progress(); return r; });
    }
    return x.result;
  };
  progress();
  await Promise.all(groups.map(async g => {
    await Promise.all(g.jobs.map((job, j) =>
      askHelper({ kind: "search", perm: job.perm, scope: job.scope, effort: g.effort }, (p, m) => { g.jobP[j] = p; searchMsg = m; progress(); }).then(r => {
        g.results[j] = r; g.jobP[j] = 1; doneJobs++;
        if (g.plan.refine && g.jobs.every((o, i) => o.k !== job.k || g.results[i])) {
          const early = topOf(collectSearches(g.jobs, g.results).found, g.plan).find(f => f.k === job.k);
          if (early) refine(early.best);
        }
        progress();
      })));
    const { found, fixedBy, base } = collectSearches(g.jobs, g.results);
    const top = topOf(found, g.plan);
    const refined = await Promise.all(top.map(f => refine(f.best)));
    finishOrder(C, set, R, g.search, found, base, fixedBy, top, refined);
    const tr = await askHelper({ kind: "tlRefine", best: g.search.best, effortName: g.effortName }, p => { g.tlP = Math.max(0, Math.min(1, (p - 0.97) / 0.03)); progress(); });
    g.tlP = 1; progress();
    g.search.tlRefine = tr.tlRefine;
    if (tr.tlRefine && tr.tlRefine.kept > 0) { g.search.best = tr.best; g.search.bestEv = evaluatePlan(tr.best, C, set, R); }
  }));
  return pickBetterSearch(groups[0].search, groups[1].search, C, set, R);
}

// 画面の週合計での仕上げ(T-022、2026-12-11)。
// 探索は時間を考えない週の見積もり(evaluatePlan)で編成を選ぶが、画面の週合計は食材の届く時刻を考えた献立(timelinePlan)で出す。
// この2つが食い違い、画面の週合計を上げない入れ替え(例:カモネギでネギを足して、ミルクを集める子の枠を減らす)が残る。
// そこで探索のあとに、時間帯ごと・子ごとに次の2つを試し、画面と同じ計算(timelinePlan、iters 回)で週合計が下がらないものだけ残す。
//   ①前の時間帯の子に戻す(その時間帯で入れ替わった子を、前の時間帯にいて今はいない子にする)
//   ②ほかの候補に替える(週のどこかで場にいる子のうち、evaluatePlan で上位 others 匹)
// 残す条件:週合計が上がる、または週合計が同じで入れ替えの回数が減る。
// 先に安い回数(screenIters)で当たりをつけ、今の値から screenTol 以上は下がらないものだけ iters 回で確かめる。確かめる回数は maxCheck まで。
// 減点つきの評価(伝説・幻のルール、育成チームでの同期)で比べるので、ルールを破る替え方は残らない。timelinePlan の乱数の種は決まっているので、同じ入力なら同じ結果になる
const TL_REFINE = { on: true, iters: 30000, screenIters: 3000, screenTol: 0.001, others: 2, passes: 1, maxCheck: { quick: 10, fast: 40, normal: 80, deep: 160 },
  screenItersOf: { quick: 1000 } };   // 「さっと」(T-028)は当たりをつける回数も減らす
function schedSwaps(s, from) { let n = 0; for (let b = Math.max(1, from + 1); b < s.length; b++) for (const x of s[b]) if (!s[b - 1].includes(x)) n++; return n; }
function* tlRefineGen(search, C, set, R, effortName) {
  const cfg = TL_REFINE, s0 = search.best;
  search.tlRefine = null;
  if (!cfg.on || !s0 || C.length <= (set.teamSize || TEAM_SIZE)) return;
  const t0 = Date.now(), n = C.length;
  const from = set.rebuild ? set.rebuild.startBlock : 0;   // 立て直しでは、過ぎた時間帯は変えない
  const tot = (s, it) => { const tl = timelinePlan(s, C, set, R, evaluatePlan(s, C, set, R), it); return tl.sim.berryE + tl.sim.skillE + tl.dish.value; };
  const screenIters = cfg.screenItersOf[effortName] || cfg.screenIters;
  let cur = s0.map(b => b.slice()), curV = tot(cur, cfg.iters), curS = tot(cur, screenIters), curSw = schedSwaps(cur, from);
  const startV = curV, startSw = curSw;
  const maxCheck = cfg.maxCheck[effortName] || cfg.maxCheck.normal;
  let checks = 0, screens = 0, kept = 0;
  const msg = "画面の週合計で、入れ替えを見直しています…";
  for (let pass = 0; pass < cfg.passes && checks < maxCheck; pass++) {
    let moved = false;
    for (let b = from; b < 21 && checks < maxCheck; b++) {
      for (let q = 0; q < cur[b].length && checks < maxCheck; q++) {
        yield { p: 0.97 + 0.03 * ((b - from) * 5 + q) / ((21 - from) * 5), msg };
        const x = cur[b][q];
        if (x >= n) continue;   // 育成チームの子は動かさない
        const opts = [];
        if (b > from && !cur[b - 1].includes(x)) for (const y of cur[b - 1]) if (y < n && !cur[b].includes(y)) opts.push(y);
        // ほかの候補:週のどこかで場にいる子(この時間帯にいない子)を evaluatePlan で並べた上位
        const pool = [...new Set(cur.flat())].filter(y => y < n && !cur[b].includes(y) && !opts.includes(y)).sort((a, c) => a - c);
        const ranked = pool.map(y => { const s = cur.map(t => t.slice()); s[b][q] = y; return { y, v: evaluatePlan(s, C, set, R).total }; })
          .sort((a, c) => c.v - a.v || a.y - c.y).slice(0, cfg.others);
        for (const o of ranked) opts.push(o.y);
        for (const y of opts) {
          if (checks >= maxCheck) break;
          const s = cur.map(t => t.slice()); s[b][q] = y;
          const vs = tot(s, screenIters); screens++;
          if (vs < curS - cfg.screenTol * Math.abs(curS)) continue;
          const v = tot(s, cfg.iters), sw = schedSwaps(s, from); checks++;
          if (v > curV + 1e-6 || (v >= curV - 1e-6 && sw < curSw)) { cur = s; curV = v; curS = vs; curSw = sw; kept++; moved = true; break; }
        }
      }
    }
    if (!moved) break;
  }
  search.tlRefine = { before: startV, after: curV, swapsBefore: startSw, swapsAfter: curSw, kept, checks, screens, ms: Date.now() - t0 };
  if (kept > 0) { search.best = cur; search.bestEv = evaluatePlan(cur, C, set, R); }
}
// 手伝いの Worker 用:画面の週合計での仕上げ1回分
function* tlRefineJob(best, C, set, R, effortName) {
  const s = { best: best.map(b => b.slice()) };
  yield* tlRefineGen(s, C, set, R, effortName);
  return { best: s.best, tlRefine: s.tlRefine };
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
  const sundayAdd = origGreatSuccess ? (origGreatSuccess.sundayRate - origGreatSuccess.baseRate) : 0.2;
  G.baseRate = base;
  G.sundayRate = Math.min(1, base + sundayAdd);
}

// 料理チャンスの交代の目安(T-027。2026-12-14 本人「案1で直す」):デデスワップと同じ式(js/cc-swap.js の PKO.ccSwapSearch)で、平日・日曜の cap を探す。
// 入れる値は、この結果の1週間の計算(nito-sim.js。げんき・寝ている間のストックを含む)を、刻みごとに読んだもの:
//   A = その時間帯のチームで、1時間あたりの料理チャンスがいちばん多い子(前の版と同じ選び方)。
//   B = その時間帯のチームにいない子のうち、げんき100%の1時間あたりのエナジー(perHourE)がいちばん高い子(料理チャンス役・育成チーム・ダークライを除く。前の版と同じ選び方)。
//   A がいる時間帯で、A を B に替えた編成をもう1回計算し、刻みごとの A・B のエナジー(きのみ・食材の基本値×(1+FB)・エナジー系のスキル)と、
//   積み上げの増え(チームの料理チャンス役みんなの分。寝ている間の分は起きたときに足す)を取る。A がいない時間帯は、A・B のエナジーを数えない。
//   料理は、この結果のごはんの「大成功する前」のエナジー(energy ÷ 期待倍率)。最適化の本体の計算は変えない
//   きのみのエナジーには、計算の中のその時点のきのみゾーン(%)を掛ける(T-053。2026-12-26 本人決定)。B を選ぶときは、その時間帯の始まりのゾーンを使う
const zoneMul = (c, zone) => 1 + ((zone && zone[c.pokemon.type]) || 0) / 100;
// きのみバースト系の1回分のエナジー(ほかの4匹の分も、自分のきのみで見積もる)
const bbEnergyOf = c => c.kind === "bb" ? ((c.bbOwn || 0) * (c.perBerry || 0) + (c.bbOther || 0) * (c.perBerry || 0) * 4) * (c.bbGreat || 1) : 0;
// げんき100%(速度0.45倍)時の1時間あたりのおてつだい回数
const helpsPerHourOf = c => 3600 / Math.max(1, (c.base0 || 3000) * (1 - Math.min(0.35, c.ownSpeed || 0)) * 0.45);
const berryPerHelpOf = c => (1 - (c.fr || 0)) * (c.bp || 0) * (c.perBerry || 0);
// 時間帯(21)ごとの、始まりのきのみゾーン。ゾーンが関係しない編成では null
function zoneByBlock(sched, CA, set) {
  if (!set.zone0 && !CA.some(c => c.kind === "zone")) return null;
  const at = new Array(21).fill(null), nop = () => {};
  let last = Object.assign({}, set.zone0);
  PKO.nitoSimulate(sched, CA, Object.assign({}, set, { trace: { help: nop, skill: nop, extra: nop,
    step(k, st, acc, startH, zone) { const b = st.d * 3 + st.bi; if (!at[b]) at[b] = last; last = Object.assign({}, zone); } } }), false);
  return at;
}
function ccSwapOf(sched, CA, set, pokes, meals) {
  const zoneAt = zoneByBlock(sched, CA, set);
  const isCcP = p => p.cc || p.kind === "cc" || p.kind === "assist" || p.kind === "advance";
  const byBlock = new Array(21).fill(-1), pairs = [], key = new Map();
  for (let b = 0; b < 21; b++) {
    const team = sched[b] || [];
    const ccs = team.map(i => pokes[i]).filter(p => p && isCcP(p) && p.ccPerHour > 0);
    if (!ccs.length) continue;
    const ded = ccs.slice().sort((x, y) => y.ccPerHour - x.ccPerHour || x.i - y.i)[0];
    const subs = pokes.filter(p => p && !p.trainee && !team.includes(p.i) && !isCcP(p) && p.kind !== "badDreams" && p.perHourE > 0);
    if (!subs.length) continue;
    const hourE = p => { const c = CA[p.i], z = zoneAt ? zoneMul(c, zoneAt[b]) - 1 : 0; return z > 0 ? p.perHourE + z * helpsPerHourOf(c) * (berryPerHelpOf(c) + (c.skillRate || 0) * bbEnergyOf(c)) : p.perHourE; };
    const sub = subs.slice().sort((x, y) => hourE(y) - hourE(x) || x.i - y.i)[0];
    const k = ded.i + ":" + sub.i;
    if (!key.has(k)) { key.set(k, pairs.length); pairs.push({ ded: ded.i, sub: sub.i }); }
    byBlock[b] = key.get(k);
  }
  if (!pairs.length) return null;
  const G = ENERGY.greatSuccess, f1 = 1 + (set.field || 0), rb = set.rebuild || null, s0 = rb ? rb.s0 : 0;
  const ingV = (c, nb) => ((nb && c.ingListNB) || c.ingList || []).reduce((a, [k, n]) => a + (ING_BASE[k] || 0) * n, 0) * f1;
  const extV = c => (c.extraList || []).reduce((a, [k, n]) => a + (ING_BASE[k] || 0) * n, 0) * f1;
  const skE = (c, zone) => (c.kind === "eS" || c.kind === "eM" || c.kind === "eSR") ? (c.val || 0) * f1 : (c.kind === "eCeil" || c.kind === "zone") ? (c.val || 0)
    : bbEnergyOf(c) * zoneMul(c, zone);
  // 1週間を計算し、刻みごとに who のエナジーと、積み上げの増え(%)を読む
  const trace = (sc, who) => {
    const E = new Map(), info = [];
    for (const i of who) E.set(i, new Float64Array(STEP_LIST.length));
    let accLast = null;
    const tr = {
      help(k, i, helps, ingHelps, zone) { const a = E.get(i); if (!a) return; const c = CA[i]; a[k] += (ingHelps * (1 - c.fr) * c.bp + (helps - ingHelps) * c.bp) * c.perBerry * zoneMul(c, zone) + ingHelps * (c.fr * ingV(c) + extV(c)); },
      skill(k, i, trig, zone) { const a = E.get(i); if (a) a[k] += trig * skE(CA[i], zone); },
      extra(k, i, x, nb, zone) { const a = E.get(i); if (!a) return; const c = CA[i]; a[k] += x * ((1 - c.fr) * c.bp * c.perBerry * zoneMul(c, zone) + c.fr * (nb ? ingV(c, true) : ingV(c)) + (nb ? 0 : extV(c))); },   // nb:スキルで増えた分(食材の数のボーナスも追加で拾う食材もなし)
      step(k, st, acc, startH) {
        let sum = 0; for (let m = 0; m < 21; m++) sum += acc[m];
        info[k] = { inc: accLast === null ? 0 : (sum - accLast) * 100, startH };
        accLast = sum;
      }
    };
    // 1つ目の刻みの増え:立て直しの積み立て・持ち越しを引くため、計算の前の値から数える
    const base0 = rb ? (rb.cc || 0) : (set.carryCC || 0);
    accLast = base0;
    PKO.nitoSimulate(sc, CA, Object.assign({}, set, { trace: tr }), false);
    return { E, info };
  };
  const runA = trace(sched, pairs.map(p => p.ded));
  const dish = meals.map(x => x && x.recipe && x.mu > 0 ? x.energy / x.mu : 0);
  const base = [Math.round(G.baseRate * 1e6) / 1e4, Math.round(G.sundayRate * 1e6) / 1e4];
  const out = pairs.map(P => {
    const slot = sched.map(t => t.includes(P.ded)), rep = sched.map((t, b) => slot[b] && !t.includes(P.sub));
    const schedB = sched.map((t, b) => rep[b] ? t.map(x => x === P.ded ? P.sub : x) : t);
    const runB = trace(schedB, [P.ded, P.sub]);
    const eA = runA.E.get(P.ded), eBs = runB.E.get(P.sub), eBd = runB.E.get(P.ded);
    const steps = [];
    STEP_LIST.forEach((st, k) => {
      if (k < s0) return;
      const b = st.d * 3 + st.bi, ia = runA.info[k], ib = runB.info[k];
      const pre = st.cookM >= 0 && st.cookAt != null && st.dt > 0 ? (st.cookAt - ia.startH) / st.dt : 0;
      steps.push({ day: st.gd ?? st.d, sleep: !!st.sleep, eA: slot[b] ? eA[k] : 0, eB: rep[b] ? eBs[k] : slot[b] ? eBd[k] : 0,
        incA: ia.inc, incB: ib.inc, meal: st.cookM >= 0 ? st.cookM : -1, pre });
    });
    const r = PKO.ccSwapSearch({ steps, dish, base, mult: [G.multiplier, G.sundayMultiplier], stackMax: ENERGY.cookingChance.capPercent,
      initialStack: (rb ? (rb.cc || 0) : (set.carryCC || 0)) * 100, startMeal: rb ? rb.startMeal : 0 });
    return { ded: P.ded, sub: P.sub, weekdayCap: r.weekdayCap, sundayCap: r.sundayCap, total: r.total, neverTotal: r.neverTotal };
  });
  return { v: 1, base, stackMax: ENERGY.cookingChance.capPercent, pairs: out, byBlock };
}

// 元ツールの renderOptResult(optimizer.js 2283行目)の計算部分をデータで返す
function buildResult(search, C, Cid, set, R, warnings, cond, msg) {
  const best = search.bestEv, base0 = search.baseline || search.bestEv;
  const tl = timelinePlan(search.best, C, set, R, best, 30000);
  const tlBase = (search.baselineSched && search.baselineSched !== search.best) ? timelinePlan(search.baselineSched, C, set, R, base0, 8000) : tl;
  const sim = tl.sim;
  // すきま食材を配り直す(js/filler.js)。献立と編成は変えない。解けなければ engine の配り方のまま
  const fill = PKO.allocFiller(sim, tl.dish, set, R);
  const dish = fill ? fill.dish : tl.dish;
  const fillBase = tlBase === tl ? fill : PKO.allocFiller(tlBase.sim, tlBase.dish, set, R);
  const dishBase = fillBase ? fillBase.dish : tlBase.dish;
  // 育成の入れ替え朝の育成チーム(案A)は、計算のときだけ候補の後ろに足している(番号は C.length から)
  const CA = PKO.trainAllC(C, set), CidA = CA === C ? Cid : Cid.concat(set.trainTeamIds || []);
  const bestTotal = sim.berryE + sim.skillE + dish.value;
  const baseTotal = tlBase.sim.berryE + tlBase.sim.skillE + dishBase.value;
  const dayTot = [0, 1, 2, 3, 4, 5, 6].map(d => sim.dayE[d] + dish.mealE[3 * d] + dish.mealE[3 * d + 1] + dish.mealE[3 * d + 2]);
  const cc = PKO.ccExpect(sim.acc, ENERGY.greatSuccess, ENERGY.cookingChance.capPercent);

  // 料理(21食):各食事のレシピ必須食材と、なべ余り枠に入れる食材(上で配り直したもの。週合計に数えた食材と同じ)
  const P = dish.P || new Array(21).fill(-1);
  const meals = P.map((j, m) => {
    const need = j >= 0 ? ING_NAMES.map((name, k) => [name, dish.R[j].need[k]]).filter(x => x[1] > 0) : [];
    const needCount = j >= 0 ? dish.R[j].count : 0;
    // 配り直せなかったときは null(週合計は engine の配り方のまま。画面は内訳を出せないと書く)
    const extra = fill ? fill.byMeal[m] : null;
    return {
      m, recipe: j >= 0 ? dish.R[j].jp : null, label: j >= 0 ? dish.R[j].label : null, genre: j >= 0 ? dish.R[j].genre : null,
      energy: dish.mealE ? dish.mealE[m] : 0, baseEnergy: j >= 0 ? dish.Edish[j] : 0,
      mu: dish.gs.mu[m], p: dish.gs.p[m], cap: dish.caps[m],
      need, needCount, extra,
      ccAdd: sim.acc[m], ccStack: cc.stack[m], ccAfter: cc.after[m]
    };
  });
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
  const useCarryIngs = !set.rebuild && Array.isArray(set.carryIngsVec) && set.carryIngsVec.some(v => v > 0);
  const cols = CA.map((_, i) => i).filter(i => sim.onHours[i] > 0);
  const ingRows = [];
  for (let k = 0; k < KN; k++) {
    const per = cols.map(i => sim.by[i][k]);
    const st = useStock ? dish.stock[k] : 0;
    const ci = useCarryIngs ? set.carryIngsVec[k] : 0;
    const total = per.reduce((a, b) => a + b, 0) + st + ci;
    if (total < 0.5 && usedR[k] + dish.extra[k] < 0.5) continue;
    const row = { k, name: ING_NAMES[k], per, stock: st, total, usedR: usedR[k], usedE: dish.extra[k], short: usedR[k] - total };
    if (useCarryIngs) row.carryIng = ci;
    ingRows.push(row);
  }
  ingRows.sort((a, b) => b.total - a.total);

  const pokes = CA.map((c, i) => {
    // げんき100%(速度0.45倍)時の1時間あたり期待値(デデンネスワップ目安の算出用)
    const hph = helpsPerHourOf(c), berryPerHelp = berryPerHelpOf(c);
    const ingPerHelp = (c.ingList || []).reduce((a, [k, cnt]) => a + (ING_BASE[k] || 0) * cnt, 0) * (1 + (set.field || 0));
    const skEPerTrig = (c.kind === "eCeil" || c.kind === "zone") ? (c.val || 0)
      : (c.kind === "eSR") ? (c.val || 0) * (1 + (set.field || 0))
      : bbEnergyOf(c);
    const perHourE = hph * (berryPerHelp + (c.fr || 0) * ingPerHelp + (c.skillRate || 0) * skEPerTrig);
    const ccPerTrig = c.kind === "cc" ? (c.val || 0) : ((c.kind === "assist" || c.kind === "advance") ? (c.great || 0) : 0);
    const ccPerHour = hph * (c.skillRate || 0) * ccPerTrig;
    return {
      i, id: CidA[i], trainee: i >= C.length, label: c.label, name: c.name, level: c.level, category: c.category, type: c.pokemon.type,
      skillType: c.skillType, kind: c.kind, slEff: c.slEff, approx: c.approx, bbGreat: c.bbGreat, val: c.val,
      isFav: c.isFav, isMain: c.isMain, cc: c.kind === "cc" || c.kind === "assist" || c.kind === "advance", pot: c.kind === "pot" || c.kind === "advance",
      hours: sim.onHours[i], genkiAvg: sim.onHours[i] > 0 ? sim.eSum[i] / sim.onHours[i] : 0, helps: sim.helpsTot[i],
      perHourE, ccPerHour
    };
  });

  const schedCA = PKO.trainSchedOf(search.best, C, set);
  let ccSwap = null;
  try { ccSwap = ccSwapOf(schedCA, CA, set, pokes, meals); } catch (e) { ccSwap = null; }   // 出せなければ目安を出さない(最適化の結果は変わらない)
  let whistle = null;
  try { whistle = PKO.whistleRecommend ? PKO.whistleRecommend((msg && msg.candidates) || [], set) : null; } catch (e) { whistle = null; }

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
    sched: schedCA.map(b => b.slice()), baselineSched: search.baselineSched ? search.baselineSched[0].slice() : null,
    pokes, meals, dayTot, dayE: Array.from(sim.dayE),
    dayBerry: sim.dayBerry ? Array.from(sim.dayBerry) : null,
    daySkill: sim.daySkill ? Array.from(sim.daySkill) : null,
    zoneEnd: sim.zone && Object.values(sim.zone).some(v => v > 0) ? Object.assign({}, sim.zone) : null,
    carryBoostE: sim.carryBoostE || 0,
    ing: useCarryIngs ? { cols, rows: ingRows, useStock: !!useStock, useCarryIngs: true } : { cols, rows: ingRows, useStock: !!useStock },
    extraList: dish.extra.map((v, k) => [ING_NAMES[k], v]).filter(x => x[1] >= 0.5),
    stockPlan: (set.stockTotal > 0 && !set.stockManual && dish.stock) ? dish.stock.map((v, k) => [ING_NAMES[k], v]).filter(x => x[1] >= 0.5) : null,
    stockN: set.stockN,
    warnings, genre: set.genre, teamSize: set.teamSize,
    trainSwap, trainTeam: CA === C ? null : CA.map((_, i) => i).filter(i => i >= C.length),
    // 「両方試す」のとき:2つの探索の5体固定の週合計と、比べる元に使ったほう("core" / "all")。ほかの範囲では null
    fixedTotals: search.fixedTotals || null, baseFrom: search.baseFrom || null,
    // 画面の週合計での仕上げ(T-022):{ before, after(週合計), swapsBefore, swapsAfter(入れ替えの回数), kept(残した替え方), checks, screens, ms }。仕上げをしなければ null
    tlRefine: search.tlRefine || null,
    // すきま食材の配り直し(js/filler.js)で週合計が変わった分。tlRefine の値(探索の数え方)+ これ = total
    fillDelta: dish.value - tl.dish.value,
    // 料理チャンスの交代の目安(T-027、ccSwapOf):{ v, base:[平日, 日曜](%), stackMax(%), pairs:[{ ded, sub(r.pokes の番号), weekdayCap, sundayCap(%。null は交代しない), total, neverTotal }], byBlock:[21](pairs の番号か -1) }
    ccSwap,
    // おてつだいホイッスル(笛)の期待値最大5匹:{ v, hours, field, favs, oteboCount, berryCount, berryE, ingE, total, ings, members, candCount }
    whistle,
    // 「毎日同じ」の睡眠の同期:{ night, nap } それぞれ { on, at, score(入れた値), eff(計算に使ったスコア) }
    sleepSync: SS,
    // 同期ごとの回復(最良の編成で):[{ d(刻みの日), t(その日の起床からの時間), day(タブの曜日), no(同期1回目・2回目), night(夜の睡眠か), score, team(直前に場にいたチーム), train(育成チームで同期), up:[[番号, 前, 後]](元気が変わった子) }]
    syncLog: sim.syncLog || null,
    condSnapshot: cond,
    recipeLvSnapshot: msg && msg.recipeLv ? { mode: msg.recipeLv.mode, uniform: msg.recipeLv.uniform, levels: msg.recipeLv.levels || {} } : null,
    stockSnapshot: msg && msg.stock ? Object.assign({}, msg.stock) : null
  };
}

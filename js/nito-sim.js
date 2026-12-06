/* 1週間のシミュレーション(engine の simulate)を、にとよんツールの次の2点に合わせた写しに差し替える。
 * engine/optimizer-core.js の simulate(470行目付近)をそのまま写し、印(★A・★B)のところだけを変えている。ほかの動きは engine と同じ。
 *   A. 料理のたびの げんき回復:料理の時刻の げんき(料理の前)に応じて、にとよんの getEnergyRecoveryForCook の値を足す
 *      (80より大きい 1、70より大きい 2 … 10以下 9)。イベントの「料理のたびに全員のげんき回復 +」(set.cookHeal)は、今までどおりその上に足す。
 *      engine は set.cookHeal だけだった。
 *   B. 睡眠中にためるスキル(睡眠中のタップなし):にとよんの HelpCountSimulation.calculateSkillProbability と同じく、
 *      睡眠に入ってからの食材を拾うおてつだいの回数 k で、とくいがスキル・オール以外は「1回以上出る確率」、
 *      とくいがスキル・オールは「ちょうど1回の確率 + 2回以上の確率 × 2」を、ためた回数の期待値にする(k が小数のときは前後の整数の間を直線で補う)。
 *      engine は「発動回数の期待値」と上限(1回・2回)の小さいほうだった。
 *      ※ k は engine と同じく「満タンになるまでの回数」で決める(にとよんは満タンになる回数の分布で重み付けする。ここは engine のまま)。
 *   C. 起床時の げんき回復:にとよんのチームの計算(MemberProfile の sleepRecovery、SleepRecoverEvent の wakeUpMembers)と同じく、
 *      回復量 = min(上限, ceil(睡眠スコア100 × 性格の回復補正(↑1.2・↓0.88) × (1 + 0.14 × 同じ睡眠のチームのほかのげんき回復ボーナス持ちの数(4まで))))、
 *      上限 = 100(自分がげんき回復ボーナス持ちなら105)。起きたときに上限より多ければそのまま、そうでなければ min(上限, げんき + 回復量)。
 *      engine は「100未満なら100」だった(性格・げんき回復ボーナスなし)。睡眠スコアは engine と同じく100とみなす(睡眠の長さでは変えない)。
 * PKO.SIM_FIX = { cook, night, wake } を false にすると、その点だけ engine と同じ計算に戻る(テスト用)。
 * 先に engine/optimizer-core.js・nito/nito-calc.js を読み込むこと。PKO.useNitoSim() で差し替える(engine の buildEnergyIndexes() のあと)。 */
"use strict";
(function (root) {
  const PKO = root.PKO = root.PKO || {}, N = root.NITO;
  PKO.SIM_FIX = { cook: true, night: true, wake: true };
  const SLEEP_SCORE = 100;   // 睡眠スコア(engine の前提。にとよんの round(睡眠の分 / 510 × 100))

  // A. にとよんの getEnergyRecoveryForCook(料理の前の げんき → 回復量)
  const cookRecovery = N && N.getEnergyRecoveryForCook ? N.getEnergyRecoveryForCook
    : (en => en > 80 ? 1 : en > 70 ? 2 : en > 60 ? 3 : en > 50 ? 4 : en > 40 ? 5 : en > 30 ? 6 : en > 20 ? 7 : en > 10 ? 8 : 9);

  // B. 睡眠中に k 回おてつだいしたとき、ためたスキルの回数の期待値(にとよんの calculateSkillProbability、満タンの分布なし)
  function storedAtInt(k, p, twice) {
    if (k <= 0 || p <= 0) return 0;
    const none = Math.pow(1 - p, k);
    if (!twice) return 1 - none;
    const once = k * p * Math.pow(1 - p, k - 1);
    return once + 2 * Math.max(0, 1 - none - once);
  }
  function storedAt(k, p, twice) {
    if (Number.isInteger(k)) return storedAtInt(k, p, twice);
    const lo = Math.floor(k), fr = k - lo;
    return storedAtInt(lo, p, twice) * (1 - fr) + storedAtInt(lo + 1, p, twice) * fr;
  }
  PKO.nightStoredSkills = storedAt;

  function simulateNito(sched, C, set, track) {
    const fixCook = PKO.SIM_FIX.cook !== false, fixNight = PKO.SIM_FIX.night !== false, fixWake = PKO.SIM_FIX.wake !== false;
    // ★A 料理の時刻を、時間帯の中の位置から求めるための、時間帯の始まり(起床からの時間)
    const blockStart = [0, SIM_BLOCKS[0].len, SIM_BLOCKS[0].len + SIM_BLOCKS[1].len];
    let tInBlock = 0;
    const n = C.length;
    const e = new Float64Array(n).fill(set.e0);
    const acc = new Float64Array(21), accPot = new Float64Array(21);
    const supply = new Float64Array(KN);
    const onHours = new Float64Array(n), eSum = new Float64Array(n), helpsTot = new Float64Array(n);
    const nightHelps = new Float64Array(n), nightTrig = new Float64Array(n);
    const add = new Float64Array(n);
    let berryE = set.carryBoostE || 0;   // 三犬おてつだいブーストの持ち越し（月曜に加算）
    const extraH = new Float64Array(n);
    const by = track ? Array.from({ length: n }, () => new Float64Array(KN)) : null;   // 個体ごとの食材獲得量（結果の集計表用）
    const snap = track ? new Float64Array(KN) : null;
    const stepSnap = new Float64Array(KN), supBy = new Float64Array(22 * KN);   // 食事ごとに、その食事の前に集まった食材
    const X = { berryE: 0, skillE: 0, add, acc, accPot, supply, hasPM: 0, extraH };
    acc[0] += set.carryCC || 0;                      // 月曜朝の大成功率アップの持ち越し
    const dayE = new Float64Array(7); let lastD = 0, lastE = 0;   // 曜日ごとのきのみ・スキルのエナジー
    for (const st of STEP_LIST) {
      stepSnap.set(supply);
      { const cur = berryE + X.berryE + X.skillE; dayE[lastD] += cur - lastE; lastE = cur; lastD = st.d; }
      const T = sched[st.d * 3 + st.bi];
      if (st.first) {
        tInBlock = 0;
        if (st.bi === 0 && st.d > 0) {
          const prev = sched[(st.d - 1) * 3 + 2];
          if (fixWake) {
            // ★C 起床時の回復(にとよんのチームの計算:MemberProfile の sleepRecovery と SleepRecoverEvent の wakeUpMembers)
            let nErb = 0; for (let q = 0; q < prev.length; q++) if (C[prev[q]].erb) nErb++;
            for (let q = 0; q < prev.length; q++) {
              const i = prev[q];
              const wakeMax = C[i].erb ? 105 : 100;
              if (e[i] > wakeMax) continue;   // 起きたときに上限より多ければ、そのまま
              const others = Math.min(4, nErb - (C[i].erb ? 1 : 0));   // 同じ睡眠のチームの、ほかのげんき回復ボーナス持ち
              const rec = Math.min(wakeMax, Math.ceil(SLEEP_SCORE * (C[i].erf ?? 1) * (1 + 0.14 * others)));
              e[i] = Math.min(wakeMax, Math.max(0, e[i] + rec));
            }
          } else for (let q = 0; q < prev.length; q++) if (e[prev[q]] < 100) e[prev[q]] = 100;
        }
        if (st.sleep) { nightHelps.fill(0); nightTrig.fill(0); }
      }
      let tb = 0, hasPM = 0;
      for (let q = 0; q < T.length; q++) { tb += C[T[q]].otebo; if (C[T[q]].plusMinus) hasPM++; }
      X.hasPM = hasPM;
      for (let q = 0; q < T.length; q++) add[T[q]] = 0;
      if (st.cookK >= 0 && set.cookHeal > 0) for (let q = 0; q < T.length; q++) add[T[q]] += set.cookHeal;
      // ★A 料理の げんき回復:料理の時刻までに減った げんき(10分に1)で、回復量を決める
      if (st.cookK >= 0 && fixCook) {
        const before = Math.max(0, MEAL_T[st.cookK] - (blockStart[st.bi] + tInBlock));
        for (let q = 0; q < T.length; q++) { const i = T[q]; add[i] += cookRecovery(Math.max(0, e[i] - 6 * before)); }
      }
      for (let q = 0; q < T.length; q++) {
        const i = T[q], c = C[i];
        if (track) snap.set(supply);
        const bonus = Math.min(c.ownSpeed + tb, 0.35);
        const interval = c.base0 * (1 - bonus) * genkiMult(e[i]);
        const helps = st.dt * 3600 / interval;
        helpsTot[i] += helps; onHours[i] += st.dt; eSum[i] += e[i] * st.dt;
        let ingHelps = helps, kBefore = 0;
        if (!sleepTap && st.sleep && c.helpsUntilFull < Infinity) {
          kBefore = Math.min(nightHelps[i], c.helpsUntilFull);
          ingHelps = Math.max(0, Math.min(helps, c.helpsUntilFull - nightHelps[i]));
          nightHelps[i] += helps;
        } else if (!sleepTap && st.sleep) {
          kBefore = nightHelps[i];
          nightHelps[i] += helps;
        }
        berryE += (ingHelps * (1 - c.fr) * c.bp + (helps - ingHelps) * c.bp) * c.perBerry;
        if (ingHelps > 0) {
          const f = ingHelps * c.fr;
          for (let z = 0; z < c.ingList.length; z++) supply[c.ingList[z][0]] += f * c.ingList[z][1];
          for (let z = 0; z < c.extraList.length; z++) supply[c.extraList[z][0]] += ingHelps * c.extraList[z][1];
        }
        if (c.kind) {
          let trig = ingHelps * c.skillRate;   // 睡眠中にタップなしで所持数が満タンになった後は、スキルも発動しない（食材シミュレーターと同じ扱い）
          if (!sleepTap && st.sleep) {
            if (fixNight) {
              // ★B ためた回数の期待値の増え分(睡眠に入ってから kBefore → kBefore+ingHelps 回)
              const twice = c.capNight >= 2;
              trig = Math.max(0, storedAt(kBefore + ingHelps, c.skillRate, twice) - storedAt(kBefore, c.skillRate, twice));
              nightTrig[i] += trig;
            } else {
              const room = Math.max(0, c.capNight - nightTrig[i]);
              trig = Math.min(trig, room); nightTrig[i] += trig;
            }
          }
          if (c.kind === "copy") {
            // バリヤード・メタモン：チームの他のポケモンからランダムに1体のスキルをコピー（期待値）。
            // 効果はコピー役自身のスキルレベルで計算。計算に含まれないスキルやコピー系の仲間は効果なし
            if (T.length > 1) {
              const w = trig / (T.length - 1);
              for (let r = 0; r < T.length; r++) {
                const j = T[r];
                if (j === i) continue;
                const tab = C[j].skTab;
                if (tab) applySkill(tab[c.slEff], w, i, T, C, st, set, X);
              }
            }
          } else applySkill(c, trig, i, T, C, st, set, X);
        }
        if (track && st.meal >= 0) for (let k = 0; k < KN; k++) by[i][k] += supply[k] - snap[k];
      }
      // いやしのはどうで即完了したおてつだい（きのみ・食材のみ。そこでのスキル発動は数えない）
      for (let q = 0; q < T.length; q++) {
        const i = T[q], x = extraH[i];
        if (x <= 0) continue;
        const c = C[i];
        if (track) snap.set(supply);
        berryE += x * (1 - c.fr) * c.bp * c.perBerry;
        const f = x * c.fr;
        for (let z = 0; z < c.ingList.length; z++) supply[c.ingList[z][0]] += f * c.ingList[z][1];
        for (let z = 0; z < c.extraList.length; z++) supply[c.extraList[z][0]] += x * c.extraList[z][1];
        extraH[i] = 0;
        if (track && st.meal >= 0) for (let k = 0; k < KN; k++) by[i][k] += supply[k] - snap[k];
      }
      for (let q = 0; q < T.length; q++) {
        const i = T[q];
        e[i] = Math.min(150, Math.max(0, e[i] - 6 * st.dt + add[i]));
      }
      tInBlock += st.dt;
      // 最後の食事（日曜の夜）のあとに集めた食材は、料理に使えないので数えない
      if (st.meal < 0) { for (let k = 0; k < KN; k++) supply[k] = stepSnap[k]; }
      else { const o = st.meal * KN; for (let k = 0; k < KN; k++) supBy[o + k] += supply[k] - stepSnap[k]; }
    }
    dayE[lastD] += berryE + X.berryE + X.skillE - lastE;
    return { dayE, berryE: berryE + X.berryE, skillE: X.skillE, supply, acc, accPot, onHours, eSum, helpsTot, by, supBy };
  }

  // engine の simulate を差し替える(engine の evaluatePlan・timelinePlan は、名前で simulate を呼ぶ)
  PKO.useNitoSim = function () { root.simulate = simulateNito; };
  PKO.nitoSimulate = simulateNito;
})(typeof globalThis !== "undefined" ? globalThis : this);

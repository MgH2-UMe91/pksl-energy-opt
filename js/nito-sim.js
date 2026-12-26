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
 *      engine は「100未満なら100」だった(性格・げんき回復ボーナスなし)。睡眠スコアは ★E の同期のスコア(既定は100。睡眠の長さは変えない)。
 *   D. 育成チームでの同期(T-012。set.plan の同期のうち、回復するチームが "train" のもの。なければ、ここの計算は何もしない):
 *      育成チームを入れている時間(10〜30分)は点とみなす。同期の時刻に、その直前に場にいるチーム(ふつうは寝ていたチーム。編成替えと同じ時刻なら替える前)を、
 *      次の順で判定する。
 *        ① その夜の睡眠中にためたスキルの げんき回復(げんきオール・エール・チャージなど)は、睡眠中は足さずに取っておき、
 *           朝ごはん(同期より前なら)の刻みで足す。朝ごはんより前に同期するときは、同期のときに足す(上限150)
 *        ② 判定:同期の直前の げんき ≥ 100(朝ごはんとためたスキルの後)。足りない分の合計を trainShort に入れる(探索の減点は js/train-swap.js)
 *        ③ この同期では、寝ていたチームは回復しない。育成チームが場にいる間はボックスに入るので、候補はみな ★E のボックスの回復だけ
 *      睡眠中のタップありの設定では、スキルは睡眠中に出るので取っておかない(①は0)。
 *      日曜の夜の睡眠を育成チームで同期するとき(同期は次の週の月曜)は、日曜の夜の睡眠チームで、週の終わりの げんきから判定だけする
 *      (月曜の朝ごはんが同期より前なら朝ごはんの回復を足す。この週の計算には入れない)。
 *      前の版(T-001)は、チェックした朝に夜の睡眠のスコアで寝ていたチームを回復させてから判定していた(本人の使い方では、その回復は育成チームに入る)。
 *   E. 睡眠の同期(T-013・T-012、set.plan.events):曜日ごと(または毎日同じ)の夜の睡眠と昼寝。
 *      夜の睡眠はその日の夜に寝て、翌日の起床から at 時間後に同期する。昼寝はその日の起床から at 時間後(30分刻み)。
 *      同期の時刻のあと最初の刻みの始まりで、その直前に場にいるチームを回復させる
 *      (編成替えと同じ時刻なら、替える前のチーム。夜の睡眠を翌朝の起床と同時にすると、前の夜の睡眠チーム=今までと同じ)。
 *      チームの回復は ★C の式で、その同期の睡眠スコアを使う。チェックを外した同期は、なかったものとする。
 *      1日の睡眠スコアは合計100まで(Wiki「睡眠スコア」):その日に寝始めた順(昼寝 → 夜の睡眠)に、2回目は「100 − 1回目」で止める(js/settings.js の PKO.weekPlanOf)。
 *      昼寝のスコアが18(1時間30分)未満なら、昼寝の同期では何も回復しない(Wiki「睡眠計測の仕様」)。
 *      ボックスの子(その同期で回復するチームにいない候補):元気 < 100 なら min(100, 元気 + スコア × 5% × 性格の回復補正)。
 *      端数は丸めず小数のまま(2026-12-09 本人「とりあえず小数点保持で」。前は切り上げ。実機で分かったら見直す)。げんき回復ボーナスは効かない(Wiki「げんき」)。
 *      日曜の夜の睡眠の同期(次の週の月曜)はこの週に入れない。月曜の朝の元気は、週の初めの元気(set.e0)とみなす。
 *   F. 曜日ごとの時刻(T-012):刻み(STEP_LIST)は js/settings.js の PKO.weekStepsOf が作る(js/worker.js が engine の STEP_LIST を差し替える)。
 *      料理の時刻は刻みの cookAt、時間帯の始まりは bs、刻みの時刻を数える起床の日は fd、曜日ごとの合計は gd、睡眠の始まりは sleepStart。
 *      既定の並び(編成替えが起床・中間・就寝)なら、engine の buildSteps と同じ刻み・同じ値になる。
 *   G. 睡眠中にためたスキルのげんき回復は、毎朝、起きてから出す(T-002。2026-12-09 本人「メインスキルを起きてから出さない朝はないです 発動させてください」)。
 *      ★D と同じく、睡眠中は足さずに取っておく(睡眠中のタップありなら取っておかない)。育成チームで同期しない夜は、
 *      その夜の同期(★E の回復のあと)か朝ごはん(同期より前なら)のうち早いほうで出す。同期では取っておいた子みんな、朝ごはんでは場にいる子に出し、
 *      朝ごはんの刻みのあとに残った分も出す。夜の同期のチェックを外した日は、朝ごはんで出す。
 *      起きたときの回復(★C)は「上限より少なければ上限まで」なので、睡眠中に足すと回復に埋もれていた分が、起きてからなら上限の上に乗る。
 *      きのみ・食材・料理チャンスなど、げんき以外のスキルの効果は今までどおり(出す時刻が変わっても同じ値)。
 * PKO.SIM_FIX = { cook, night, wake, box, stored } を false にすると、その点だけ engine(box は T-013 の前、stored は T-002 の前)と同じ計算に戻る(テスト用)。
 * box: "ceil" は、ボックスの回復を前の版(切り上げ)にする(テスト・比べる用)。
 * 先に engine/optimizer-core.js・nito/nito-calc.js・js/settings.js を読み込むこと。PKO.useNitoSim() で差し替える(engine の buildEnergyIndexes() のあと)。 */
"use strict";
(function (root) {
  const PKO = root.PKO = root.PKO || {}, N = root.NITO;
  PKO.SIM_FIX = { cook: true, night: true, wake: true, box: true, stored: true };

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

  // ★C 起床時の回復量(にとよん MemberProfile の sleepRecovery)。others = 同じ睡眠のチームのほかのげんき回復ボーナス持ち
  function wakeUp(en, c, others, score) {
    const wakeMax = c.erb ? 105 : 100;
    if (en > wakeMax) return en;   // 起きたときに上限より多ければ、そのまま
    const rec = Math.min(wakeMax, Math.ceil(score * (c.erf ?? 1) * (1 + 0.14 * others)));
    return Math.min(wakeMax, Math.max(0, en + rec));
  }
  // ★D 育成チームでの同期
  PKO.TRAIN_OK = 100;   // 判定:この値以上
  // 育成チームで同期する暦の曜日(月〜日の真偽。なければ null)。set.plan がなければ前の版の set.trainSwapDays
  PKO.trainSwapDaysOf = set => {
    const days = set && set.plan ? set.plan.trainDays : set && set.trainSwapDays;
    return Array.isArray(days) && days.some(v => v === true) ? days.map(v => v === true) : null;
  };
  // ★E 睡眠の同期の段取り(set.plan)。set に plan がなければ、前の版の形(set.sleepSync)から作る
  const planOf = set => set.plan || PKO.weekPlanOf(set.sleepSync ? { nightSyncOn: set.sleepSync.night && set.sleepSync.night.on, nightSyncAt: set.sleepSync.night && set.sleepSync.night.at, nightSyncScore: set.sleepSync.night && set.sleepSync.night.score, napSyncOn: !!(set.sleepSync.nap && set.sleepSync.nap.on), napSyncAt: set.sleepSync.nap && set.sleepSync.nap.at, napSyncScore: set.sleepSync.nap && set.sleepSync.nap.score } : {});

  function simulateNito(sched, C, set, track) {
    const fixCook = PKO.SIM_FIX.cook !== false, fixNight = PKO.SIM_FIX.night !== false, fixWake = PKO.SIM_FIX.wake !== false, fixBox = PKO.SIM_FIX.box !== false;
    const boxCeil = PKO.SIM_FIX.box === "ceil", fixStored = PKO.SIM_FIX.stored !== false;
    const plan = planOf(set), events = plan.events;
    let ei = 0;
    const syncLog = track ? [] : null;   // 結果の表示・テスト用:同期ごとの { d, t, day, no, night, score, team, train, up:[[i, 前, 後]] }(変わった子だけ)
    // ★D 育成チームでの同期
    const anyTrain = events.some(s => s.team === "train") || !!plan.weekEnd;
    const pend = anyTrain || fixStored ? new Float64Array(C.length) : null;      // 睡眠中にためた げんき回復(朝ごはんか同期で出す。★D・★G)
    let pendN = false;   // ★G 育成チームで同期しない夜にためた分が残っている
    const rel = anyTrain ? new Float64Array(C.length) : null, relStep = anyTrain ? new Float64Array(C.length) : null;   // その夜から出した げんき回復(表示用)
    const bedE = anyTrain ? new Float64Array(C.length).fill(NaN) : null, wakeE = anyTrain ? new Float64Array(C.length).fill(NaN) : null, mealE = anyTrain ? new Float64Array(C.length).fill(NaN) : null;
    const trainSwap = anyTrain ? [] : null;
    let deferNight = false, trainShort = 0, wasSleep = false, sleepT = null;
    const cookHeal = set.cookHeal > 0 ? set.cookHeal : 0;
    const num = v => Number.isFinite(v) ? v : null;
    const judge = (sy, team, genkiOf) => {
      const members = [];
      let short = 0;
      for (let q = 0; q < team.length; q++) {
        const i = team[q], genki = genkiOf(i), ok = genki >= PKO.TRAIN_OK - 1e-9;
        short += Math.max(0, PKO.TRAIN_OK - genki);
        members.push({ i, bed: num(bedE[i]), wake: num(wakeE[i]), meal: num(mealE[i]), heal: rel[i] + (sy.fd > 6 ? pend[i] : 0), genki, ok });
      }
      trainShort += short;
      trainSwap.push({ day: sy.day, mday: sy.mday, no: sy.no, role: sy.role, clock: sy.clock, score: sy.score, members, short, ok: short <= 1e-9 });
    };
    // ★E 同期の回復:team(その同期で回復するチーム。育成チームのときは null)は ★C の式、ほかの候補はボックスの回復
    const inTeam = new Uint8Array(C.length);
    const syncRecover = (team, score, night) => {
      if (team) {
        if (fixWake || !night) {
          let nErb = 0; for (let q = 0; q < team.length; q++) if (C[team[q]].erb) nErb++;
          for (let q = 0; q < team.length; q++) {
            const i = team[q];
            const others = Math.min(4, nErb - (C[i].erb ? 1 : 0));   // 同じチームの、ほかのげんき回復ボーナス持ち
            e[i] = wakeUp(e[i], C[i], others, score);
          }
        } else for (let q = 0; q < team.length; q++) if (e[team[q]] < 100) e[team[q]] = 100;
      }
      if (!fixBox || !(score > 0)) return;
      if (team) for (let q = 0; q < team.length; q++) inTeam[team[q]] = 1;
      for (let i = 0; i < C.length; i++) {
        if (!inTeam[i] && e[i] < 100) { const r = score * (C[i].erf ?? 1) / 20; e[i] = Math.min(100, e[i] + (boxCeil ? Math.ceil(r - 1e-9) : r)); }
      }
      if (team) for (let q = 0; q < team.length; q++) inTeam[team[q]] = 0;
    };
    let tInBlock = 0;
    const n = C.length;
    // ★H きのみゾーン込みの、きのみ1個のエナジー(ゾーンのタイプでなければ、そのまま)
    const pb = c => { const z = X.zone[c.pokemon.type]; return z > 0 ? c.perBerry * (1 + z / 100) : c.perBerry; };
    const e = new Float64Array(n).fill(set.e0);
    if (Array.isArray(set.initGenki)) {
      for (let i = 0; i < n; i++) if (Number.isFinite(set.initGenki[i])) e[i] = Math.min(150, Math.max(0, set.initGenki[i]));
    }
    const acc = new Float64Array(21), accPot = new Float64Array(21);
    const supply = new Float64Array(KN);
    const onHours = new Float64Array(n), eSum = new Float64Array(n), helpsTot = new Float64Array(n);
    const nightHelps = new Float64Array(n), nightTrig = new Float64Array(n);
    const add = new Float64Array(n);
    const carry0 = set.carryBoostE || 0;
    let berryE = carry0;   // 三犬おてつだいブーストの持ち越し（月曜に加算）
    const extraH = new Float64Array(n);
    const extraN = new Float64Array(n);   // スキルで増えたおてつだい(EX・イベントの食材の数のボーナスと追加で拾う食材なし)。extraH は engine 直のスキル用(今は使われない)
    const by = track ? Array.from({ length: n }, () => new Float64Array(KN)) : null;   // 個体ごとの食材獲得量（結果の集計表用）
    const snap = track ? new Float64Array(KN) : null;
    const stepSnap = new Float64Array(KN), supBy = new Float64Array(22 * KN);   // 食事ごとに、その食事の前に集まった食材
    const X = { berryE: 0, skillE: 0, add, acc, accPot, supply, hasPM: 0, extraH, extraN, zone: Object.assign({}, set.zone0) };   // ★H zone:きのみゾーン(タイプ → %)。週の途中で始めるときは set.zone0
    // 立て直し(T-014):set.rebuild = { startMeal, s0, cc, pot }。s0 より前の刻みは計算しない。過ぎたごはん(startMeal より前)は、
    // なべの容量が0になるように料理パワーアップの欄から基本の容量を引く(engine の mealCapacities は変えない。容量0ならレシピもすきま食材も入らない)。
    // 積み立てた料理チャンスとなべの増加は、最初のごはんに足す。ない(ふだんの計算)なら、今までどおり月曜の朝に持ち越しを足す
    const rb = set.rebuild || null;
    if (rb) {
      const base = (set.pot + set.potAdd) * set.potMult;
      for (let m = 0; m < rb.startMeal; m++) accPot[m] = -base * (Math.floor(m / 3) === 6 ? ENERGY.pot.weekendMult : 1);
      // 足す食事は、料理を作る最初のごはん(PKO.useFirstCook の包みが cookMeal に入れる。なければ最初のごはん。T-035)
      const cm = Number.isInteger(rb.cookMeal) && rb.cookMeal >= rb.startMeal && rb.cookMeal < 21 ? rb.cookMeal : rb.startMeal;
      acc[cm] += rb.cc || 0;
      accPot[cm] += rb.pot || 0;
    } else acc[0] += set.carryCC || 0;                      // 月曜朝の大成功率アップの持ち越し
    let k = -1;
    const tr = set.trace || null;   // 料理チャンスの交代の目安(T-027、js/worker.js の ccSwapOf)が、刻みごとの値を読むための口。計算は変えない
    const dayE = new Float64Array(7), dayBerry = new Float64Array(7), daySkill = new Float64Array(7); let lastD = 0, lastE = 0, lastB = carry0, lastS = 0;   // 曜日ごとのきのみ・スキルのエナジー
    for (const st of STEP_LIST) {
      k++;
      if (rb && k < rb.s0) { if (st.first) tInBlock = 0; tInBlock += st.dt; lastD = st.gd ?? st.d; continue; }   // 立て直しの前の刻みは計算しない
      stepSnap.set(supply);
      { const curB = berryE + X.berryE, curS = X.skillE, cur = curB + curS; dayE[lastD] += cur - lastE; dayBerry[lastD] += curB - lastB; daySkill[lastD] += curS - lastS; lastE = cur; lastB = curB; lastS = curS; lastD = st.gd ?? st.d; }
      const T = sched[st.d * 3 + st.bi];
      if (st.first) tInBlock = 0;
      // 立て直しの最初の刻み:それより前の同期は済んでいる(計算しない)
      if (rb && k === rb.s0) { const tNow = st.bs + tInBlock; while (ei < events.length && (events[ei].fd < st.fd || (events[ei].fd === st.fd && events[ei].x < tNow - 1e-9))) ei++; }
      // ★D 育成チームで同期する夜の、起きたときの げんき(表示用)
      if (anyTrain && wasSleep && !st.sleep && sleepT) for (let q = 0; q < sleepT.length; q++) wakeE[sleepT[q]] = e[sleepT[q]];
      wasSleep = st.sleep;
      // ★E 同期:この刻みの始まりまでに来た同期を、その直前のチームに出す(★C 起床時の回復も、夜の睡眠を翌朝の起床と同時に同期したときのこれ)
      if (ei < events.length) {
        const tNow = st.bs + tInBlock;
        while (ei < events.length && events[ei].fd < st.fd) ei++;
        while (ei < events.length && events[ei].fd === st.fd && tNow >= events[ei].x - 1e-9) {
          const sy = events[ei++];
          const team = !st.first ? T : st.pb >= 0 ? sched[st.pb] : null;
          if (!team) continue;
          const pre = syncLog ? Array.from(e) : null;
          const train = sy.team === "train";
          if (train) {
            // ★D 判定:ためたスキルの残りを出してから、直前の げんきで
            for (let q = 0; q < team.length; q++) { const i = team[q]; if (pend[i] > 0) { e[i] = Math.min(150, e[i] + pend[i]); rel[i] += pend[i]; pend[i] = 0; } }
            judge(sy, team, i => e[i]);
          }
          syncRecover(train ? null : team, sy.score, sy.role === "night");
          // ★G 育成チームで同期しない夜にためた げんき回復は、起きたときの回復のあとで出す
          if (!train && pendN && sy.role === "night") { for (let i = 0; i < n; i++) if (pend[i] > 0) { e[i] = Math.min(150, e[i] + pend[i]); pend[i] = 0; } pendN = false; }
          if (syncLog) syncLog.push({ d: st.fd, t: tNow, day: sy.day, no: sy.no, night: sy.role === "night", score: sy.score, team: team.slice(), train, up: pre.map((v, i) => [i, v, e[i]]).filter(x => x[2] !== x[1]) });
        }
      }
      if (st.sleepStart) {
        nightHelps.fill(0); nightTrig.fill(0);
        // ★G 前の夜の分が残っていれば(同期も朝ごはんもなかったとき)、ここで出す
        if (pendN) { for (let i = 0; i < n; i++) if (pend[i] > 0) { e[i] = Math.min(150, e[i] + pend[i]); pend[i] = 0; } pendN = false; }
        // ★G 育成チームで同期しない夜も、ためた げんき回復は起きてから出す
        deferNight = fixStored && !sleepTap;
        pendN = deferNight && !(anyTrain && plan.days[st.d].nightTrain);
        if (anyTrain) {   // ★D この夜の睡眠を育成チームで同期するなら、ためた げんき回復は朝ごはんか同期まで取っておく(睡眠中のタップありなら取っておかない)
          deferNight = !sleepTap && (fixStored || !!plan.days[st.d].nightTrain);
          sleepT = plan.days[st.d].nightTrain ? T : null;
          if (sleepT) for (let q = 0; q < T.length; q++) { const i = T[q]; bedE[i] = e[i]; wakeE[i] = NaN; mealE[i] = NaN; rel[i] = 0; }
        }
      } else if (!st.sleep) deferNight = false;
      let tb = 0, hasPM = 0;
      for (let q = 0; q < T.length; q++) { tb += C[T[q]].otebo; if (C[T[q]].plusMinus) hasPM++; }
      X.hasPM = hasPM;
      for (let q = 0; q < T.length; q++) add[T[q]] = 0;
      if (st.cookK >= 0 && set.cookHeal > 0) for (let q = 0; q < T.length; q++) add[T[q]] += set.cookHeal;
      // ★A 料理の げんき回復:料理の時刻までに減った げんき(10分に1)で、回復量を決める
      if (st.cookK >= 0 && fixCook) {
        const before = Math.max(0, st.cookAt - (st.bs + tInBlock));
        for (let q = 0; q < T.length; q++) { const i = T[q]; add[i] += cookRecovery(Math.max(0, e[i] - 6 * before)); }
      }
      // ★D 朝ごはん:取っておいた げんき回復を、場にいる子に足す
      const morning = anyTrain && st.cookK === 0;
      if (morning) for (let q = 0; q < T.length; q++) { const i = T[q]; relStep[i] = pend[i]; if (pend[i] > 0) { add[i] += pend[i]; rel[i] += pend[i]; pend[i] = 0; } }
      else if (pendN && st.cookK === 0) for (let q = 0; q < T.length; q++) { const i = T[q]; if (pend[i] > 0) { add[i] += pend[i]; pend[i] = 0; } }   // ★G 朝ごはん(同期より前)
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
        berryE += (ingHelps * (1 - c.fr) * c.bp + (helps - ingHelps) * c.bp) * pb(c);
        if (ingHelps > 0) {
          const f = ingHelps * c.fr;
          for (let z = 0; z < c.ingList.length; z++) supply[c.ingList[z][0]] += f * c.ingList[z][1];
          for (let z = 0; z < c.extraList.length; z++) supply[c.extraList[z][0]] += ingHelps * c.extraList[z][1];
        }
        if (tr) tr.help(k, i, helps, ingHelps, X.zone);
        if (c.kind) {
          let trig = ingHelps * c.skillRate;   // 睡眠中にタップなしで所持数が満タンになった後は、スキルも発動しない（食材シミュレーターと同じ扱い）
          if (!sleepTap && st.sleep) {
            if (fixNight) {
              // ★B ためた回数の期待値の増え分(睡眠に入ってから kBefore → kBefore+ingHelps 回)
              // 確率は天井込み(c.skillRate)。にとよんも睡眠中の二項計算に天井込みの overallSkillRate を使う(Te の skillRate。2026-12-12 確認)
              const twice = c.capNight >= 2;
              trig = Math.max(0, storedAt(kBefore + ingHelps, c.skillRate, twice) - storedAt(kBefore, c.skillRate, twice));
              nightTrig[i] += trig;
            } else {
              const room = Math.max(0, c.capNight - nightTrig[i]);
              trig = Math.min(trig, room); nightTrig[i] += trig;
            }
          }
          if (tr) tr.skill(k, i, trig, X.zone);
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
        if (tr) tr.extra(k, i, x, false, X.zone);
        const c = C[i];
        if (track) snap.set(supply);
        berryE += x * (1 - c.fr) * c.bp * pb(c);
        const f = x * c.fr;
        for (let z = 0; z < c.ingList.length; z++) supply[c.ingList[z][0]] += f * c.ingList[z][1];
        for (let z = 0; z < c.extraList.length; z++) supply[c.extraList[z][0]] += x * c.extraList[z][1];
        extraH[i] = 0;
        if (track && st.meal >= 0) for (let k = 0; k < KN; k++) by[i][k] += supply[k] - snap[k];
      }
      // スキルで増えたおてつだい(おてブ・おてサポ・おてカバ・いやしのはどう):食材の数は EX・イベントの「食材獲得数+」を除いた値(ingListNB)。
      // 追加で拾う食材(extraList)も付けない。きのみはふだんと同じ
      for (let q = 0; q < T.length; q++) {
        const i = T[q], x = extraN[i];
        if (x <= 0) continue;
        if (tr) tr.extra(k, i, x, true, X.zone);
        const c = C[i];
        if (track) snap.set(supply);
        berryE += x * (1 - c.fr) * c.bp * pb(c);
        const f = x * c.fr, lst = c.ingListNB || c.ingList;
        for (let z = 0; z < lst.length; z++) supply[lst[z][0]] += f * lst[z][1];
        extraN[i] = 0;
        if (track && st.meal >= 0) for (let k = 0; k < KN; k++) by[i][k] += supply[k] - snap[k];
      }
      // ★D 育成チームで同期する夜:スキルの げんき回復は、ここでは足さずに朝ごはんか同期まで取っておく
      if (deferNight && st.sleep) for (let q = 0; q < T.length; q++) { const i = T[q]; pend[i] += add[i]; add[i] = 0; }
      for (let q = 0; q < T.length; q++) {
        const i = T[q];
        e[i] = Math.min(150, Math.max(0, e[i] - 6 * st.dt + add[i]));
      }
      if (morning && sleepT) for (let q = 0; q < T.length; q++) mealE[T[q]] = Math.max(0, e[T[q]] - relStep[T[q]]);
      // ★G 朝ごはんのあとに、場にいなかった子の分が残っていれば出す(育成チームで同期しない夜の分)
      if (pendN && st.cookK === 0) { for (let i = 0; i < n; i++) if (pend[i] > 0) { e[i] = Math.min(150, e[i] + pend[i]); pend[i] = 0; } pendN = false; }   // ★D 朝ごはんの刻みのあとの げんき(ためたスキルの分を除く。表示用)
      if (tr) tr.step(k, st, acc, st.bs + tInBlock, X.zone);
      tInBlock += st.dt;
      // 最後の食事（日曜の夜）のあとに集めた食材は、料理に使えないので数えない
      if (st.meal < 0) { for (let k = 0; k < KN; k++) supply[k] = stepSnap[k]; }
      else { const o = st.meal * KN; for (let k = 0; k < KN; k++) supBy[o + k] += supply[k] - stepSnap[k]; }
    }
    { const curB = berryE + X.berryE, curS = X.skillE; dayE[lastD] += curB + curS - lastE; dayBerry[lastD] += curB - lastB; daySkill[lastD] += curS - lastS; }
    // 2食目(月曜昼、m=1)以降から使えるおてブ回収追加食材。月曜朝(m=0)には使えず、2食目以降でレシピ・すきま食材に使える(立て直しでは適用しない)
    if (!rb && Array.isArray(set.carryIngsVec)) {
      const o1 = 1 * KN;
      for (let k = 0; k < KN; k++) {
        const v = set.carryIngsVec[k];
        if (v > 0) { supBy[o1 + k] += v; supply[k] += v; }
      }
    }
    // ★D 日曜の夜の睡眠を育成チームで同期する(同期は次の週の月曜):日曜の夜の睡眠チームで、週の終わりの げんきから判定だけする(この週の計算には入れない)
    if (plan.weekEnd) {
      const sy = plan.weekEnd, prev = sched[20], d0 = plan.days[0];
      const mealFirst = d0.mealT[0] < sy.x - 1e-9;   // 月曜の朝ごはんが同期より前
      if (wasSleep && sleepT) for (let q = 0; q < sleepT.length; q++) wakeE[sleepT[q]] = e[sleepT[q]];
      judge(sy, prev, i => {
        if (!mealFirst) return Math.min(150, Math.max(0, e[i] - 6 * sy.x) + pend[i]);
        const eb = Math.max(0, e[i] - 6 * d0.mealT[0]);
        const meal = Math.min(150, eb + (fixCook ? cookRecovery(eb) : 0) + cookHeal);
        mealE[i] = meal;
        return Math.min(150, meal + pend[i]);
      });
    }
    const out = { dayE, dayBerry, daySkill, carryBoostE: carry0, berryE: berryE + X.berryE, skillE: X.skillE, supply, acc, accPot, onHours, eSum, helpsTot, by, supBy, zone: X.zone };
    if (anyTrain) { out.trainSwap = trainSwap; out.trainShort = trainShort; }
    if (syncLog) out.syncLog = syncLog;
    return out;
  }

  // engine の simulate を差し替える(engine の evaluatePlan・timelinePlan は、名前で simulate を呼ぶ)
  PKO.useNitoSim = function () { root.simulate = simulateNito; };
  PKO.nitoSimulate = simulateNito;

  // 立て直しの料理チャンス・なべの増加を、料理を作る最初のごはんに足す(T-035、2026-12-20)。
  // ゲームでは、料理チャンスの積み上げは大成功するまで、なべの増加は料理するまで残る。engine は作らない食事でも大成功を数えるので、
  // 最初のごはんを作らない献立だと、入力した値が捨てられる(料理チャンスは少し損にもなる)。
  // 献立を組んで、作る最初の食事が足した食事と違えば、そこへ移して組み直す(2回まで)。組み直しでは「前の献立を新しいなべ・倍率で測り直し、山登りだけかけたもの」と
  // 「焼きなましで組み直したもの」の高いほうを採る。2回でも合わなければ、その献立のまま実際に作る最初の食事へ付け替えて、集計だけやり直す。
  // 編成の探索(evaluatePlan)は今までどおり最初のごはんに足す。立て直しでない計算・料理チャンスもなべの増加もない立て直しは、何も変えない
  const FIRST_COOK_ROUNDS = 2;
  const firstCookOf = (P, from) => { for (let m = from; m < 21; m++) if (P[m] >= 0) return m; return -1; };
  const tlValue = tl => tl.sim.berryE + tl.sim.skillE + tl.dish.value;
  // 決まった献立 P を、今の set(足す食事)で数え直す(engine の timelinePlan の後半と同じ形)。climb なら山登りだけかける(焼きなましなし)
  function retally(sched, C, set, R, ev, P, climb) {
    const sim = simulate(sched, C, set, true);
    const T = buildTimeline(sim, ev.gs, ev.caps, set, R);
    let P2 = P.map((j, m) => (j >= 0 && R[j].count <= T.cap[m]) ? j : -1);
    if (climb) P2 = planTimeline(T, P2, 0);
    let det = tlEval(P2, T, true);
    if (!det.ex) { P2 = new Array(21).fill(-1); det = tlEval(P2, T, true); }
    const extra = new Array(KN).fill(0);
    for (let m = 0; m < 21; m++) for (let k = 0; k < KN; k++) extra[k] += det.ex[m * KN + k];
    const dish = { status: "optimal", integer: true, timeline: true, P: P2, R, Edish: T.Edish, gs: ev.gs, caps: ev.caps, extra, stock: set.stockVec ? set.stockVec.slice() : det.stockVec, mealE: det.mealE,
                   recipeVal: det.energy, extraVal: det.extraVal, value: det.total };
    return { sim, dish };
  }
  function wrapFirstCook(inner) {
    return function (sched, C, set, R, ev0, iters) {
      const rb = set && set.rebuild;
      if (!rb || !((rb.cc || 0) > 0 || (rb.pot || 0) > 0)) return inner(sched, C, set, R, ev0, iters);
      const keep = rb.cookMeal;
      try {
        let at = rb.startMeal;
        rb.cookMeal = at;
        let tl = inner(sched, C, set, R, ev0, iters);
        for (let round = 0; round < FIRST_COOK_ROUNDS; round++) {
          const f = firstCookOf(tl.dish.P, rb.startMeal);
          if (f < 0 || f === at) return Object.assign(tl, { cookMeal: at });
          at = f; rb.cookMeal = f;
          const ev = evaluatePlan(sched, C, set, R);
          const a = retally(sched, C, set, R, ev, tl.dish.P, true), b = inner(sched, C, set, R, ev, iters);
          tl = tlValue(a) >= tlValue(b) ? a : b;
        }
        const f = firstCookOf(tl.dish.P, rb.startMeal);
        if (f >= 0 && f !== at) { at = f; rb.cookMeal = f; tl = retally(sched, C, set, R, evaluatePlan(sched, C, set, R), tl.dish.P, false); }
        return Object.assign(tl, { cookMeal: at });
      } finally { rb.cookMeal = keep; }
    };
  }
  // engine の timelinePlan を包む。PKO.useNitoSim() のあと、PKO.useTrainSwap()・PKO.useTeamRule() の前に呼ぶ(育成チーム・伝説のルールの減点は、外側の包みがかける)
  let firstCookUsed = false;
  PKO.useFirstCook = function () {
    if (firstCookUsed) return;
    firstCookUsed = true;
    root.timelinePlan = wrapFirstCook(root.timelinePlan);
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

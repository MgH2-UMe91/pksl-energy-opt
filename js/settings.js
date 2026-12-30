/* 条件(pkopt_cond_v1)・レシピLv・備蓄から、engine に渡す set を作る。
 * 元ツールの getSettings(optimizer.js 2030行目付近)と同じ値になるように書いている。
 * 画面と Worker の両方で使う(document を使わない)。 */
(function (root) {
  "use strict";
  const PKO = root.PKO = root.PKO || {};

  PKO.CC_BASE_MAX = 10;   // 料理の大成功の基本の確率の上限(%)
  // 1日分の時刻の既定(曜日ごとの dayTimes の1日分と同じ形)。swaps が null なら「起床・起床と就寝の中間・就寝」(就寝や起床を変えるとついてくる)。
  // sync[0] = 夜の睡眠(その日の夜に寝て、翌朝に同期。at は翌日の起床からの時間)、sync[1] = 昼寝(at はその日の起床からの時間)。
  // team は同期で回復するチーム:"sleep"(寝ていたチーム=同期の直前に場にいるチーム)/ "train"(育成チーム。寝ていたチームは回復せず、ボックスの回復だけ)
  const defDay = () => ({
    wake: "07:00", meals: ["08:00", "14:00", "20:00"], swaps: null, bed: "22:30",
    sync: [{ on: true, at: 0, score: 100, team: "sleep" }, { on: false, at: 6, score: 30, team: "sleep" }]
  });
  PKO.defaultCond = function () {
    return {
      mode: "normal", favs: [], main: "", sub1: "", sub2: "", exBuff: "berry",
      field: 0, pot: 15, e0: 100, genre: "",
      stockInput: "auto", stock: 0, stockMode: "all",
      carryBoost: 0, carryPot: 0, carryCC: 0, carryZone: 0, carryIngs: {},
      camp: false, sleepTap: false,
      events: { on: false, list: [] },
      effort: "fast", scope: "both", candLimit: 200,
      wake: { mode: "same", same: "07:00", days: ["07:00", "07:00", "07:00", "07:00", "07:00", "07:00", "07:00"] },
      // 「毎日同じ」の時刻:料理(朝・昼・夜)・編成替え(3回。null は既定の並び)・就寝。既定は元ツールと同じ(起床の1・7・13時間後に料理、15.5時間後に就寝)
      meals: ["08:00", "14:00", "20:00"], swaps: null, bed: "22:30",
      ccBase: 10,   // 料理の大成功の基本の確率(%)。元ツールのデータは10%(日曜は+20%)
      ccTarget: "",   // 料理チャンスの目安(%、T-015)。結果の表示に目印を出すだけで、計算には使わない。空欄は目安なし。上限は70%
      // 育成の入れ替え朝(T-001)の曜日のチェックは、同期ごとの「回復するチーム」に置き換えた(T-012)。古い保存データは normalizeCond で読み替え、ここは全部 false にする
      trainSwapDays: [false, false, false, false, false, false, false], trainSwapSleepScore: 100,
      // 「毎日同じ」の睡眠の同期(T-013・T-012):夜の睡眠(その日の夜に寝て翌朝に同期。At は翌日の起床からの時間)と昼寝(At はその日の起床からの時間)。
      // 0.5時間刻み、Score は睡眠スコア(0〜100)、Team は回復するチーム。既定は今までと同じ(夜の睡眠を翌朝の起床と同時に同期、スコア100、昼寝なし)
      nightSyncOn: true, nightSyncAt: 0, nightSyncScore: 100, nightSyncTeam: "sleep",
      napSyncOn: false, napSyncAt: 6, napSyncScore: 30, napSyncTeam: "sleep",
      // 曜日ごとの時刻(月〜日の7日分。ゲームの1日=朝4時区切り、睡眠は寝始めた日に入る)。1日分の形は defDay
      dayTimes: Array.from({ length: 7 }, defDay)
    };
  };
  PKO.defaultSwaps = function (wakeStr, bedStr) {
    const wm = clockMin(wakeStr) ?? 420;
    const bm = clockMin(bedStr);
    const awakeMin = bm == null ? 15.5 * 60 : (((bm - wm) % 1440) + 1440) % 1440;
    return [clockStr(wm), clockStr(wm + awakeMin / 2), clockStr(wm + awakeMin)];
  };
  const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
  const teamOf = v => v === "train" ? "train" : "sleep";
  const okClocks = (a, n) => Array.isArray(a) && a.length === n && a.every(x => clockMin(x) != null);
  // 睡眠の同期の時刻(0〜23.5の0.5刻み。昼寝は0.5から)とスコア(0〜100の整数)。空欄・不正は既定値
  const normAt = (v, def, min) => { const x = Number(v); return v === "" || v == null || !Number.isFinite(x) ? def : Math.min(23.5, Math.max(min, Math.round(x * 2) / 2)); };
  const normSc = (v, def) => { const x = Math.round(Number(v)); return v === "" || v == null || !Number.isFinite(x) ? def : Math.min(100, Math.max(0, x)); };
  const normSync = (s, def, min) => isObj(s) ? { on: typeof s.on === "boolean" ? s.on : def.on, at: normAt(s.at, def.at, min), score: normSc(s.score, def.score), team: "team" in s ? teamOf(s.team) : def.team } : Object.assign({}, def);
  // 編成替えの時刻:3つとも時刻で、起床・就寝から作る既定の並びと同じなら null(既定の並び)にする
  const normSwaps = (sw, wake, bed) => okClocks(sw, 3) && sw.join() !== PKO.defaultSwaps(wake, bed).join() ? sw.slice() : null;
  PKO.copyDay = d => ({ wake: d.wake, meals: d.meals.slice(), swaps: d.swaps ? d.swaps.slice() : null, bed: d.bed, sync: d.sync.map(s => Object.assign({}, s)) });
  // 「毎日同じ」の時刻を、1日分の形にする(起床は wake を指定すればそれ)
  PKO.sameDayOf = function (c, wake) {
    return {
      wake: wake || c.wake.same, meals: c.meals.slice(), swaps: c.swaps ? c.swaps.slice() : null, bed: c.bed,
      sync: [{ on: c.nightSyncOn, at: c.nightSyncAt, score: c.nightSyncScore, team: teamOf(c.nightSyncTeam) },
        { on: c.napSyncOn, at: c.napSyncAt, score: c.napSyncScore, team: teamOf(c.napSyncTeam) }]
    };
  };
  // 料理チャンスの目安(T-015):空欄は ""、数なら 0〜70 の整数(料理チャンスの積み上げの上限が70%。攻略Wiki「メインスキル/料理チャンス」)
  PKO.CC_TARGET_MAX = 70;
  PKO.normCcTarget = function (v) {
    if (v === "" || v == null) return "";
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(PKO.CC_TARGET_MAX, Math.max(0, n)) : "";
  };
  // 2食目(月曜昼)以降のおてブ回収追加食材:{ 食材名: 正の整数 }。キー順をそろえて比較(isResultStale)がぶれないようにする
  PKO.sanitizeCarryIngs = function (raw) {
    const out = {};
    if (!isObj(raw)) return out;
    const keys = Object.keys(raw).sort();
    for (const k of keys) {
      const n = Math.floor(Number(raw[k]));
      if (Number.isFinite(n) && n > 0) out[k] = n;
    }
    return out;
  };
  PKO.carryIngsTotal = function (raw) {
    if (!isObj(raw)) return 0;
    let sum = 0;
    for (const v of Object.values(raw)) {
      const n = Math.floor(Number(v));
      if (Number.isFinite(n) && n > 0) sum += n;
    }
    return sum;
  };
  PKO.normalizeCond = function (o) {
    const d0 = PKO.defaultCond();
    if (!o || typeof o !== "object") return d0;
    const out = Object.assign(PKO.defaultCond(), o);
    out.carryIngs = PKO.sanitizeCarryIngs(o.carryIngs);
    out.events = Object.assign({ on: false, list: [] }, o.events || {});
    if (!Array.isArray(out.events.list)) out.events.list = [];
    out.wake = Object.assign(PKO.defaultCond().wake, o.wake || {});
    if (out.wake.mode !== "perDay") out.wake.mode = "same";
    if (!Array.isArray(out.wake.days) || out.wake.days.length !== 7) out.wake.days = d0.wake.days.slice();
    else out.wake.days = out.wake.days.map((x, i) => clockMin(x) != null ? x : d0.wake.days[i]);
    if (clockMin(out.wake.same) == null) out.wake.same = d0.wake.same;
    if (!Array.isArray(out.favs)) out.favs = [];
    // 計算の速さ(quick / fast / normal / deep)と探索範囲。知らない値は既定の fast にし、前の fast+core は fast+both に移す
    if (!["quick", "fast", "normal", "deep"].includes(out.effort)) out.effort = "fast";
    if (out.scope !== "all") out.scope = "both";
    // 候補の上限は 5〜200匹(元ツールの保存上限 PAPA_MAX まで)。保存済みの値が外れていたら収める
    { const cap = PKO.PAPA_MAX || 200, n = Math.round(Number(out.candLimit) || 200); out.candLimit = Math.min(cap, Math.max(5, n)); }
    // 大成功の基本の確率は 0〜10%。保存済みの値が10より大きければ10にそろえる(空欄は10%の扱いのまま)
    if (out.ccBase !== "" && out.ccBase != null && Number.isFinite(Number(out.ccBase))) out.ccBase = Math.min(PKO.CC_BASE_MAX, Math.max(0, Number(out.ccBase)));
    out.ccTarget = PKO.normCcTarget(out.ccTarget);
    { const n = Math.round(Number(out.trainSwapSleepScore)); out.trainSwapSleepScore = out.trainSwapSleepScore === "" || out.trainSwapSleepScore == null || !Number.isFinite(n) ? 100 : Math.min(100, Math.max(0, n)); }
    // 「毎日同じ」の睡眠の同期:チェックは真偽、時刻は0〜23.5の0.5刻み(昼寝は0.5から)、スコアは0〜100の整数、回復するチーム。空欄・不正は既定値
    out.nightSyncOn = o.nightSyncOn !== false; out.napSyncOn = o.napSyncOn === true;
    out.nightSyncAt = normAt(o.nightSyncAt, d0.nightSyncAt, 0); out.napSyncAt = normAt(o.napSyncAt, d0.napSyncAt, 0.5);
    out.nightSyncScore = normSc(o.nightSyncScore, d0.nightSyncScore); out.napSyncScore = normSc(o.napSyncScore, d0.napSyncScore);
    out.nightSyncTeam = teamOf(o.nightSyncTeam); out.napSyncTeam = teamOf(o.napSyncTeam);
    // 時刻の項目がない古い保存データは、元ツールと同じ並び(起床の1・7・13時間後、15.5時間後に就寝)にする
    const wm = clockMin(out.wake.mode === "perDay" ? out.wake.days[PKO.repWakeDay(out.wake)] : out.wake.same);
    if (!okClocks(o.meals, 3)) out.meals = PKO.MEAL_T.map(h => clockStr((wm ?? 420) + h * 60));
    else out.meals = o.meals.slice();
    if (clockMin(o.bed) == null) out.bed = clockStr((wm ?? 420) + 15.5 * 60);
    out.swaps = normSwaps(o.swaps, out.wake.same, out.bed);
    // 曜日ごとの時刻(dayTimes)。ない日・欠けた項目は「毎日同じ」の値から作る。起床は wake.days を正とし、dayTimes[i].wake とそろえる。
    // 前の版の「曜日ごとの起床」(dayTimes なし)は、計算に使っていた曜日の起床からの間隔のまま、料理・就寝を各曜日の起床に合わせてずらす
    const bw = wm ?? 420;
    const shifted = (day, w) => { const k = (clockMin(w) ?? bw) - bw; if (k) { day.meals = day.meals.map(x => clockStr(clockMin(x) + k)); day.bed = clockStr(clockMin(day.bed) + k); if (day.swaps) day.swaps = day.swaps.map(x => clockStr(clockMin(x) + k)); } return day; };
    const hasWakeDays = !!(o.wake && Array.isArray(o.wake.days) && o.wake.days.length === 7);
    out.dayTimes = Array.from({ length: 7 }, (_, i) => {
      const src = Array.isArray(o.dayTimes) && isObj(o.dayTimes[i]) ? o.dayTimes[i] : null;
      const wake = (hasWakeDays && clockMin(o.wake.days[i]) != null) ? o.wake.days[i]
        : (src && clockMin(src.wake) != null ? src.wake : out.wake.same);
      out.wake.days[i] = wake;
      const seed = shifted(PKO.sameDayOf(out, wake), wake);
      if (!src) { seed.swaps = normSwaps(seed.swaps, wake, seed.bed); return seed; }
      const meals = okClocks(src.meals, 3) ? src.meals.slice() : seed.meals;
      const bed = clockMin(src.bed) != null ? src.bed : seed.bed;
      const swaps = normSwaps("swaps" in src ? src.swaps : seed.swaps, wake, bed);
      const sy = Array.isArray(src.sync) ? src.sync : [];
      return { wake, meals, swaps, bed, sync: [normSync(sy[0], seed.sync[0], 0), normSync(sy[1], seed.sync[1], 0.5)] };
    });
    // 前の版の「育成の入れ替え朝」(trainSwapDays:入れ替える朝の曜日)を、前の夜の睡眠の同期の「回復するチーム:育成チーム」に読み替える。
    // 7日ともなら「毎日同じ」のまま。一部の曜日なら「曜日ごと」にする(「毎日同じ」だった場合は、その値を7日に写す)
    const tsd = Array.from({ length: 7 }, (_, i) => Array.isArray(o.trainSwapDays) && o.trainSwapDays[i] === true);
    if (tsd.some(Boolean)) {
      if (tsd.every(Boolean)) {
        out.nightSyncTeam = "train";
        out.dayTimes.forEach(x => { x.sync[0].team = "train"; });
      } else {
        if (out.wake.mode !== "perDay") {
          out.wake.mode = "perDay";
          out.dayTimes = out.dayTimes.map((x, i) => { const s = PKO.sameDayOf(out, out.wake.same); s.swaps = normSwaps(s.swaps, s.wake, s.bed); out.wake.days[i] = s.wake; return s; });
        }
        tsd.forEach((on, m) => { if (on) out.dayTimes[(m + 6) % 7].sync[0].team = "train"; });   // 月曜の朝 = 日曜の夜の睡眠
      }
    }
    out.trainSwapDays = [false, false, false, false, false, false, false];
    return out;
  };

  /* ---------- 時刻 ---------- */
  function clockMin(s) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? ""));
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  }
  function clockStr(min) { min = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`; }
  PKO.clockMin = clockMin; PKO.clockStr = clockStr;

  // 前の版で「曜日ごとの起床」のときに計算に使っていた曜日(いちばん多い起床時刻の曜日)。古い保存データの読み替えにだけ使う
  PKO.repWakeDay = function (wake) {
    if (!wake || wake.mode !== "perDay" || !Array.isArray(wake.days)) return 0;
    const n = {}; wake.days.forEach(x => { n[x] = (n[x] || 0) + 1; });
    let best = 0;
    wake.days.forEach((x, i) => { if (n[x] > n[wake.days[best]]) best = i; });
    return best;
  };

  // 1日分の時刻(dayTimes の形)を、起床からの時間(時間単位)にする。
  // 返り値 { wakeMin, mealT:[朝,昼,夜], awake(起きている時間), swapT:[編成替え1〜3], swapAuto(既定の並びか), ok, error }
  function dayTimingOf(v) {
    const wm = clockMin(v.wake) ?? 420;
    const rel = s => { const m = clockMin(s); return m == null ? null : (((m - wm) % 1440) + 1440) % 1440 / 60; };
    let mealT = Array.isArray(v.meals) ? v.meals.map(rel) : PKO.MEAL_T.slice();
    let awake = v.bed != null ? rel(v.bed) : PKO.BLOCK_START[2];
    let error = "";
    if (mealT.some(x => x == null) || awake == null) error = "時刻の書き方が正しくありません";
    else if (!(mealT[0] < mealT[1] && mealT[1] < mealT[2])) error = "料理の時刻は、起床 → 朝 → 昼 → 夜 の順になるようにしてください";
    else if (!(mealT[2] <= awake)) error = "夜の料理は、就寝より前にしてください";
    else if (awake < 6 || awake > 22) error = "起きている時間(起床〜就寝)は6〜22時間にしてください";
    const swapAuto = !okClocks(v.swaps, 3);
    let swapT = null;
    if (!error) {
      swapT = swapAuto ? [0, awake / 2, awake] : v.swaps.map(rel);
      if (!(swapT[0] <= swapT[1] && swapT[1] <= swapT[2] && swapT[2] <= awake)) error = "編成替えの時刻は、起床 → 1回目 → 2回目 → 3回目 → 就寝 の順にしてください(同じ時刻は可)";
    }
    const ok = !error;
    if (!ok) { mealT = PKO.MEAL_T.slice(); awake = PKO.BLOCK_START[2]; swapT = PKO.BLOCK_START.slice(); }
    return { wakeMin: wm, mealT, awake, swapT, swapAuto, ok, error };
  }

  // 起床からの時間(時間単位)にした、料理の時刻と時間帯の区切り。x は条件(cond)か起床時刻(wake)。d は曜日(月=0。省略すると月曜)。
  // 返り値 { wakeMin, mealT:[朝,昼,夜], awake(起きている時間), blockStart:[編成替え1〜3], blockEnd:[時間帯の終わり](3つ目は翌日の1回目の編成替え), ok, error, d }
  PKO.timingOf = function (x, d) {
    const c = PKO.normalizeCond(x && x.wake ? x : { wake: x || undefined });
    if (d == null) d = 0;
    const p = PKO.weekPlanOf(c), day = p.days[d];
    return { wakeMin: day.wakeMin, mealT: day.mealT, awake: day.awake, blockStart: day.swapT.slice(), blockEnd: [day.swapT[1], day.swapT[2], day.blockEnd2], nextWakeH: day.nextWakeH, ok: day.ok, error: day.error, d };
  };

  // 1週間の段取り(T-012)。曜日のタブはゲームの1日(朝4時区切り、睡眠は寝始めた日に入る)。「毎日同じ」なら7日とも同じ時刻。
  // 返り値 { ok, error, perDay, days:[7日分], events:[同期(時刻の順)], weekEnd(日曜の夜の睡眠を育成チームで同期するとき、その判定), trainDays:[同期を育成チームでする暦の曜日] }
  //  days[d] = { wakeMin, mealT, awake, swapT, swapAuto, nextWakeH(翌日の起床、その日の起床からの時間), blockEnd2(3つ目の時間帯の終わり=翌日の1回目の編成替え), nightTrain(その夜の睡眠を育成チームで同期), syncs:[その日の同期(寝始めた順)], ok, error }
  //  同期 = { day(タブの曜日), role("nap" 昼寝 / "night" 夜の睡眠), no(1回目・2回目), at(入れた時刻:昼寝はその日の起床から、夜の睡眠は翌日の起床から), raw(入れたスコア), score(計算に使うスコア), team, mday(同期する暦の曜日。7は次の週の月曜), clock(同期の時刻、分), fd・x(計算の刻みの中の位置) }
  //  1日の睡眠スコアは合計100まで(Wiki「睡眠スコア」):その日に寝始めた順に、2回目は「100 − 1回目」で止める。昼寝が18(1時間30分)未満なら回復しない(Wiki「睡眠計測の仕様」)
  PKO.NAP_MIN_SCORE = 18;
  PKO.weekPlanOf = function (cond) {
    const c = PKO.normalizeCond(cond), perDay = c.wake.mode === "perDay";
    const vals = perDay ? c.dayTimes : Array.from({ length: 7 }, () => PKO.sameDayOf(c));
    const days = vals.map(v => dayTimingOf(v));
    const events = [], trainDays = [false, false, false, false, false, false, false];
    let weekEnd = null, error = "";
    days.forEach((t, d) => {
      const v = vals[d], nx = days[(d + 1) % 7];
      t.nextWakeH = 24 + (nx.wakeMin - t.wakeMin) / 60;
      t.blockEnd2 = d < 6 ? t.nextWakeH + nx.swapT[0] : t.nextWakeH;
      if (t.ok && t.nextWakeH - t.awake < 2 - 1e-9) { t.ok = false; t.error = "就寝から翌日の起床までを2時間以上にしてください"; }
      const night = v.sync[0], nap = v.sync[1];
      const napEff = nap.on && nap.score >= PKO.NAP_MIN_SCORE ? nap.score : 0;
      const nightEff = night.on ? Math.min(night.score, 100 - napEff) : 0;
      t.syncs = [];
      if (nap.on) t.syncs.push({ role: "nap", at: Math.max(0.5, nap.at), raw: nap.score, score: napEff, team: nap.team });
      if (night.on) t.syncs.push({ role: "night", at: night.at, raw: night.score, score: nightEff, team: night.team });
      t.syncs.forEach((s, k) => {
        s.day = d; s.no = k + 1;
        s.mday = s.role === "night" ? d + 1 : d;
        s.clock = s.role === "night" ? (nx.wakeMin + s.at * 60) % 1440 : (t.wakeMin + s.at * 60) % 1440;
      });
      t.nightTrain = night.on && night.team === "train";
      if (t.ok && nap.on && !(Math.max(0.5, nap.at) < t.awake)) { t.ok = false; t.error = "昼寝の同期は、就寝より前の時刻にしてください"; t.syncError = true; }
      if (t.ok && night.on && !(night.at < nx.awake)) { t.ok = false; t.error = "夜の睡眠の同期は、翌日の就寝より前の時刻にしてください"; t.syncError = true; }
      if (!t.ok && !error) error = (perDay ? `${PKO.DAY_NAMES ? PKO.DAY_NAMES[d] + "曜:" : ""}` : "") + t.error;
    });
    // 同期を、計算の刻みの中の位置(fd = どの日の起床から数えるか、x = その起床からの時間)に置く。
    // その日の1回目の編成替えより前の時刻は、前の日の3つ目の時間帯(寝ていたチームのまま)に入る
    const place = (D, h) => (D > 0 && h < days[D].swapT[0] - 1e-9) ? { fd: D - 1, x: days[D - 1].nextWakeH + h } : { fd: D, x: h };
    days.forEach((t, d) => t.syncs.forEach(s => {
      if (s.role === "nap") { if (s.score > 0) events.push(Object.assign(s, place(d, s.at))); }
      else if (d < 6) events.push(Object.assign(s, place(d + 1, s.at)));
      else if (s.team === "train") weekEnd = Object.assign(s, { fd: 7, x: s.at });   // 日曜の夜の睡眠:同期は次の週の月曜(この週の計算には入れず、判定だけする)
      if (s.team === "train" && (s.role === "night" || s.score > 0)) trainDays[s.mday % 7] = true;
    }));
    events.sort((a, b) => a.fd - b.fd || a.x - b.x || (b.role === "night") - (a.role === "night"));
    return { ok: !error, error, perDay, days, events, weekEnd, trainDays };
  };

  // 1週間の計算の刻み(engine の STEP_LIST と同じ形に、刻みの時刻などを足したもの)。js/worker.js が engine の STEP_LIST をこれに差し替える。
  // engine の buildSteps と同じく、時間帯ごとに0.5時間以下の等しい刻みにする(既定の並びなら buildSteps と同じ刻み)。時間帯 b は編成替え b から次の編成替えまで。
  // 3つ目の時間帯は、就寝で睡眠に入り、翌日の起床から1回目の編成替えまで続く。月曜の起床から1回目の編成替えまでは、日曜の3つ目の時間帯(週の初めに置く)。
  // 足した項目:fd(刻みの時刻を数える起床の日)・bs(時間帯の始まり、fd の起床からの時間)・gd(ゲームの1日。曜日ごとの合計に使う)・
  //   cookAt(料理の時刻、fd の起床から)・cookM(料理の番号 0〜20)・sleepStart(睡眠の最初の刻み)・pb(前の時間帯の番号。なければ -1)
  PKO.weekStepsOf = function (plan) {
    const days = plan.days, out = [];
    let pb = -1;
    // fd の起床から数えた料理の時刻と番号(その日の3食と、翌日の3食)
    const mealsOf = fd => {
      const L = days[fd].mealT.map((t, k) => ({ t, k, m: 3 * fd + k }));
      if (fd < 6) days[fd + 1].mealT.forEach((t, k) => L.push({ t: days[fd].nextWakeH + t, k, m: 3 * (fd + 1) + k }));
      return L;
    };
    const block = (d, bi, fd, t0, segs) => {
      const L = mealsOf(fd), bs = t0;
      let first = true;
      for (const g of segs) {
        if (!(g.len > 1e-9)) continue;
        const n = Math.ceil(g.len / 0.5), dt = g.len / n;
        for (let s = 0; s < n; s++) {
          const start = t0 + s * dt, mid = start + dt / 2;
          const nm = L.find(x => mid < x.t);
          const meal = nm ? nm.m : (fd + 2 <= 6 ? 3 * (fd + 2) : -1);
          let cookK = -1, cookAt = null, cookM = -1;
          for (const x of L) if (x.t >= start - 1e-9 && x.t < start + dt - 1e-9) { cookK = x.k; cookAt = x.t; cookM = x.m; }
          out.push({ d, bi, dt, sleep: g.sleep, meal, cookK, first, fd, bs, gd: g.gd, cookAt, cookM, sleepStart: g.sleep && s === 0, pb });
          first = false;
        }
        t0 += g.len;
      }
      if (!first) pb = d * 3 + bi;
      return t0;
    };
    // 月曜の起床から1回目の編成替えまで(日曜の3つ目の時間帯のチーム)
    block(6, 2, 0, 0, [{ len: days[0].swapT[0], sleep: false, gd: 0 }]);
    for (let d = 0; d < 7; d++) {
      const t = days[d], s = t.swapT;
      let t0 = s[0];
      t0 = block(d, 0, d, t0, [{ len: s[1] - s[0], sleep: false, gd: d }]);
      t0 = block(d, 1, d, t0, [{ len: s[2] - s[1], sleep: false, gd: d }]);
      const segs = [{ len: t.awake - s[2], sleep: false, gd: d }, { len: t.nextWakeH - t.awake, sleep: true, gd: d }];
      if (d < 6) segs.push({ len: days[d + 1].swapT[0], sleep: false, gd: d + 1 });
      block(d, 2, d, t0, segs);
    }
    return out;
  };

  // ---- 立て直し(T-014):週の途中から計算する ----
  // ゲームの時間帯(攻略Wiki「料理」):朝 4:00〜11:59・昼 12:00〜17:59・夜 18:00〜翌3:59。1日は朝4時に切り替わる(「睡眠計測の仕様」)。
  // 返り値 { d(月=0), k(朝0・昼1・夜2), m(週の何食目 0〜20) }
  PKO.gameMealAt = function (date) {
    const h = date.getHours();
    let d = (date.getDay() + 6) % 7;
    if (h < 4) d = (d + 6) % 7;   // 0:00〜3:59 は前の日の夜
    const k = h >= 4 && h < 12 ? 0 : h >= 12 && h < 18 ? 1 : 2;
    return { d, k, m: 3 * d + k };
  };
  // 立て直しの始まり:m0(まだ作っていない最初のごはん。0〜20)から、計算を始める刻み(STEP_LIST の番号)を決める。
  // 月曜の朝ごはん(m0 = 0)なら週の始まりから(週はじめの予定と同じ計算になる)。ほかは、そのごはんを作る刻みから(今の在庫でそのごはんを作り、そこから先を計算する)。
  // cooked(その時間帯のごはんはもう作った)なら、m0 を作った刻みの次から始め、m0 も過ぎたごはんにする。返り値 { startMeal, s0, startBlock } か null(今週のごはんが残っていない)
  PKO.rebuildStartOf = function (steps, m, cooked) {
    const startMeal = cooked ? m + 1 : m;
    if (!(startMeal >= 0 && startMeal <= 20)) return null;
    let s0 = 0;
    if (startMeal > 0) {
      const k = steps.findIndex(st => st.cookM === m);
      if (k < 0) return null;
      s0 = cooked ? k + 1 : k;
      if (s0 >= steps.length) return null;
    }
    const st = steps[s0];
    return { startMeal, s0, startBlock: startMeal === 0 ? 0 : st.d * 3 + st.bi };   // 週の始まりの刻みは日曜の3つ目の時間帯のチーム(表示は月曜の朝から)
  };

  // 前の版の形の睡眠の同期({ night, nap })。x は set(sleepSync を持つ)か条件(nightSync・napSync の項目)。「毎日同じ」の値の確かめと表示に使う。
  // 返り値 { night, nap } それぞれ { on, at, score(入れた値), eff(計算に使うスコア) }。昼寝(1回目)とその夜の睡眠(2回目)で合計100まで、昼寝18未満は回復しない
  PKO.sleepSyncOf = function (x) {
    x = x || {};
    const s = x.sleepSync || ("nightSyncOn" in x || "napSyncOn" in x ? { night: { on: x.nightSyncOn, at: x.nightSyncAt, score: x.nightSyncScore }, nap: { on: x.napSyncOn, at: x.napSyncAt, score: x.napSyncScore } } : {});
    const one = (o, on, at, score) => {
      o = o || {};
      const a = Number(o.at), sc = Number(o.score);
      return { on: typeof o.on === "boolean" ? o.on : on, at: o.at !== "" && o.at != null && Number.isFinite(a) ? Math.max(0, a) : at, score: o.score !== "" && o.score != null && Number.isFinite(sc) ? Math.min(100, Math.max(0, sc)) : score };
    };
    const night = one(s.night, true, 0, 100), nap = one(s.nap, false, 6, 30);
    nap.eff = nap.on && nap.score >= PKO.NAP_MIN_SCORE ? nap.score : 0;
    night.eff = night.on ? Math.min(night.score, 100 - nap.eff) : 0;
    return { night, nap };
  };
  // 睡眠の同期の時刻が正しいか。だめなら理由の文(曜日ごとなら「X曜:」つき)、よければ ""(料理・就寝などの時刻の誤りは timingOf・weekPlanOf の error)
  PKO.sleepSyncError = function (cond) {
    const p = PKO.weekPlanOf(cond);
    const k = p.days.findIndex(t => t.syncError);
    return k < 0 ? "" : (p.perDay ? `${PKO.DAY_NAMES ? PKO.DAY_NAMES[k] + "曜:" : ""}` : "") + p.days[k].error;
  };
  // 料理の大成功の基本の確率(0〜1)。日曜は元ツールのデータと同じく +20%
  PKO.ccBaseOf = cond => {
    const raw = cond && cond.ccBase;
    if (raw === "" || raw == null) return 0.1;   // 空欄は元ツールと同じ10%
    const v = Number(raw);
    return Number.isFinite(v) ? Math.min(PKO.CC_BASE_MAX, Math.max(0, v)) / 100 : 0.1;
  };

  // 元ツールの num():空・不正なら既定値
  function num(v, def) {
    if (v === "" || v == null) return def;
    const n = Number(v);
    return Number.isFinite(n) ? n : def;
  }

  // cond: 条件 / recipeLv: { mode, uniform, levels } / stock: { 食材名: 個数 } / names: { TYPE_NAMES, ING_NAMES }
  PKO.buildSettings = function (cond, recipeLv, stock, names) {
    const rawScope = cond && cond.scope;
    cond = PKO.normalizeCond(cond);
    recipeLv = recipeLv || {};
    stock = stock || {};
    const TYPES = names.TYPE_NAMES, INGS = names.ING_NAMES;
    const list = cond.events.on ? cond.events.list.filter(e => PKO.EV_KINDS[e.kind]).map(e => ({ kind: e.kind, target: e.target || "all", value: Number(e.value), ing: e.ing || "" })).filter(e => Number.isFinite(e.value)) : [];
    const prod = k => list.filter(e => e.kind === k).reduce((a, e) => a * (e.value > 0 ? e.value : 1), 1);
    const sum = k => list.filter(e => e.kind === k).reduce((a, e) => a + e.value, 0);
    const mode = cond.mode || "normal";
    // EX(仮)(PKO.EX_KARI)はゲーム未実装のため、シアンの砂浜EX(cyan)の補正を流用する
    const exMode = mode === "wakakusa" ? "wakakusa" : (mode === "cyan" || PKO.EX_KARI[mode]) ? "cyan" : "normal";
    // 元ツールは EX の選択欄の初期値が TYPE_NAMES[0..2]
    const ex = { mode: exMode, main: cond.main || TYPES[0], sub1: cond.sub1 || TYPES[1], sub2: cond.sub2 || TYPES[2], buff: cond.exBuff || "berry" };
    const manual = cond.stockInput === "manual";
    const stockVec = manual ? INGS.map(n => Math.max(0, Math.floor(num(stock[n], 0)))) : null;
    const uniform = Math.min(70, Math.max(1, Math.round(num(recipeLv.uniform, 30))));
    let recipeLvMap = null;
    if (recipeLv.mode === "each") {
      recipeLvMap = {};
      // 元ツールは読み込み時に clampLv(1〜70に丸める)を通している
      for (const [k, v] of Object.entries(recipeLv.levels || {})) if (v !== "" && v != null && Number.isFinite(Number(v))) recipeLvMap[k] = Math.min(70, Math.max(1, Math.round(Number(v))));
    }
    // 備蓄「自動」は、ゲームのバッグの上限(800個)までで止める。「手動」は実際に持っている数なので超えてもそのまま
    const autoStock = Math.min(PKO.STOCK_MAX, Math.max(0, Math.floor(num(cond.stock, 0))));
    // 2食目(月曜昼)以降のおてブ回収食材。1つでも正の個数があるときだけ配列にし、なければ null(計算に影響させない)
    const ci = cond.carryIngs && Object.keys(cond.carryIngs).length ? cond.carryIngs : null;
    let carryIngsVec = ci ? INGS.map(n => Math.max(0, Math.floor(num(ci[n], 0)))) : null;
    if (carryIngsVec && !carryIngsVec.some(v => v > 0)) carryIngsVec = null;
    // 月曜の朝に、日曜にためたサイコブレイクで付くきのみゾーン(%)。0なら null(計算に影響させない)
    const carryZone = Math.min(PKO.ZONE_MAX || 24, Math.max(0, num(cond.carryZone, 0)));
    return {
      field: Math.max(0, num(cond.field, 0)) / 100,
      pot: Math.max(0, Math.floor(num(cond.pot, 15))),
      recipeLv: uniform,
      // 元ツールは画面のチェックボックスの並び(TYPE_NAMES の順)で集める
      favs: exMode !== "normal" ? [ex.main, ex.sub1, ex.sub2] : (PKO.FIELD_FAVS[mode] || TYPES.filter(t => cond.favs.includes(t))),
      e0: Math.min(150, Math.max(0, num(cond.e0, 100))),
      genre: cond.genre || "",
      stockManual: manual,
      stockVec,
      stockTotal: manual ? stockVec.reduce((a, b) => a + b, 0) : autoStock,
      stockN: manual ? 0 : autoStock,
      carryBoostE: Math.max(0, num(cond.carryBoost, 0)),
      carryPot: Math.max(0, Math.floor(num(cond.carryPot, 0))),
      carryCC: Math.min(100, Math.max(0, num(cond.carryCC, 0))) / 100,
      carryIngsVec,
      zone0: carryZone > 0 ? { "エスパー": carryZone } : null,
      stockMode: cond.stockMode || "all",
      recipeLvMap,
      teamSize: 5,
      // 1週間の段取り(T-012:曜日ごとの時刻・編成替え・睡眠の同期と回復するチーム)。js/nito-sim.js が使う
      plan: PKO.weekPlanOf(cond),
      // 「毎日同じ」の睡眠の同期(前の版の形。表示と確かめ用)
      sleepSync: { night: { on: cond.nightSyncOn, at: cond.nightSyncAt, score: cond.nightSyncScore }, nap: { on: cond.napSyncOn, at: cond.napSyncAt, score: cond.napSyncScore } },
      scope: (rawScope === "core" || rawScope === "all" || rawScope === "both") ? rawScope : (cond.scope || "both"),
      ex, effects: list,
      dishMul: prod("dishMult"), potAdd: sum("potAdd"), potMult: prod("potMult"), cookHeal: sum("cookHeal"),
      ingBoost: list.filter(e => e.kind === "ingBoost" && e.ing).map(e => ({ ing: e.ing, m: e.value > 0 ? e.value : 1 }))
    };
  };
  PKO.EFFORT = { quick: 0.4, fast: 0.4, normal: 1, deep: 3 };   // quick(さっと):探し方は fast と同じ。仕上げの違いは js/worker.js

  // 料理チャンスの積み上げ:expectedGreatSuccess(optimizer.js 565行目)と同じ計算を、分布を残しながら行う。
  // 返り値:mu(期待倍率)・p(大成功確率)は engine と同じ値。stack[m] = その料理の時点の積み上げの期待値(0〜cap)
  PKO.ccExpect = function (acc, G, capPercent) {
    const cap = capPercent / 100, step = 0.005;
    const S = Math.round(cap / step) + 1;
    let P = new Float64Array(S); P[0] = 1;
    const mu = new Float64Array(21), pe = new Float64Array(21), stack = new Float64Array(21), after = new Float64Array(21);
    for (let m = 0; m < 21; m++) {
      const sunday = Math.floor(m / 3) === 6;
      const shift = acc[m] / step;
      if (shift > 1e-12) {
        const Q = new Float64Array(S), lo = Math.floor(shift), fr = shift - lo;
        for (let s = 0; s < S; s++) {
          if (P[s] === 0) continue;
          Q[Math.min(S - 1, s + lo)] += P[s] * (1 - fr);
          Q[Math.min(S - 1, s + lo + 1)] += P[s] * fr;
        }
        P = Q;
      }
      const p0 = sunday ? G.sundayRate : G.baseRate, mult = sunday ? G.sundayMultiplier : G.multiplier;
      const R = new Float64Array(S);
      let ev = 0, succ = 0, st = 0;
      for (let s = 0; s < S; s++) {
        if (P[s] === 0) continue;
        const p = Math.min(1, p0 + s * step);
        st += P[s] * s * step;
        ev += P[s] * (1 + p * (mult - 1)); succ += P[s] * p; R[s] = P[s] * (1 - p);
      }
      R[0] += succ; mu[m] = ev; pe[m] = succ; stack[m] = st; P = R;
      let rest = 0; for (let s = 0; s < S; s++) rest += P[s] * s * step;
      after[m] = rest;   // 料理のあとに残る積み上げの期待値(大成功しなかった分)
    }
    return { mu, p: pe, stack, after };
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

/* 設定のバックアップ(右上の「⋯」メニュー)。BOX・最適化の結果・実績は入れない。
 * 入れるもの:条件タブの設定(cond)・レシピLv(recipeLv)・食材の備蓄(stock)・表示(theme)。画面と tests で使う(document を使わない) */
(function (root) {
  "use strict";
  const PKO = root.PKO = root.PKO || {};
  PKO.SETTINGS_APP = "hensei-navi";
  PKO.STOCK_PRESET_COUNT = 6;
  PKO.defaultStockPresetName = i => `パターン${i + 1}`;
  const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
  const pad = n => String(n).padStart(2, "0");

  // 備蓄オブジェクト:{ 食材名: 個数 }(空欄は "")。0以上の整数だけ残す
  function sanitizeStockObj(raw) {
    const out = {};
    if (isObj(raw)) for (const [k, v] of Object.entries(raw)) {
      if (v === "") { out[k] = ""; continue; }
      const n = Math.floor(Number(v));
      if (Number.isFinite(n) && n >= 0) out[k] = n;
    }
    return out;
  }
  PKO.sanitizeStock = sanitizeStockObj;
  PKO.stockTotalCount = function (stock) {
    if (!isObj(stock)) return 0;
    let sum = 0;
    for (const v of Object.values(stock)) {
      const n = Math.floor(Number(v));
      if (Number.isFinite(n) && n > 0) sum += n;
    }
    return sum;
  };
  // 食材BOX(週末備蓄)の6パターン:{ active: 0..5, slots: [{ name, stock }, ...] }
  // raw がない(初回移行)ときは、既存の fallbackStock をパターン1に引き継ぐ
  PKO.normalizeStockPresets = function (raw, fallbackStock) {
    const N = PKO.STOCK_PRESET_COUNT;
    if (!isObj(raw) || !Array.isArray(raw.slots)) {
      return {
        active: 0,
        slots: Array.from({ length: N }, (_, i) => ({
          name: PKO.defaultStockPresetName(i),
          stock: i === 0 ? sanitizeStockObj(fallbackStock) : {}
        }))
      };
    }
    const ai = Math.floor(Number(raw.active));
    const active = Number.isFinite(ai) ? Math.min(N - 1, Math.max(0, ai)) : 0;
    const slots = Array.from({ length: N }, (_, i) => {
      const src = isObj(raw.slots[i]) ? raw.slots[i] : null;
      const nm = src && typeof src.name === "string" ? src.name.trim().slice(0, 20) : "";
      return {
        name: nm || PKO.defaultStockPresetName(i),
        stock: src ? sanitizeStockObj(src.stock) : {}
      };
    });
    return { active, slots };
  };

  // ファイル名:hensei-navi_settings_20261203.json(端末の日付)
  PKO.settingsBackupName = function (d) {
    d = d || new Date();
    return `${PKO.SETTINGS_APP}_settings_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`;
  };
  PKO.settingsBackupJson = function (s, theme) {
    const out = {
      app: PKO.SETTINGS_APP, kind: "settings", version: 1, exportedAt: new Date().toISOString(),
      cond: s.cond, recipeLv: s.recipeLv, stock: s.stock, theme: theme === "light" || theme === "dark" ? theme : "system"
    };
    if (s && isObj(s.stockPresets) && Array.isArray(s.stockPresets.slots)) {
      out.stockPresets = PKO.normalizeStockPresets(s.stockPresets, s.stock);
    }
    if (s && typeof s.maskSpecies === "boolean") {
      out.maskSpecies = s.maskSpecies;
    }
    return JSON.stringify(out, null, 2);
  };

  // 読み込む前の確かめ。返り値 { ok:true, data:{ cond, recipeLv, stock, stockPresets, maskSpecies, theme, exportedAt } } か { ok:false, error }
  PKO.parseSettingsBackup = function (text) {
    const t = String(text == null ? "" : text).replace(/^﻿/, "").trim();
    if (!t) return { ok: false, error: "ファイルが空です" };
    let d;
    try { d = JSON.parse(t); }
    catch (e) {
      const csv = /^[^\n]*,[^\n]*\n/.test(t);
      return { ok: false, error: csv ? "CSVのファイルです。BOXの取り込みは、BOX画面の「インポート」から読み込んでください" : "設定のバックアップ(JSON)として読めませんでした" };
    }
    if (isObj(d) && Array.isArray(d.box)) return { ok: false, error: "BOXの書き出し(このアプリのJSON)です。BOXの取り込みは、BOX画面の「インポート」から読み込んでください" };
    if (isObj(d) && (d.app === "pokesleep-ingredient-simulator" || Array.isArray(d.pokemon))) return { ok: false, error: "パパさんツールのJSON(ポケモンの一覧)です。BOXの取り込みは、BOX画面の「インポート」から読み込んでください" };
    if (Array.isArray(d)) return { ok: false, error: "ポケモンの一覧のようです。BOXの取り込みは、BOX画面の「インポート」から読み込んでください" };
    if (!isObj(d) || d.app !== PKO.SETTINGS_APP || d.kind !== "settings") return { ok: false, error: "編成ナビの設定のバックアップではありません" };
    if (!(Number(d.version) >= 1)) return { ok: false, error: "設定のバックアップの版が分かりません" };
    if (Number(d.version) > 1) return { ok: false, error: "新しい版の編成ナビで書き出した設定です。アプリを新しくしてから読み込んでください" };
    if (!isObj(d.cond)) return { ok: false, error: "条件の設定が入っていません" };
    // レシピLv:{ mode, uniform, levels }。レベルは1以上の数だけ残す
    const rl = isObj(d.recipeLv) ? d.recipeLv : {};
    const levels = {};
    if (isObj(rl.levels)) for (const [k, v] of Object.entries(rl.levels)) { const n = Math.round(Number(v)); if (v !== "" && v != null && Number.isFinite(n) && n >= 1) levels[k] = n; }
    const u = Math.round(Number(rl.uniform));
    const recipeLv = { mode: rl.mode === "each" ? "each" : "uniform", uniform: Number.isFinite(u) && u >= 1 ? Math.min(70, u) : 30, levels, updatedAt: Date.now() };
    // 備蓄:{ 食材名: 個数 }(空欄は "")。0以上の整数だけ残す
    const stock = sanitizeStockObj(d.stock);
    // 備蓄の6パターン(任意項目。古いバックアップには入っていないので null)
    const stockPresets = (isObj(d.stockPresets) && Array.isArray(d.stockPresets.slots))
      ? PKO.normalizeStockPresets(d.stockPresets, stock)
      : null;
    // 種族名マスキング(任意項目。古いバックアップには入っていないので null)
    const maskSpecies = typeof d.maskSpecies === "boolean" ? d.maskSpecies : null;
    const theme = d.theme === "light" || d.theme === "dark" ? d.theme : "system";
    return { ok: true, data: { cond: PKO.normalizeCond(d.cond), recipeLv, stock, stockPresets, maskSpecies, theme, exportedAt: typeof d.exportedAt === "string" ? d.exportedAt : "" } };
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

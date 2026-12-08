/* 条件(pkopt_cond_v1)・レシピLv・備蓄から、engine に渡す set を作る。
 * 元ツールの getSettings(optimizer.js 2030行目付近)と同じ値になるように書いている。
 * 画面と Worker の両方で使う(document を使わない)。 */
(function (root) {
  "use strict";
  const PKO = root.PKO = root.PKO || {};

  PKO.CC_BASE_MAX = 10;   // 料理の大成功の基本の確率の上限(%)
  PKO.defaultCond = function () {
    return {
      mode: "normal", favs: [], main: "", sub1: "", sub2: "", exBuff: "berry",
      field: 0, pot: 15, e0: 100, genre: "",
      stockInput: "auto", stock: 0, stockMode: "all",
      carryBoost: 0, carryPot: 0, carryCC: 0,
      camp: false, sleepTap: false,
      events: { on: false, list: [] },
      effort: "normal", scope: "both", candLimit: 200,
      wake: { mode: "same", same: "07:00", days: ["07:00", "07:00", "07:00", "07:00", "07:00", "07:00", "07:00"] },
      // 料理の時刻(朝・昼・夜)と就寝時刻。毎日同じ。既定は元ツールと同じ(起床の1・7・13時間後、起床の15.5時間後に就寝)
      meals: ["08:00", "14:00", "20:00"], bed: "22:30",
      ccBase: 10,   // 料理の大成功の基本の確率(%)。元ツールのデータは10%(日曜は+20%)
      // 育成の入れ替え朝:チェックした曜日(月〜日)の朝、睡眠チームの5匹全員が、朝ごはんとスキル発動の後も元気100以上になる編成を探す。睡眠スコアは0〜100
      trainSwapDays: [false, false, false, false, false, false, false], trainSwapSleepScore: 100,
      // 睡眠の同期(T-013):夜の睡眠と昼寝。At は起床からの時間(0.5時間刻み)、Score は睡眠スコア(0〜100)。毎日同じ。
      // 既定は今までと同じ(夜の睡眠を起床と同時に同期、スコア100、昼寝なし)。trainSwapSleepScore は使わなくなった(夜の睡眠のスコアにまとめた)
      nightSyncOn: true, nightSyncAt: 0, nightSyncScore: 100,
      napSyncOn: false, napSyncAt: 6, napSyncScore: 30
    };
  };
  PKO.normalizeCond = function (o) {
    const d = PKO.defaultCond();
    if (!o || typeof o !== "object") return d;
    const out = Object.assign(d, o);
    out.events = Object.assign({ on: false, list: [] }, o.events || {});
    if (!Array.isArray(out.events.list)) out.events.list = [];
    out.wake = Object.assign(d.wake, o.wake || {});
    if (!Array.isArray(out.wake.days) || out.wake.days.length !== 7) out.wake.days = d.wake.days.slice();
    if (!Array.isArray(out.favs)) out.favs = [];
    // 候補の上限は 5〜200匹(元ツールの保存上限 PAPA_MAX まで)。保存済みの値が外れていたら収める
    { const cap = PKO.PAPA_MAX || 200, n = Math.round(Number(out.candLimit) || 200); out.candLimit = Math.min(cap, Math.max(5, n)); }
    // 大成功の基本の確率は 0〜10%。保存済みの値が10より大きければ10にそろえる(空欄は10%の扱いのまま)
    if (out.ccBase !== "" && out.ccBase != null && Number.isFinite(Number(out.ccBase))) out.ccBase = Math.min(PKO.CC_BASE_MAX, Math.max(0, Number(out.ccBase)));
    // 育成の入れ替え朝:曜日は7つの真偽、睡眠スコアは0〜100の整数(空欄・不正は100)
    out.trainSwapDays = Array.from({ length: 7 }, (_, i) => Array.isArray(o.trainSwapDays) ? o.trainSwapDays[i] === true : false);
    { const n = Math.round(Number(out.trainSwapSleepScore)); out.trainSwapSleepScore = out.trainSwapSleepScore === "" || out.trainSwapSleepScore == null || !Number.isFinite(n) ? 100 : Math.min(100, Math.max(0, n)); }
    // 睡眠の同期:チェックは真偽、時刻は0〜23.5の0.5刻み(昼寝は0.5から)、スコアは0〜100の整数。空欄・不正は既定値
    {
      const at = (v, def, min) => { const x = Number(v); return v === "" || v == null || !Number.isFinite(x) ? def : Math.min(23.5, Math.max(min, Math.round(x * 2) / 2)); };
      const sc = (v, def) => { const x = Math.round(Number(v)); return v === "" || v == null || !Number.isFinite(x) ? def : Math.min(100, Math.max(0, x)); };
      const d0 = PKO.defaultCond();   // d は o を重ねたあとなので、既定値はここから取る
      out.nightSyncOn = o.nightSyncOn !== false; out.napSyncOn = o.napSyncOn === true;
      out.nightSyncAt = at(o.nightSyncAt, d0.nightSyncAt, 0); out.napSyncAt = at(o.napSyncAt, d0.napSyncAt, 0.5);
      out.nightSyncScore = sc(o.nightSyncScore, d0.nightSyncScore); out.napSyncScore = sc(o.napSyncScore, d0.napSyncScore);
    }
    // 時刻の項目がない古い保存データは、元ツールと同じ並び(起床の1・7・13時間後、15.5時間後に就寝)にする
    const wm = clockMin(out.wake.mode === "perDay" ? out.wake.days[PKO.repWakeDay(out.wake)] : out.wake.same);
    if (!Array.isArray(o.meals) || o.meals.length !== 3 || o.meals.some(x => clockMin(x) == null)) out.meals = PKO.MEAL_T.map(h => clockStr((wm ?? 420) + h * 60));
    if (clockMin(o.bed) == null) out.bed = clockStr((wm ?? 420) + 15.5 * 60);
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

  // 曜日ごとの起床のとき、計算に使う曜日(いちばん多い起床時刻の曜日。同数なら早い曜日)
  PKO.repWakeDay = function (wake) {
    if (!wake || wake.mode !== "perDay" || !Array.isArray(wake.days)) return 0;
    const n = {}; wake.days.forEach(x => { n[x] = (n[x] || 0) + 1; });
    let best = 0;
    wake.days.forEach((x, i) => { if (n[x] > n[wake.days[best]]) best = i; });
    return best;
  };

  // 起床からの時間(時間単位)にした、料理の時刻と時間帯の区切り。
  // x は条件(cond)か起床時刻(wake)。d は曜日(月=0)。省略すると計算に使う曜日
  // 返り値 { wakeMin, mealT:[朝,昼,夜], awake(起きている時間), blockStart:[0, 起床と就寝の中間, 就寝], ok, error }
  PKO.timingOf = function (x, d) {
    const cond = x && x.wake ? x : { wake: x };
    const wake = cond.wake || PKO.defaultCond().wake;
    if (d == null) d = PKO.repWakeDay(wake);
    const wm = clockMin(wake.mode === "perDay" ? wake.days[d] : wake.same) ?? 420;
    const rel = s => { const m = clockMin(s); return m == null ? null : (((m - wm) % 1440) + 1440) % 1440 / 60; };
    let mealT = Array.isArray(cond.meals) ? cond.meals.map(rel) : PKO.MEAL_T.slice();
    let awake = cond.bed != null ? rel(cond.bed) : PKO.BLOCK_START[2];
    let error = "";
    if (mealT.some(v => v == null) || awake == null) error = "時刻の書き方が正しくありません";
    else if (!(mealT[0] < mealT[1] && mealT[1] < mealT[2])) error = "料理の時刻は、起床 → 朝 → 昼 → 夜 の順になるようにしてください";
    else if (!(mealT[2] <= awake)) error = "夜の料理は、就寝より前にしてください";
    else if (awake < 6 || awake > 22) error = "起きている時間(起床〜就寝)は6〜22時間にしてください";
    const ok = !error;
    if (!ok) { mealT = PKO.MEAL_T.slice(); awake = PKO.BLOCK_START[2]; }
    return { wakeMin: wm, mealT, awake, blockStart: [0, awake / 2, awake], ok, error, d };
  };
  // 睡眠の同期(T-013)。x は set(sleepSync を持つ)か条件(nightSync・napSync の項目)。どちらもなければ今までどおり(夜の睡眠だけ、起床と同時、スコア100)。
  // 返り値 { night, nap } それぞれ { on, at(起床からの時間), score(入れた値), eff(計算に使うスコア) }。
  // 1日の睡眠スコアは合計100まで(昼寝とその夜の睡眠を同じ日とみなし、夜は「100 − 昼寝」で止める)。昼寝が18(1時間30分)未満なら回復しない(eff 0)
  PKO.NAP_MIN_SCORE = 18;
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
  // 睡眠の同期の時刻が、起きている間(起床〜就寝)にあるか。だめなら理由の文、よければ ""
  PKO.sleepSyncError = function (cond) {
    const c = PKO.normalizeCond(cond), t = PKO.timingOf(c);
    if (c.nightSyncOn && !(c.nightSyncAt < t.awake)) return "夜の睡眠の同期は、就寝より前の時刻にしてください";
    if (c.napSyncOn && !(c.napSyncAt < t.awake)) return "昼寝の同期は、就寝より前の時刻にしてください";
    return "";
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
    cond = PKO.normalizeCond(cond);
    recipeLv = recipeLv || {};
    stock = stock || {};
    const TYPES = names.TYPE_NAMES, INGS = names.ING_NAMES;
    const list = cond.events.on ? cond.events.list.filter(e => PKO.EV_KINDS[e.kind]).map(e => ({ kind: e.kind, target: e.target || "all", value: Number(e.value), ing: e.ing || "" })).filter(e => Number.isFinite(e.value)) : [];
    const prod = k => list.filter(e => e.kind === k).reduce((a, e) => a * (e.value > 0 ? e.value : 1), 1);
    const sum = k => list.filter(e => e.kind === k).reduce((a, e) => a + e.value, 0);
    const mode = cond.mode || "normal";
    const exMode = (mode === "wakakusa" || mode === "cyan") ? mode : "normal";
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
      stockTotal: manual ? stockVec.reduce((a, b) => a + b, 0) : Math.max(0, Math.floor(num(cond.stock, 0))),
      stockN: manual ? 0 : Math.max(0, Math.floor(num(cond.stock, 0))),
      carryBoostE: Math.max(0, num(cond.carryBoost, 0)),
      carryPot: Math.max(0, Math.floor(num(cond.carryPot, 0))),
      carryCC: Math.min(100, Math.max(0, num(cond.carryCC, 0))) / 100,
      stockMode: cond.stockMode || "all",
      recipeLvMap,
      teamSize: 5,
      trainSwapDays: cond.trainSwapDays.slice(), trainSwapSleepScore: cond.trainSwapSleepScore,   // 育成の入れ替え朝(月〜日の真偽。睡眠スコアは計算に使わない)
      sleepSync: { night: { on: cond.nightSyncOn, at: cond.nightSyncAt, score: cond.nightSyncScore }, nap: { on: cond.napSyncOn, at: cond.napSyncAt, score: cond.napSyncScore } },   // 睡眠の同期(T-013)
      scope: cond.scope || "both",
      ex, effects: list,
      dishMul: prod("dishMult"), potAdd: sum("potAdd"), potMult: prod("potMult"), cookHeal: sum("cookHeal"),
      ingBoost: list.filter(e => e.kind === "ingBoost" && e.ing).map(e => ({ ing: e.ing, m: e.value > 0 ? e.value : 1 }))
    };
  };
  PKO.EFFORT = { fast: 0.4, normal: 1, deep: 3 };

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
  const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
  const pad = n => String(n).padStart(2, "0");

  // ファイル名:hensei-navi_settings_20261203.json(端末の日付)
  PKO.settingsBackupName = function (d) {
    d = d || new Date();
    return `${PKO.SETTINGS_APP}_settings_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`;
  };
  PKO.settingsBackupJson = function (s, theme) {
    return JSON.stringify({
      app: PKO.SETTINGS_APP, kind: "settings", version: 1, exportedAt: new Date().toISOString(),
      cond: s.cond, recipeLv: s.recipeLv, stock: s.stock, theme: theme === "light" || theme === "dark" ? theme : "system"
    }, null, 2);
  };

  // 読み込む前の確かめ。返り値 { ok:true, data:{ cond, recipeLv, stock, theme, exportedAt } } か { ok:false, error }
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
    const stock = {};
    if (isObj(d.stock)) for (const [k, v] of Object.entries(d.stock)) {
      if (v === "") { stock[k] = ""; continue; }
      const n = Math.floor(Number(v));
      if (Number.isFinite(n) && n >= 0) stock[k] = n;
    }
    const theme = d.theme === "light" || d.theme === "dark" ? d.theme : "system";
    return { ok: true, data: { cond: PKO.normalizeCond(d.cond), recipeLv, stock, theme, exportedAt: typeof d.exportedAt === "string" ? d.exportedAt : "" } };
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

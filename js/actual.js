/* 実績(ホーム画面の総エナジー)の区切りと、予測の累計
 *  ・週は月曜4:00に切り替わる(ゲームの総エナジーもここで0に戻る)
 *  ・その日の実績 = 翌日の朝ごはんの前の総エナジー。撮影が朝ごはんの時刻より前なら前日分
 *  ・日曜は、月曜4:00より前の最後の1枚で〆る。月曜4:00以降は新しい週
 *  ・予測は最適化の結果から、同じ曜日・同じ時刻までの累計を出す
 *    (きのみ・スキルはその日のぶんを24時間で均等に、料理は条件タブの料理の時刻に足す近似)
 *  ・cond は条件(時刻を含む)。起床時刻(wake)だけを渡すと、料理は起床の1・7・13時間後とみなす */
(function (root) {
  "use strict";
  const PKO = root.PKO = root.PKO || {};
  const DAY = 86400000;

  const wakeMinOf = (wake, d) => {
    const s = wake && (wake.mode === "perDay" ? wake.days[d] : wake.same);
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || ""));
    return m ? Number(m[1]) * 60 + Number(m[2]) : 7 * 60;
  };
  PKO.wakeMinOf = wakeMinOf;

  // その時刻が属する週の始まり(月曜4:00、端末の時刻)
  PKO.weekStartOf = function (t) {
    const d = new Date(t);
    const dow = (d.getDay() + 6) % 7;   // 月=0
    const ws = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow, 4, 0, 0, 0);
    if (d < ws) ws.setDate(ws.getDate() - 7);
    return ws;
  };
  const weekKey = ws => `${ws.getFullYear()}-${String(ws.getMonth() + 1).padStart(2, "0")}-${String(ws.getDate()).padStart(2, "0")}`;
  PKO.weekKey = weekKey;

  // 記録がどの週の何曜日の分か。返り値 { week, d, beforeFirstMeal, hours(その曜日の起床からの時間), full, prevBlocked }
  //  forPrevDay(省略可、true):「前の日の1日分」として記録する。曜日は前日、比べる予測は1日分(hours は24)。
  //   すでに時刻で前日分になる記録(翌日の朝ごはん前など)は、二重に前へずらさない。
  //   月曜4:00以降は新しい週(ゲームの総エナジーが0に戻る)なので、月曜の日付では前日にできない(prevBlocked。指定は無視して今までどおり決める)
  PKO.dayOfRecord = function (t, x, forPrevDay) {
    const wake = x && x.wake ? x.wake : x;
    t = new Date(t);
    const ws = PKO.weekStartOf(t);
    const monday0 = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate());
    const cal = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - monday0) / DAY);   // 0〜7(7は翌週の月曜0〜4時)
    const min = t.getHours() * 60 + t.getMinutes();
    let d = cal;
    const auto = cal >= 7 || min < wakeMinOf(wake, cal % 7) + PKO.timingOf(x, cal % 7).mealT[0] * 60;
    if (auto) d = cal - 1;
    const prevBlocked = cal === 0;   // 月曜4:00以降
    let full = false;
    if (forPrevDay === true && !prevBlocked) { d = cal - 1; full = true; }
    let beforeFirstMeal = false;
    if (d < 0) { d = 0; beforeFirstMeal = true; }   // 月曜4:00〜朝ごはんの前:新しい週の始まり
    if (d > 6) d = 6;
    const wakeAt = new Date(monday0.getTime() + d * DAY + wakeMinOf(wake, d) * 60000);
    return { week: weekKey(ws), d, beforeFirstMeal, hours: full ? 24 : (t - wakeAt) / 3600000, full, auto, prevBlocked };
  };
  const recPrev = r => r && r.forPrevDay === true;

  // 記録を画面に出すときの説明(「木曜の1日分になります」など)。at は "YYYY-MM-DDTHH:MM"
  PKO.recordPlacementText = function (at, forPrevDay, x) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(at || ""))) return "";
    const info = PKO.dayOfRecord(at, x, forPrevDay === true);
    const dn = PKO.DAY_NAMES[info.d] + "曜";
    if (forPrevDay === true && info.prevBlocked) return "月曜4:00からは新しい週なので、前の日の分にはできません";
    if (info.beforeFirstMeal) return "月曜4:00〜朝ごはんの前は新しい週のはじめで、どの曜日にも入りません";
    if (info.full) return `${dn}の1日分になります`;
    if (info.auto) return `${dn}の分になります(翌朝の朝ごはん前の記録)`;
    return `${dn}の途中(${String(at).slice(11, 16)}まで)の記録になります`;
  };

  // 記録ごとに、どの週のどの曜日の分か・使われるかを返す。返り値 Map(id → { week, d, beforeFirstMeal, full, used, winner })
  //  同じ曜日に記録が2つ以上あるときは、あとの時刻の1つだけが使われる(actualWeek と同じ決め方)
  PKO.recordPlacements = function (records, x) {
    const out = new Map(), win = new Map();
    for (const r of records || []) {
      const info = PKO.dayOfRecord(r.at, x, recPrev(r));
      const e = { week: info.week, d: info.d, beforeFirstMeal: info.beforeFirstMeal, full: info.full, used: false, winner: null };
      out.set(r.id, e);
      if (info.beforeFirstMeal) continue;
      const k = info.week + "#" + info.d, cur = win.get(k);
      if (!cur || new Date(r.at) > new Date(cur.at)) win.set(k, r);
    }
    for (const r of records || []) {
      const e = out.get(r.id);
      if (e.beforeFirstMeal) continue;
      const w = win.get(e.week + "#" + e.d);
      e.winner = w; e.used = w === r;
    }
    return out;
  };

  // 予測の累計:d 曜日の起床から hours 時間たった時点まで
  PKO.predictedCumAt = function (result, d, hours, mealT) {
    mealT = mealT || PKO.MEAL_T;
    if (!result || !result.dayTot) return null;
    let s = 0;
    for (let k = 0; k < d; k++) s += result.dayTot[k];
    const h = Math.max(0, Math.min(24, hours));
    const dayE = result.dayE ? result.dayE[d] : result.dayTot[d] - [0, 1, 2].reduce((a, k) => a + result.meals[3 * d + k].energy, 0);
    s += dayE * h / 24;
    for (let k = 0; k < 3; k++) if (hours >= mealT[k]) s += result.meals[3 * d + k].energy;
    return s;
  };
  PKO.predictedDayEnd = (result, d) => result && result.dayTot ? result.dayTot.slice(0, d + 1).reduce((a, b) => a + b, 0) : null;

  // 週ごとのまとめ。records: [{ id, at, total }]、whistleLogs(省略可): [{ id, at, count, berryPer, berryTotal, ... }]。
  // 返り値 { week, days:[{ d, rec, cum, daily, pred, predEnd }], whistle?: { count, berryTotal, logs } }
  PKO.actualWeek = function (records, cond, week, result, whistleLogs) {
    const days = Array.from({ length: 7 }, (_, d) => ({ d, rec: null, info: null }));
    for (const r of records) {
      const info = PKO.dayOfRecord(r.at, cond, recPrev(r));
      if (info.week !== week || info.beforeFirstMeal) continue;
      const cur = days[info.d];
      if (!cur.rec || new Date(r.at) > new Date(cur.rec.at)) { cur.rec = r; cur.info = info; }
    }
    // 該当週の笛記録(きのみエナジーのみ予測に足す。食材は立て直し在庫側で計算されるため足さない)
    const weekWhistles = [];
    if (Array.isArray(whistleLogs) && whistleLogs.length) {
      for (const raw of whistleLogs) {
        const w = PKO.sanitizeWhistleLogEntry ? PKO.sanitizeWhistleLogEntry(raw) : raw;
        if (!w || !w.at) continue;
        const info = PKO.dayOfRecord(w.at, cond);
        if (info.week !== week) continue;
        const ts = new Date(w.at).getTime();
        if (!Number.isFinite(ts)) continue;
        weekWhistles.push({ entry: w, d: info.d, ts });
      }
      weekWhistles.sort((a, b) => a.ts - b.ts);
    }
    const whistleUpToTime = ts => {
      let s = 0;
      for (const x of weekWhistles) if (x.ts <= ts) s += x.entry.berryTotal;
      return s;
    };
    const whistleUpToDay = d => {
      let s = 0;
      for (const x of weekWhistles) if (x.d <= d) s += x.entry.berryTotal;
      return s;
    };
    const whistleAtDay = d => {
      let s = 0;
      for (const x of weekWhistles) if (x.d === d) s += x.entry.berryTotal;
      return s;
    };
    let prevCum = 0, prevKnown = true;
    for (const x of days) {
      x.cum = x.rec ? x.rec.total : null;
      x.daily = x.rec && prevKnown ? x.cum - prevCum : null;
      if (x.rec) { prevCum = x.cum; prevKnown = true; } else prevKnown = false;
      const basePred = x.rec && result ? PKO.predictedCumAt(result, x.d, x.info.hours, PKO.timingOf(cond, x.d).mealT) : null;
      const baseEnd = result ? PKO.predictedDayEnd(result, x.d) : null;
      const wDay = weekWhistles.length ? whistleAtDay(x.d) : 0;
      if (weekWhistles.length) {
        const recTs = x.rec ? new Date(x.rec.at).getTime() : NaN;
        // 前の日の1日分の記録は、記録の時刻でなく、その日の終わりまでに吹いた分を足す
        const wUpTo = x.info && x.info.full ? whistleUpToDay(x.d) : (Number.isFinite(recTs) ? whistleUpToTime(recTs) : 0);
        x.pred = basePred != null ? basePred + wUpTo : null;
        x.predEnd = baseEnd != null ? baseEnd + whistleUpToDay(x.d) : null;
      } else {
        x.pred = basePred;
        x.predEnd = baseEnd;
      }
      x.predBreakdown = result ? PKO.dailyPredBreakdown(result, x.d, wDay) : null;
      x.predDaily = x.predBreakdown ? x.predBreakdown.total : null;
      // その日の途中までの実績と比べるための予測(記録の時刻までの分。1日の終わりまで記録した日は predDaily と同じ)
      const rest = x.pred != null && x.predEnd != null ? Math.max(0, x.predEnd - x.pred) : 0;
      x.predDailyCmp = x.predDaily != null ? Math.max(0, x.predDaily - rest) : null;
      x.partialDay = x.predDaily != null && x.predDailyCmp < x.predDaily - 0.5;
    }
    const out = { week, days };
    if (weekWhistles.length) {
      // 最後の実績の時点までに吹いた分(シェアの「〇曜時点」の文に使う。実績がなければ null)
      let lastTs = NaN, lastDay = null;
      for (const x of days) if (x.rec) { lastDay = x; lastTs = new Date(x.rec.at).getTime(); }   // いちばん後ろの曜日の記録
      const upto = lastDay ? weekWhistles.filter(x => lastDay.info && lastDay.info.full ? x.d <= lastDay.d : x.ts <= lastTs) : null;
      out.whistleAtLast = upto ? { count: upto.reduce((a, x) => a + x.entry.count, 0), berryTotal: upto.reduce((a, x) => a + x.entry.berryTotal, 0) } : null;
      out.whistle = {
        count: weekWhistles.reduce((a, x) => a + x.entry.count, 0),
        berryTotal: weekWhistles.reduce((a, x) => a + x.entry.berryTotal, 0),
        logs: weekWhistles.map(x => x.entry)
      };
    }
    return out;
  };
  PKO.weeksOf = function (records, x, whistleLogs) {
    const set = new Set((records || []).map(r => PKO.dayOfRecord(r.at, x, recPrev(r)).week));
    if (Array.isArray(whistleLogs)) {
      for (const raw of whistleLogs) {
        const w = PKO.sanitizeWhistleLogEntry ? PKO.sanitizeWhistleLogEntry(raw) : raw;
        if (w && w.at) set.add(PKO.dayOfRecord(w.at, x).week);
      }
    }
    return [...set].sort().reverse();
  };

  /* ---------- 笛の回数掛け算・在庫加算・吹いた記録(フェーズ2-B / T-037) ---------- */
  PKO.WHISTLE_COUNT_MIN = 1;
  PKO.WHISTLE_COUNT_MAX = 20;
  PKO.WHISTLE_LOG_MAX = 200;
  const WHISTLE_BERRY_MAX = 1e8;

  PKO.clampWhistleCount = function (n) {
    const v = Math.round(Number(n));
    if (!Number.isFinite(v)) return PKO.WHISTLE_COUNT_MIN;
    return Math.min(PKO.WHISTLE_COUNT_MAX, Math.max(PKO.WHISTLE_COUNT_MIN, v));
  };

  // 1回分の笛結果(w)に回数(count)を掛ける(元オブジェクトは変更しない)。1回分の丸めた数に回数を掛ける
  PKO.scaleWhistle = function (w, count) {
    const n = PKO.clampWhistleCount(count);
    if (!w || typeof w !== "object") return null;
    const members = Array.isArray(w.members) ? w.members.map(m => ({
      id: m.id, label: m.label, name: m.name, level: m.level, type: m.type,
      isFav: !!m.isFav, otebo: !!m.otebo,
      berryCount: Math.round(Number(m.berryCount) || 0) * n,
      berryE: Math.round(Number(m.berryE) || 0) * n,
      ingE: Math.round(Number(m.ingE) || 0) * n,
      totalE: Math.round(Number(m.totalE) || 0) * n,
      ings: Array.isArray(m.ings) ? m.ings.map(it => ({
        k: it.k, name: it.name,
        count: Math.round(Number(it.count) || 0) * n,
        energy: Math.round(Number(it.energy) || 0) * n
      })) : []
    })) : [];
    const ings = Array.isArray(w.ings) ? w.ings.map(it => ({
      k: it.k, name: it.name,
      count: Math.round(Number(it.count) || 0) * n,
      energy: Math.round(Number(it.energy) || 0) * n
    })) : [];
    return {
      count: n,
      field: w.field || 0,
      favMult: w.favMult || 2,
      oteboCount: w.oteboCount || 0,
      candCount: w.candCount || members.length,
      berryCount: Math.round(Number(w.berryCount) || 0) * n,
      berryE: Math.round(Number(w.berryE) || 0) * n,
      ingE: Math.round(Number(w.ingE) || 0) * n,
      total: Math.round(Number(w.total) || 0) * n,
      ings,
      members
    };
  };

  // 立て直し在庫(stock)に、笛1回分の食材(ings)×countを足す純粋関数。返り値 { stock, added, totalAdded }
  PKO.addWhistleIngredientsToStock = function (stock, ings, count) {
    const n = PKO.clampWhistleCount(count);
    const next = Object.assign({}, stock && typeof stock === "object" ? stock : {});
    const added = {};
    let totalAdded = 0;
    for (const it of (Array.isArray(ings) ? ings : [])) {
      if (!it || !it.name) continue;
      const add = Math.max(0, Math.round((Number(it.count) || 0) * n));
      if (add <= 0) continue;
      const cur = Math.max(0, Math.floor(Number(next[it.name]) || 0));
      next[it.name] = cur + add;
      added[it.name] = (added[it.name] || 0) + add;
      totalAdded += add;
    }
    return { stock: next, added, totalAdded };
  };

  // 足した食材(added)を在庫から元に戻す純粋関数。0になった食材は削除する
  PKO.revertWhistleIngredientsFromStock = function (stock, added) {
    const next = Object.assign({}, stock && typeof stock === "object" ? stock : {});
    if (!added || typeof added !== "object") return next;
    for (const [name, cnt] of Object.entries(added)) {
      const sub = Math.max(0, Math.round(Number(cnt) || 0));
      if (sub <= 0) continue;
      const cur = Math.max(0, Math.floor(Number(next[name]) || 0));
      const rem = Math.max(0, cur - sub);
      if (rem > 0) next[name] = rem;
      else delete next[name];
    }
    return next;
  };

  // 吹いた記録1件の検証・正規化(壊れた値や大きすぎる数でも止まらない)
  PKO.sanitizeWhistleLogEntry = function (raw) {
    if (!raw || typeof raw !== "object") return null;
    const atStr = String(raw.at ?? "").trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?$/.exec(atStr);
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]), hh = Number(m[4]), mm = Number(m[5]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || hh > 23 || mm > 59) return null;
    const dt = new Date(y, mo - 1, d, hh, mm, 0, 0);
    if (isNaN(dt.getTime()) || dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    const at = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`;
    const countRaw = Math.round(Number(raw.count));
    if (!Number.isFinite(countRaw) || countRaw < 1) return null;
    const count = Math.min(99, Math.max(1, countRaw));
    const perRaw = Math.round(Number(raw.berryPer));
    if (!Number.isFinite(perRaw) || perRaw < 0) return null;
    const berryPer = Math.min(WHISTLE_BERRY_MAX, Math.max(0, perRaw));
    const totIn = Number(raw.berryTotal);
    const berryTotal = Number.isFinite(totIn) && totIn >= 0
      ? Math.min(WHISTLE_BERRY_MAX * 10, Math.round(totIn))
      : Math.min(WHISTLE_BERRY_MAX * 10, berryPer * count);
    let id = (typeof raw.id === "string" && /^[a-z0-9_-]{3,32}$/i.test(raw.id)) ? raw.id : null;
    if (!id) {   // id のない壊れた記録:中身から決めた id にする(読み込むたびに同じになり、取り消せる)
      let h = 5381;
      const src = `${at}|${count}|${berryPer}|${berryTotal}`;
      for (let i = 0; i < src.length; i++) h = ((h * 33) ^ src.charCodeAt(i)) >>> 0;
      id = "w" + h.toString(36);
    }
    const field = String(raw.field ?? "").trim().slice(0, 40);
    const members = Array.isArray(raw.members) ? raw.members.slice(0, 5).map(p => {
      if (typeof p === "string") return { label: p.slice(0, 40), name: p.slice(0, 40), level: null };
      if (!p || typeof p !== "object") return null;
      const lv = Math.round(Number(p.level));
      return {
        label: String(p.label ?? p.name ?? "").trim().slice(0, 40),
        name: String(p.name ?? p.label ?? "").trim().slice(0, 40),
        level: Number.isFinite(lv) && lv >= 1 && lv <= 100 ? lv : null
      };
    }).filter(p => p && (p.label || p.name)) : [];
    return { id, at, count, berryPer, berryTotal, field, members };
  };

  PKO.loadWhistleLogs = function () {
    const raw = PKO.load ? PKO.load("whistleLog", []) : [];
    if (!Array.isArray(raw)) return [];
    const out = [], seen = new Set();
    for (const item of raw) {
      const s = PKO.sanitizeWhistleLogEntry(item);
      if (s) {
        // 同じ id が保存されていたら番号を足して別にする(取り消しで消えるのは選んだ1件だけ)
        if (seen.has(s.id)) { let k = 2; while (seen.has(`${s.id.slice(0, 27)}-${k}`)) k++; s.id = `${s.id.slice(0, 27)}-${k}`; }
        seen.add(s.id);
        out.push(s);
      }
      if (out.length >= PKO.WHISTLE_LOG_MAX) break;
    }
    out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    return out;
  };
  PKO.saveWhistleLogs = function (list) {
    const clean = (Array.isArray(list) ? list : []).map(PKO.sanitizeWhistleLogEntry).filter(Boolean).slice(-PKO.WHISTLE_LOG_MAX);
    clean.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const ok = PKO.save ? PKO.save("whistleLog", clean) : false;
    return { ok, list: clean };
  };
  PKO.addWhistleLog = function (entry) {
    const clean = PKO.sanitizeWhistleLogEntry(entry);
    if (!clean) return { ok: false, entry: null, list: PKO.loadWhistleLogs() };
    const list = PKO.loadWhistleLogs();
    // 新しい記録には、1件ごとに別の id を付ける(同じ分に同じ回数で2回記録しても別の記録)
    const used = new Set(list.map(x => x.id));
    if (entry.id !== clean.id || used.has(clean.id)) do { clean.id = typeof PKS !== "undefined" && PKS.newSavedId ? PKS.newSavedId() : "w" + Math.random().toString(36).slice(2, 12); } while (used.has(clean.id));
    list.push(clean);
    const saved = PKO.saveWhistleLogs(list);
    return { ok: saved.ok, entry: clean, list: saved.list };
  };
  PKO.removeWhistleLog = function (id) {
    const list = PKO.loadWhistleLogs().filter(x => x.id !== id);
    return PKO.saveWhistleLogs(list);
  };

  // 1日分の予測内訳({ carry, berry, skill, recipe, whistle, total })。
  // dayBerry/daySkill がない古い保存結果でも、dayE と週の breakdown 比率から按分して出す
  PKO.dailyPredBreakdown = function (result, d, whistleDayE) {
    if (!result || !result.dayTot) return null;
    const whistle = Math.max(0, Number(whistleDayE) || 0);
    const recipe = [0, 1, 2].reduce((a, k) => a + (result.meals && result.meals[3 * d + k] ? (Number(result.meals[3 * d + k].energy) || 0) : 0), 0);
    const dayE = result.dayE ? (Number(result.dayE[d]) || 0) : Math.max(0, (Number(result.dayTot[d]) || 0) - recipe);
    const carryRaw = d === 0
      ? (Number.isFinite(Number(result.carryBoostE)) ? Number(result.carryBoostE) : (result.condSnapshot && !result.rebuild ? (Number(result.condSnapshot.carryBoost) || 0) : 0))
      : 0;
    const carry = Math.max(0, Math.min(dayE, carryRaw));
    let berry = 0, skill = 0;
    if (Array.isArray(result.dayBerry) && Array.isArray(result.daySkill)) {
      berry = Math.max(0, Number(result.dayBerry[d]) || 0);
      skill = Math.max(0, Number(result.daySkill[d]) || 0);
    } else {
      const rem = Math.max(0, dayE - carry);
      const bTot = result.breakdown ? Math.max(0, (Number(result.breakdown.berry) || 0) - carryRaw) : 0;
      const sTot = result.breakdown ? Math.max(0, Number(result.breakdown.skill) || 0) : 0;
      const ratio = (bTot + sTot) > 0 ? sTot / (bTot + sTot) : 0;
      skill = rem * ratio;
      berry = rem - skill;
    }
    const total = carry + berry + skill + recipe + whistle;
    return { carry, berry, skill, recipe, whistle, total };
  };

  // 立て直し後の予測:立て直し開始より前は週はじめの予定(planRes)、開始以降は立て直し結果(rbRes)をつなぐ
  PKO.combinedPrediction = function (planRes, rbRes, cond) {
    if (!rbRes || !rbRes.rebuild || !rbRes.dayTot) return planRes || null;
    const rb = rbRes.rebuild;
    const d0 = Math.floor(rb.startBlock / 3), b0 = rb.startBlock % 3;
    const startH = PKO.timingOf ? PKO.timingOf(cond, d0).blockStart[b0] : (PKO.BLOCK_START[b0] || 0);
    const frac = Math.max(0, Math.min(1, startH / 24));
    const dayE = new Array(7).fill(0), dayTot = new Array(7).fill(0), meals = new Array(21);
    const dayBerry = new Array(7).fill(0), daySkill = new Array(7).fill(0);
    const pDayE = d => planRes && planRes.dayE ? planRes.dayE[d] : (planRes && planRes.dayTot ? planRes.dayTot[d] - [0, 1, 2].reduce((a, k) => a + ((planRes.meals && planRes.meals[3 * d + k]) ? planRes.meals[3 * d + k].energy : 0), 0) : 0);
    const rDayE = d => rbRes.dayE ? rbRes.dayE[d] : rbRes.dayTot[d] - [0, 1, 2].reduce((a, k) => a + ((rbRes.meals && rbRes.meals[3 * d + k]) ? rbRes.meals[3 * d + k].energy : 0), 0);
    const pCarry = planRes ? (Number.isFinite(Number(planRes.carryBoostE)) ? Number(planRes.carryBoostE) : (planRes.condSnapshot ? (Number(planRes.condSnapshot.carryBoost) || 0) : 0)) : 0;
    const carryBoostE = d0 > 0 || frac > 0 ? pCarry : 0;
    for (let m = 0; m < 21; m++) {
      const src = m < rb.startMeal ? planRes : rbRes;
      meals[m] = src && src.meals && src.meals[m] ? src.meals[m] : { energy: 0 };
    }
    for (let d = 0; d < 7; d++) {
      const pb = planRes ? PKO.dailyPredBreakdown(planRes, d, 0) : null;
      const rbd = PKO.dailyPredBreakdown(rbRes, d, 0);
      if (d < d0) {
        dayE[d] = pDayE(d);
        dayBerry[d] = pb ? pb.berry : 0;
        daySkill[d] = pb ? pb.skill : 0;
      } else if (d === d0) {
        dayE[d] = pDayE(d) * frac + rDayE(d);
        dayBerry[d] = (pb ? pb.berry * frac : 0) + (rbd ? rbd.berry : 0);
        daySkill[d] = (pb ? pb.skill * frac : 0) + (rbd ? rbd.skill : 0);
      } else {
        dayE[d] = rDayE(d);
        dayBerry[d] = rbd ? rbd.berry : 0;
        daySkill[d] = rbd ? rbd.skill : 0;
      }
      dayTot[d] = dayE[d] + meals[3 * d].energy + meals[3 * d + 1].energy + meals[3 * d + 2].energy;
    }
    return { dayTot, dayE, dayBerry, daySkill, carryBoostE, meals };
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

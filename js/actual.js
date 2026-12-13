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

  // 記録がどの週の何曜日の分か。返り値 { week, d, beforeFirstMeal, hours(その曜日の起床からの時間) }
  PKO.dayOfRecord = function (t, x) {
    const wake = x && x.wake ? x.wake : x;
    t = new Date(t);
    const ws = PKO.weekStartOf(t);
    const monday0 = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate());
    const cal = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - monday0) / DAY);   // 0〜7(7は翌週の月曜0〜4時)
    const min = t.getHours() * 60 + t.getMinutes();
    let d = cal;
    if (cal >= 7 || min < wakeMinOf(wake, cal % 7) + PKO.timingOf(x, cal % 7).mealT[0] * 60) d = cal - 1;
    let beforeFirstMeal = false;
    if (d < 0) { d = 0; beforeFirstMeal = true; }   // 月曜4:00〜朝ごはんの前:新しい週の始まり
    if (d > 6) d = 6;
    const wakeAt = new Date(monday0.getTime() + d * DAY + wakeMinOf(wake, d) * 60000);
    return { week: weekKey(ws), d, beforeFirstMeal, hours: (t - wakeAt) / 3600000 };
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

  // 週ごとのまとめ。records: [{ id, at, total }]。返り値 { week, days:[{ d, rec, cum, daily, pred, predEnd }] }
  PKO.actualWeek = function (records, cond, week, result) {
    const days = Array.from({ length: 7 }, (_, d) => ({ d, rec: null, info: null }));
    for (const r of records) {
      const info = PKO.dayOfRecord(r.at, cond);
      if (info.week !== week || info.beforeFirstMeal) continue;
      const cur = days[info.d];
      if (!cur.rec || new Date(r.at) > new Date(cur.rec.at)) { cur.rec = r; cur.info = info; }
    }
    let prevCum = 0, prevKnown = true;
    for (const x of days) {
      x.cum = x.rec ? x.rec.total : null;
      x.daily = x.rec && prevKnown ? x.cum - prevCum : null;
      if (x.rec) { prevCum = x.cum; prevKnown = true; } else prevKnown = false;
      x.pred = x.rec && result ? PKO.predictedCumAt(result, x.d, x.info.hours, PKO.timingOf(cond, x.d).mealT) : null;
      x.predEnd = result ? PKO.predictedDayEnd(result, x.d) : null;
    }
    return { week, days };
  };
  PKO.weeksOf = function (records, x) {
    return [...new Set(records.map(r => PKO.dayOfRecord(r.at, x).week))].sort().reverse();
  };

  // 立て直し後の予測:立て直し開始より前は週はじめの予定(planRes)、開始以降は立て直し結果(rbRes)をつなぐ
  PKO.combinedPrediction = function (planRes, rbRes, cond) {
    if (!rbRes || !rbRes.rebuild || !rbRes.dayTot) return planRes || null;
    const rb = rbRes.rebuild;
    const d0 = Math.floor(rb.startBlock / 3), b0 = rb.startBlock % 3;
    const startH = PKO.timingOf ? PKO.timingOf(cond, d0).blockStart[b0] : (PKO.BLOCK_START[b0] || 0);
    const dayE = new Array(7).fill(0), dayTot = new Array(7).fill(0), meals = new Array(21);
    const pDayE = d => planRes && planRes.dayE ? planRes.dayE[d] : (planRes && planRes.dayTot ? planRes.dayTot[d] - [0, 1, 2].reduce((a, k) => a + ((planRes.meals && planRes.meals[3 * d + k]) ? planRes.meals[3 * d + k].energy : 0), 0) : 0);
    const rDayE = d => rbRes.dayE ? rbRes.dayE[d] : rbRes.dayTot[d] - [0, 1, 2].reduce((a, k) => a + ((rbRes.meals && rbRes.meals[3 * d + k]) ? rbRes.meals[3 * d + k].energy : 0), 0);
    for (let m = 0; m < 21; m++) {
      const src = m < rb.startMeal ? planRes : rbRes;
      meals[m] = src && src.meals && src.meals[m] ? src.meals[m] : { energy: 0 };
    }
    for (let d = 0; d < 7; d++) {
      if (d < d0) dayE[d] = pDayE(d);
      else if (d === d0) dayE[d] = pDayE(d) * Math.max(0, Math.min(1, startH / 24)) + rDayE(d);
      else dayE[d] = rDayE(d);
      dayTot[d] = dayE[d] + meals[3 * d].energy + meals[3 * d + 1].energy + meals[3 * d + 2].energy;
    }
    return { dayTot, dayE, meals };
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

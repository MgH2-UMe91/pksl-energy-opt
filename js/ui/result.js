/* 結果画面:実行・「今の時間帯にやること」・21ブロック・集計 */
(function () {
  "use strict";
  const PKO = window.PKO, S = () => PKO.state, $ = id => document.getElementById(id), esc = s => PKS.esc(s);
  const fmt = v => Math.round(v).toLocaleString("ja-JP");
  const pct = v => (v * 100).toFixed(1) + "%";
  const planView = { manual: null, sub: "now", day: null };   // 結果のタブ:手で選んだブロック・サブタブ・1週間タブの選択曜日
  let manual = null, view = null;   // 描いている間だけ使う:手で選んだブロックと、立て直しの始まり(T-014。ふだんは null)

  /* ---------- 時刻 ---------- */
  const toMin = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || "")); return m ? Number(m[1]) * 60 + Number(m[2]) : 7 * 60; };
  PKO.wakeMin = (wake, d) => toMin(wake.mode === "perDay" ? wake.days[d] : wake.same);
  const T = d => PKO.timingOf(S().cond, d);   // 条件タブの時刻(曜日ごとの起床に合わせる)
  const clock = min => { min = ((Math.round(min) % 1440) + 1440) % 1440; return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`; };

  // date の時点が、どの曜日(月=0)・どの時間帯かを返す。x は条件(cond)か起床時刻(wake)
  // その日の1回目の編成替えより前(起床の後)は、前の日の3つ目の時間帯(寝ていたチームのまま。月曜は日曜の3つ目)
  PKO.locateNow = function (date, x) {
    const wake = x && x.wake ? x.wake : x;
    const dow = (date.getDay() + 6) % 7;
    const nowMin = date.getHours() * 60 + date.getMinutes();
    let d = dow, h = (nowMin - PKO.wakeMin(wake, dow)) / 60, preWeek = false;
    if (h < 0) {
      if (dow === 0) {
        // 月曜の起床前:4:00より前なら先週の日曜の睡眠中、4:00以降は新しい週の起床前
        if (nowMin < 240) { d = 6; h = (nowMin + 1440 - PKO.wakeMin(wake, 6)) / 60; }
        else { preWeek = true; h = 0; }
      } else { d = dow - 1; h = (nowMin + 1440 - PKO.wakeMin(wake, d)) / 60; }
    }
    const t = PKO.timingOf(x, d);
    let bd = d, b = h < t.blockStart[1] ? 0 : h < t.blockStart[2] ? 1 : 2;
    if (h < t.blockStart[0] && !preWeek) { bd = (d + 6) % 7; b = 2; }
    let nextMeal = null;
    for (let k = 0; k < 3; k++) if (h < t.mealT[k]) { nextMeal = 3 * d + k; break; }
    if (nextMeal === null && d < 6) nextMeal = 3 * (d + 1);
    return { d: bd, b, block: 3 * bd + b, hours: h, nextMeal, preWeek };
  };

  // ブロックの中で作る料理(時刻が、その時間帯に入るもの。3つ目の時間帯は、翌日の1回目の編成替えまで)
  function mealsInBlock(blk) {
    const d = Math.floor(blk / 3), b = blk % 3;
    const t = T(d);
    const st = t.blockStart[b], en = t.blockEnd[b];
    const out = [];
    for (let k = 0; k < 3; k++) if (t.mealT[k] >= st && t.mealT[k] < en) out.push(3 * d + k);
    if (b === 2 && d < 6) { const t2 = T(d + 1); for (let k = 0; k < 3; k++) { const h = t.nextWakeH + t2.mealT[k]; if (h >= st && h < en) out.push(3 * (d + 1) + k); } }
    return out;
  }
  function nextMealOfBlock(blk) {
    const ms = mealsInBlock(blk);
    if (ms.length) return ms[0];
    const d = Math.floor(blk / 3);
    return d < 6 ? 3 * (d + 1) : null;
  }

  // デデンネスワップの目安(T-027。2026-12-14 本人「案1で直す」):最適化のときに、デデスワップと同じ式で探した平日・日曜の cap(r.ccSwap。js/worker.js の ccSwapOf)を、
  // ごはん m の判定に直す。夜ごはんは翌日の基本と cap で比べる(日曜の夜ごはんは、月曜 4:00 に積み上げが 0 に戻るので積み上げによらない)。
  // 返り値:{ ded, sub, cap(大成功の率 %。null は交代しない), thresh(積み上げ %), keepMax, reset } か、前の版の結果なら { old: true }、出さないなら null
  function calcDedenneSwap(r, blk, m) {
    if (!r || !r.sched || !r.sched[blk] || !r.pokes || m == null) return null;
    const cs = r.ccSwap;
    if (!cs || !Array.isArray(cs.byBlock) || !Array.isArray(cs.pairs)) {
      return r.sched[blk].some(i => r.pokes[i] && isCc(r.pokes[i])) ? { old: true } : null;
    }
    const pi = cs.byBlock[blk], P = pi != null && pi >= 0 ? cs.pairs[pi] : null;
    const ded = P && r.pokes[P.ded], sub = P && r.pokes[P.sub];
    if (!ded || !sub) return null;
    const jd = m % 3 === 2 ? Math.floor(m / 3) + 1 : Math.floor(m / 3), reset = jd === 7;
    const cap = jd === 6 ? P.sundayCap : P.weekdayCap, base = jd === 6 ? cs.base[1] : cs.base[0];
    if (cap === null || cap === undefined) return { ded, sub, cap: null, thresh: null, keepMax: true, reset };
    if (reset) return base >= cap ? { ded, sub, cap, thresh: 0, keepMax: false, reset } : { ded, sub, cap, thresh: null, keepMax: true, reset };
    const thresh = Math.max(0, Math.round((cap - base) * 10) / 10);
    if (thresh > cs.stackMax) return { ded, sub, cap, thresh: null, keepMax: true, reset };
    return { ded, sub, cap, thresh, keepMax: false, reset };
  }
  PKO.calcDedenneSwap = calcDedenneSwap;   // テスト用

  /* ---------- 表示 ---------- */
  function mealLine(r, m, withCc, blk) {
    const x = r.meals[m];
    const d = Math.floor(m / 3), k = m % 3;
    const head = `${PKO.DAY_NAMES[d]}曜の${PKO.MEAL_NAMES[k]}ごはん`;
    const mIco = (PKO.MEAL_ICONS && PKO.MEAL_ICONS[k]) || "🍽";
    if (view && m < view.startMeal) return `<div class="meal-row is-past"><div class="meal-head"><span class="meal-when">${mIco} ${head}</span></div><div class="meal-body"><span class="meal-none is-muted">立て直しの前のごはん(計算していません)</span></div></div>`;
    const capPill = x.cap ? `<span class="pill pill-pot">なべ ${fmt(x.cap)}</span>` : "";
    const body = x.recipe
      ? `<span class="meal-name">${esc(x.label)}</span><span class="meal-meta"><span class="pill pill-energy">約${fmt(x.energy)}</span><span class="pill">大成功 ${pct(x.p)} · ×${x.mu.toFixed(2)}</span></span>`
      : `<span class="meal-none">見送り<small>（週の食材が足りないため、倍率の低いこの回を省いています）</small></span>`;
    let extraBox = "";
    if (x.recipe && x.cap) {
      const needCnt = x.needCount || (Array.isArray(x.need) ? x.need.reduce((a, b) => a + b[1], 0) : 0);
      const remSlots = needCnt > 0 ? Math.max(0, Math.round(x.cap - needCnt)) : 0;
      const exList = Array.isArray(x.extra) ? x.extra.filter(it => it && it[1] >= 1) : [];
      if (exList.length) {
        const isBig = remSlots >= 40 || x.cap >= 120;
        const exSum = exList.reduce((a, b) => a + b[1], 0);
        const hasWarn = exList.some(it => it[2]);
        extraBox = `<div class="extra-assist${isBig ? " is-big" : ""}">
          <div class="extra-assist-head"><b>🥘 すきま食材アシスト</b><span class="note">余り枠 ${remSlots || exSum}個</span></div>
          <div class="extra-chips">${exList.map(([n, c, w]) => `<span class="extra-chip${w ? " is-warn" : ""}" title="${esc(n)}${w ? "（5食以上先の料理で使用・その分は残しています）" : ""}">${PKO.ingEmoji(n)}<b>×${fmt(c)}</b>${w ? '<span class="ex-w">⚠</span>' : ""}</span>`).join("")}</div>
          ${hasWarn ? '<p class="note" style="margin:5px 0 0;">※⚠は5食以上先の料理で使う食材です(その料理に要る分は残してあります)。次の4食の料理で使う食材は、すきまに入れていません。使わない食材を先に並べています。</p>' : ""}
        </div>`;
      } else if (remSlots >= 10 && x.extra === null) {
        extraBox = `<p class="note" style="margin:6px 0 0;">※なべの余り枠(${remSlots}個)の内訳は出せませんでした(週合計には含めています)。</p>`;
      } else if (remSlots >= 10 && x.extra === undefined) {   // 内訳を持たない古い保存の結果
        extraBox = `<p class="note" style="margin:6px 0 0;">※再計算すると、なべの余り枠(${remSlots}個)に入れるおすすめ食材が表示されます。</p>`;
      }
    }
    let cc = "";
    if (withCc) {
      const condRef = r.condSnapshot || S().cond;
      const baseW = PKO.ccBaseOf ? PKO.ccBaseOf(condRef) : 0.1;
      const sunAdd = (typeof ENERGY !== "undefined" && ENERGY && ENERGY.greatSuccess) ? (ENERGY.greatSuccess.sundayRate - ENERGY.greatSuccess.baseRate) : 0.2;
      const baseP = d === 6 ? Math.min(1, baseW + sunAdd) : baseW;
      const basePct = Math.min(100, Math.round(baseP * 1000) / 10);
      const stackPct = Math.min(100 - basePct, Math.round(x.ccStack * 1000) / 10);
      const swap = blk != null ? calcDedenneSwap(r, blk, m) : null;
      const curStackPct = x.ccStack * 100;
      const tgt = swap && !swap.old && !swap.keepMax ? swap.thresh : null;
      const hit = tgt !== null && curStackPct >= tgt - 0.05;
      const tgtPct = tgt === null ? null : Math.min(100, basePct + tgt);
      let swapHtml = "";
      if (swap) {
        if (swap.old) {
          swapHtml = `<div class="cc-swap"><span>🔄 交代の目安は、「最適化する」を押し直すと出ます</span></div>`;
        } else if (swap.keepMax) {
          swapHtml = `<div class="cc-swap"><span>🔄 <b>${pokeName(swap.ded)}</b> は交代しないのが有利</span><small>${swap.reset ? "月曜の朝に積み上げが0に戻ります" : `比較: ${pokeName(swap.sub)}`}</small></div>`;
        } else if (swap.thresh === 0) {
          swapHtml = `<div class="cc-swap is-hit"><span>🔄 <b>${pokeName(swap.sub)}</b> へ交代が有利</span><small>今の料理規模ではエナジー役が上回ります</small></div>`;
        } else {
          swapHtml = `<div class="cc-swap${hit ? " is-hit" : ""}"><span>🔄 <b>+${swap.thresh}%</b> 積んだら(大成功 ${swap.cap}%) <b>${pokeName(swap.sub)}</b> に交代</span><small>${hit ? "目安到達！" : `あと ${(swap.thresh - curStackPct).toFixed(1)}%`}</small></div>`;
        }
      }
      cc = `<div class="cc-box${hit ? " cc-hit" : ""}">
        <div class="cc-top"><b class="cc-total">大成功 ${pct(x.p)}</b><span class="cc-add">この時間帯 +${(x.ccAdd * 100).toFixed(1)}%</span></div>
        <div class="cc-meter" aria-hidden="true"><div class="cc-base" style="width:${basePct}%"></div><div class="cc-stack" style="width:${stackPct}%"></div>${tgtPct != null ? `<div class="cc-tgt" style="left:${tgtPct}%"></div>` : ""}</div>
        <div class="cc-sub"><span class="cc-parts"><span class="cc-dot cc-base"></span>基本 ${(baseP * 100).toFixed(0)}% ＋ <span class="cc-dot cc-stack"></span>積み上げ +${curStackPct.toFixed(1)}%</span></div>
        ${swapHtml}
      </div>`;
    }
    return `<div class="meal-row${x.recipe ? "" : " is-skip"}"><div class="meal-head"><span class="meal-when">${mIco} ${head}</span>${capPill}</div><div class="meal-body">${body}</div>${extraBox}${cc}</div>`;
  }
  function changes(r, blk) {
    const cur = r.sched[blk], prev = blk > 0 ? r.sched[blk - 1] : null;
    if (!prev) return { add: cur.slice(), del: [] };
    return { add: cur.filter(i => !prev.includes(i)), del: prev.filter(i => !cur.includes(i)) };
  }
  const pokeName = p => esc(PKO.formatPokeName ? PKO.formatPokeName(p) : (p && p.label) || "");
  const nameOf = (r, i) => pokeName(r.pokes[i]);
  function showCc(r, blk) {
    const team = r.sched[blk];
    if (team.some(i => r.pokes[i].cc)) return true;
    const nm = nextMealOfBlock(blk);
    return nm != null && r.meals[nm].ccStack > 0.0005;
  }
  // 名前の後ろの印。料理チャンスの鍋=大成功の確率を上げる子(料理チャンス・料理アシスト・料理アドバンス)、赤い鍋=鍋を大きくする子(料理パワーアップ・料理アドバンス)、
  // ピンクのハート=げんきを回復する子(げんきオール・げんきエール・げんきチャージと、その変種)。並びは 料理チャンス・鍋・❤️
  // 前の版の結果には pot がないので、スキルの種類(kind)から決める
  const CC_KINDS = ["cc", "assist", "advance"], POT_KINDS = ["pot", "advance"];
  const HEAL_RE = /げんき(オール|エール|チャージ)/;
  const CC_ICO = '<img class="pot-ico cc-ico" src="icons/cc-pot.png" alt="大成功の確率アップ">';
  const POT_SVG = '<img class="pot-ico pot-fire-ico" src="icons/pot-fire.png" alt="鍋を広げる">';
  const HEART_SVG = '<svg class="pot-ico heart-ico" viewBox="0 0 24 24" role="img" aria-label="元気を回復" focusable="false"><path d="M12 20.5C5 15.2 3 12 3 8.9 3 6.3 5 4.5 7.3 4.5c1.8 0 3.5 1 4.7 2.8 1.2-1.8 2.9-2.8 4.7-2.8C19 4.5 21 6.3 21 8.9c0 3.100-2 6.300-9 11.600z" fill="#F9A8C9" stroke="#D9709B" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  const isCc = p => CC_KINDS.includes(p.kind) || !!p.cc, isPot = p => POT_KINDS.includes(p.kind) || !!p.pot, isHeal = p => HEAL_RE.test(p.skillType || "");
  // 結果のどこかの編成に、大成功の確率を上げる子(料理チャンスなど)がいるか(料理チャンスの目安の欄を出すかどうか。T-015)
  PKO.resultHasCc = r => !!r && Array.isArray(r.sched) && r.sched.some(b => b.some(i => r.pokes[i] && isCc(r.pokes[i])));
  function marksOf(p) {
    return (isCc(p) ? CC_ICO : "") + (isPot(p) ? POT_SVG : "") + (isHeal(p) ? HEART_SVG : "");
  }
  function teamList(r, blk) {
    const ch = changes(r, blk);
    return `<ul class="team">${r.sched[blk].map(i => {
      const p = r.pokes[i], m = marksOf(p), isNew = ch.add.includes(i) && blk > 0;
      return `<li class="${isNew ? "new" : ""} ${m ? "has-mk" : ""}"><span>${nameOf(r, i)}</span>${m ? `<span class="mk">${m}</span>` : ""}</li>`;
    }).join("")}</ul>`;
  }

  // 育成チームでの同期(T-012):同期ごとの、その直前に場にいるチーム(ふつうは寝ていたチーム)5匹の元気の見込み。100未満の子は目立たせる
  // 結果の形(js/worker.js):r.trainSwap = [{ day(タブの曜日), mday(同期する暦の曜日。7は次の週の月曜), no, role, clock(分), score, ok, short,
  //   members: [{ i: r.pokes の番号, bed, wake(起きたとき), meal(朝ごはんの後), heal(ためたスキルの回復), genki(同期の直前), ok }] }]
  const TRAIN_OK = 100;
  function trainSwapCard(r) {
    const p = PKO.weekPlanOf(S().cond), has = p.trainDays.some(Boolean);
    const data = Array.isArray(r.trainSwap) && r.trainSwap.every(t => t.mday != null) ? r.trainSwap : null;
    if (!has && !(data && data.length)) return "";
    const head = `<h2 class="withinfo">育成チームでの同期</h2>`;
    if (!data) return `<div class="panel train-card">${head}<p class="note">「スケジュール」で育成チームの同期があります。この結果には、その見込みがありません。「最適化する」を押し直してください。</p></div>`;
    const v = x => Number.isFinite(Number(x)) && x !== null ? Math.round(Number(x)) : "—";
    const rows = data.map(t => {
      const md = t.mday % 7, dn = PKO.DAY_NAMES[md];
      const title = `${t.mday > 6 ? "次の週の" : ""}${dn}曜 ${clock(t.clock)} の同期`;
      const sub = `${PKO.DAY_NAMES[t.day]}曜の${t.role === "night" ? "夜の睡眠" : "昼寝"}(同期${t.no}回目)・スコア ${esc(t.score)}`;
      const low = t.members.filter(m => !(Number(m.genki) >= TRAIN_OK - 1e-9)).length;
      const items = t.members.map(m => {
        const pk = r.pokes[m.i], g = Number(m.genki), ng = !(g >= TRAIN_OK - 1e-9), pct = Math.max(0, Math.min(100, g));
        const mk = pk ? marksOf(pk) : "";
        const steps = [m.wake != null ? `起床 ${v(m.wake)}` : "", m.meal != null ? `ごはん ${v(m.meal)}` : "", `同期の前 ${v(g)}`].filter(Boolean).join(" → ");
        return `<li class="train-mem${ng ? " is-low" : ""}"><span class="train-name">${pk ? pokeName(pk) : "?"}${mk ? ` <span class="mk">${mk}</span>` : ""}</span>${ng ? '<span class="train-flag">100未満</span>' : "<span></span>"}<b class="train-val">${v(g)}</b><span class="train-steps">${steps}${Number(m.heal) > 0.5 ? `<small>(スキル +${v(m.heal)})</small>` : ""}</span><span class="train-bar" aria-hidden="true"><i style="width:${pct}%"></i></span></li>`;
      }).join("");
      const sum = low ? `<span class="train-flag">${low}匹が100未満</span>` : '<span class="pill pill-gain">全員100以上</span>';
      return `<div class="train-day"><div class="train-dayhead"><span class="day-chip d${md}">${dn}</span><b>${title}</b>${sum}</div><p class="note">${sub}</p><ul class="train-list">${items}</ul>${t.ok ? "" : `<p class="note">100に足りない分の合計:${v(t.short)}</p>`}</div>`;
    }).join("");
    return `<div class="panel train-card">${head}<p class="note">育成チームに替えて同期する直前に場にいるチーム(ふつうは夜の編成)5匹の、朝ごはんとためたスキルの後の元気の見込みです。この同期では、夜の編成は回復しません。</p>${rows}</div>`;
  }

  function whistleFieldName(r) {
    const mode = (r && r.condSnapshot && r.condSnapshot.mode) || (S().cond && S().cond.mode) || "normal";
    const found = (PKO.MODES || []).find(m => m[0] === mode);
    return found ? found[1] : "フィールド";
  }

  function whistleDynHtml(r, vs) {
    const w = r && r.whistle;
    if (!w || !Array.isArray(w.members) || !w.members.length) return "";
    const n = PKO.clampWhistleCount ? PKO.clampWhistleCount(vs && vs.whistleCount) : 1;
    const sc = PKO.scaleWhistle ? PKO.scaleWhistle(w, n) : Object.assign({}, w, { count: n });
    const fieldPct = Math.round((w.field || 0) * 100);
    const rows = sc.members.map(m => {
      const ings = Array.isArray(m.ings) ? m.ings : [];
      const ingHtml = ings.length
        ? `<span class="whistle-mem-ings"><span class="whistle-ing-lbl">食材 ${fmt(m.ingE)}</span>${ings.map(it => `<span class="whistle-mini-chip" title="${esc(it.name)}" aria-label="${esc(it.name)} ${fmt(it.count)}個">${PKO.ingEmoji(it.name)}<b>×${fmt(it.count)}</b></span>`).join("")}</span>`
        : `<span class="whistle-ing-none">食材 0</span>`;
      return `<li class="whistle-mem">
        <div class="whistle-mem-top">
          <span class="whistle-mem-name"><b>${pokeName(m)}</b>${m.isFav ? `<span class="whistle-tag is-fav">好物×${w.favMult || 2}</span>` : ""}${m.otebo ? '<span class="whistle-tag is-hb">おてぼ</span>' : ""}</span>
          <b class="whistle-mem-e">${fmt(m.totalE)}</b>
        </div>
        <div class="whistle-mem-sub">
          <span class="whistle-berry-info">きのみ <b>${fmt(m.berryE)}</b><small>（${fmt(m.berryCount)}個）</small></span>
          ${ingHtml}
        </div>
      </li>`;
    }).join("");
    const ingBox = Array.isArray(sc.ings) && sc.ings.length
      ? `<div class="whistle-ings-box">
          <div class="whistle-ings-head"><b>集まる食材（${n}回分・種類ごと）</b><span class="note">島ボ+${fieldPct}%込み · 基礎値</span></div>
          <div class="extra-chips">${sc.ings.map(it => `<span class="extra-chip" title="${esc(it.name)} (${fmt(it.energy)})" aria-label="${esc(it.name)} ${fmt(it.count)}個">${PKO.ingEmoji(it.name)}<b>×${fmt(it.count)}</b></span>`).join("")}</div>
        </div>`
      : `<div class="whistle-ings-box"><div class="whistle-ings-head"><b>集まる食材（${n}回分・種類ごと）</b><span class="note">0個（きのみのみ）</span></div></div>`;
    const isRb = !!(r && r.rebuild);
    const baseLabel = isRb ? "立て直しの予想" : "今週の予想";
    const baseTotal = Number(r && r.total) || 0;
    // 立て直しの予想が「笛の食材を足した在庫」で計算されたものなら、その回数の分は食材が予想に入っている(二重に数えない):きのみ分だけを足す
    const incl = isRb ? Math.min(n, Math.max(0, Math.floor(Number(r && r.whistleStockCount)) || 0)) : 0;
    const bPer = Math.round(Number(w.berryE) || 0), iPer = Math.round(Number(w.ingE) || 0);
    const addTotal = incl > 0 ? bPer * n + iPer * (n - incl) : sc.total;
    const sumTotal = baseTotal + addTotal;
    const totalIngCount = (sc.ings || []).reduce((a, it) => a + (Number(it.count) || 0), 0);
    const hs = PKO.getWhistleAdd ? PKO.getWhistleAdd() : null;
    // 在庫を足したときの文は、その後に在庫が変わったら出さない
    const stale = vs && vs.whistleMsgSeq != null && vs.whistleMsgSeq !== PKO.whistleStockSeq;
    const statusText = (vs && !stale && vs.whistleMsg) || "";
    const statusOk = !(vs && vs.whistleMsgNg);
    return `
      <div class="whistle-sum-box" aria-live="polite">
        <div class="whistle-sum-row">
          <span class="whistle-sum-lbl">${n}回分の合計目安</span>
          <b class="whistle-sum-val">${fmt(sc.total)}</b>
        </div>
        <div class="whistle-est-row">
          <span>${baseLabel} ${fmt(baseTotal)} ＋ 笛${n}回 ${fmt(addTotal)}</span>
          <b class="whistle-est-total">＝ ${fmt(sumTotal)}<small>（目安）</small></b>
        </div>
        ${incl > 0 ? `<p class="note whistle-incl-note">${incl}回分の食材は、立て直しの予想に入っています（その分はきのみだけを足しています）</p>` : ""}
      </div>
      <div class="whistle-summary">
        <span class="pill pill-accent">${n}回分</span>
        <span class="pill whistle-pill-berry">きのみ <b>${fmt(sc.berryE)}</b> <small>(${fmt(sc.berryCount)}個)</small></span>
        <span class="pill whistle-pill-ing">食材 <b>${fmt(sc.ingE)}</b></span>
        ${w.oteboCount > 0 ? `<span class="pill pill-accent">おてぼ ×${w.oteboCount}</span>` : ""}
      </div>
      <ul class="whistle-list">${rows}</ul>
      ${ingBox}
      <div class="whistle-acts">
        <button type="button" class="btn whistle-act-btn" data-w-act="addStock" aria-label="${n}回分の食材を立て直しの在庫に足す"${totalIngCount <= 0 ? " disabled" : ""}>${n}回分の食材を立て直しの在庫に足す</button>
        <button type="button" class="btn primary whistle-act-btn" data-w-act="record" aria-label="笛を${n}回吹いたことを実績に記録する">吹いたことを記録</button>
      </div>
      <div class="whistle-feedback" role="status" aria-live="polite">
        ${statusText ? `<span class="msg ${statusOk ? "ok" : "ng"}">${esc(statusText)}</span>` : ""}
        ${hs && hs.canUndo ? `<button type="button" class="btn small whistle-undo-btn" data-w-act="undoStock" aria-label="立て直しの在庫に足した笛の食材（${hs.chainCount}回分）を元に戻す">${hs.chainCount}回分を元に戻す</button>` : ""}
      </div>`;
  }

  PKO.whistleDynHtml = whistleDynHtml;   // テスト用
  PKO.whistleCard = whistleCard;         // テスト用
  PKO.bindWhistleCard = (host, r, vs) => bindWhistleCard(host, r, vs);   // テスト用

  function whistleCard(r, vs) {
    const w = r && r.whistle;
    if (!w || !Array.isArray(w.members) || !w.members.length) return "";
    const title = w.members.length === 5 ? "笛ならこの5匹" : `笛ならこの${w.members.length}匹`;
    const n = PKO.clampWhistleCount ? PKO.clampWhistleCount(vs && vs.whistleCount) : 1;
    const isOpen = !!(vs && vs.whistleOpen);
    const infoId = view ? "whistleInfoRb" : "whistleInfo";
    return `<details class="panel whistle-card" data-whistle-card${isOpen ? " open" : ""}>
      <summary class="whistle-head">
        <span class="whistle-title">${title}</span>
        <span class="whistle-head-r">
          <span class="whistle-total-box">
            <span class="whistle-total-lbl">合計目安</span>
            <b class="whistle-total-num">${fmt(w.total)}</b>
          </span>
          <span class="chev" aria-hidden="true"></span>
        </span>
      </summary>
      <div class="whistle-body">
        <p class="note whistle-sub withinfo">おてつだいホイッスル（3時間分）の期待値が最大<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="${infoId}">i</button></p>
        <div class="infotip hidden" id="${infoId}" role="note"><ul class="whistle-info-list"><li>チェック入り候補(${fmt(w.candCount || w.members.length)}匹)から算出</li><li>げんき最大(×0.45)</li><li>メインスキルの発動なし</li><li>いいキャンプチケット・イベントの効果なし</li><li>${w.favMult > 2 ? `EXのきのみエナジー(好物×${w.favMult})は反映。おてつだい時間などのEXの効果はなし` : "EXのおてつだい時間などの効果はなし"}</li>${Object.entries(w.zone0 || {}).filter(([, v]) => v > 0).map(([t, v]) => `<li>きのみゾーン:${esc(t)} +${Number(v).toFixed(1)}%を反映</li>`).join("")}<li>1匹ごとに3時間分の期待個数を四捨五入して計算</li></ul></div>
        <div class="whistle-cnt-bar" role="group" aria-label="笛を吹く回数の設定">
          <span class="whistle-cnt-lbl">吹く回数</span>
          <div class="whistle-cnt-ctrl">
            <button type="button" class="btn whistle-step-btn${n <= PKO.WHISTLE_COUNT_MIN ? " is-edge" : ""}" data-w-step="-1" aria-label="笛の回数を1回減らす" aria-disabled="${n <= PKO.WHISTLE_COUNT_MIN ? "true" : "false"}">−</button>
            <input type="number" class="whistle-cnt-input" data-w-input min="${PKO.WHISTLE_COUNT_MIN}" max="${PKO.WHISTLE_COUNT_MAX}" step="1" inputmode="numeric" value="${n}" aria-label="笛を吹く回数（1から20回）">
            <button type="button" class="btn whistle-step-btn${n >= PKO.WHISTLE_COUNT_MAX ? " is-edge" : ""}" data-w-step="1" aria-label="笛の回数を1回増やす" aria-disabled="${n >= PKO.WHISTLE_COUNT_MAX ? "true" : "false"}">＋</button>
          </div>
          <span class="note whistle-cnt-unit">回（1〜20）</span>
        </div>
        <div class="whistle-dyn" data-whistle-dyn>${whistleDynHtml(r, vs)}</div>
      </div>
    </details>`;
  }

  function openWhistleStockDialog(r, vs, cardEl) {
    const w = r && r.whistle;
    const dlg = $("whistleStockDlg"), body = $("whistleStockDlgBody");
    if (!w || !dlg || !body) return;
    const n = PKO.clampWhistleCount ? PKO.clampWhistleCount(vs.whistleCount) : 1;
    const sc = PKO.scaleWhistle ? PKO.scaleWhistle(w, n) : w;
    const ings = (sc.ings || []).filter(it => it && it.count > 0);
    if (!ings.length) return;
    const tot = ings.reduce((a, it) => a + it.count, 0);
    const prevH = PKO.getWhistleAdd ? PKO.getWhistleAdd() : null;
    const prevCount = prevH ? prevH.count : 0;
    const warnHtml = prevCount > 0
      ? `<p class="msg ng" style="margin:0 0 8px;">⚠ すでに笛の食材（計${prevCount}回分）を足しています。このまま続けると、さらに${n}回分が追加されます。</p>`
      : "";
    body.innerHTML = `
      ${warnHtml}
      <p style="margin:0 0 8px;"><b>${n}回分（計${fmt(tot)}個）</b>の食材を、今週タブの立て直し入力の「今の在庫」に足します。</p>
      <div class="whistle-dlg-ings">${ings.map(it => `<span class="extra-chip" title="${esc(it.name)}">${PKO.ingEmoji(it.name)} ${esc(it.name)} <b>+${fmt(it.count)}</b></span>`).join("")}</div>
      <p class="note" style="margin:8px 0 12px;">※繰越の備蓄パターンや「2食目以降の追加食材」は変わりません。立て直しの計算も自動では始まりません。</p>
      <div class="btnrow">
        <button type="button" class="btn primary whistle-act-btn" id="wsConfirmAdd" aria-label="${n}回分の食材を立て直しの在庫に足すことを確定">在庫に足す</button>
        <button type="button" class="btn whistle-act-btn" id="wsCancelAdd" aria-label="在庫に足すのをやめる">やめる</button>
      </div>`;
    $("wsCancelAdd").addEventListener("click", () => dlg.close());
    $("wsConfirmAdd").addEventListener("click", () => {
      if (!S().rebuild || typeof S().rebuild !== "object") S().rebuild = { stock: {} };
      const res = PKO.addWhistleIngredientsToStock(S().rebuild.stock, w.ings, n);
      const saved = PKO.commitWhistleStock(res, n);   // 在庫と履歴(S().rebuild.whistleAdd)を一緒に保存。ほかのカードも描き直される
      vs.whistleMsg = saved ? `${n}回分の食材（計${fmt(res.totalAdded)}個）を立て直しの在庫に足しました` : "在庫を保存できませんでした（足していません）";
      vs.whistleMsgNg = !saved;
      vs.whistleMsgSeq = saved ? PKO.whistleStockSeq : null;
      dlg.close();
      refreshWhistleDyn(cardEl, "addStock");
    });
    if (dlg.showModal) dlg.showModal();
  }

  // カードの中身を描き直し、押したボタン(なければ次に使うボタン)にフォーカスを戻す
  function refreshWhistleDyn(cardEl, focusAct) {
    const dyn = cardEl && cardEl.querySelector("[data-whistle-dyn]");
    if (!dyn) return;
    if (dyn._wr) dyn._wr();
    const b = dyn.querySelector(`[data-w-act="${focusAct}"]`) || dyn.querySelector('[data-w-act="addStock"]') || dyn.querySelector("[data-w-act]");
    if (b && b.focus) b.focus({ preventScroll: true });
  }

  function openWhistleRecordDialog(r, vs, cardEl) {
    const w = r && r.whistle;
    const dlg = $("whistleRecDlg"), body = $("whistleRecDlgBody");
    if (!w || !dlg || !body) return;
    const now = new Date();
    const pad = v => String(v).padStart(2, "0");
    const defDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const defTime = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const initN = PKO.clampWhistleCount ? PKO.clampWhistleCount(vs.whistleCount) : 1;
    const berryPer = Math.round(Number(w.berryE) || 0);
    const fieldName = whistleFieldName(r);
    const memText = w.members.map(m => pokeName(m)).join("・");
    body.innerHTML = `
      <div class="grid2" style="margin-bottom:8px;">
        <label class="field"><span>日付</span><input type="date" id="wrDate" value="${esc(defDate)}" aria-label="笛を吹いた日付"></label>
        <label class="field"><span>時刻</span><input type="time" id="wrTime" value="${esc(defTime)}" aria-label="笛を吹いた時刻"></label>
      </div>
      <label class="field" style="margin-bottom:10px;"><span>回数（1〜20）</span><input type="number" id="wrCount" min="1" max="20" step="1" inputmode="numeric" value="${initN}" aria-label="笛を吹いた回数"></label>
      <div class="whistle-rec-preview">
        <div class="kv"><span>きのみエナジー（予測に足す分）</span><b id="wrBerryPrev">+${fmt(berryPer * initN)}</b></div>
        <div class="kv"><span>1回あたり（きのみ分）</span><span>${fmt(berryPer)}</span></div>
        <div class="kv"><span>フィールド</span><span>${esc(fieldName)}</span></div>
        <div class="kv"><span>5匹</span><span>${memText}</span></div>
      </div>
      <p class="note" style="margin:8px 0 12px;">※実績タブの予測累計には、きのみエナジー分だけを足します（食材は立て直しの在庫で数えるため二重にしません）。あとで再計算しても記録した数字は変わりません。</p>
      <div class="msg" id="wrMsg" role="status" aria-live="polite"></div>
      <div class="btnrow">
        <button type="button" class="btn primary whistle-act-btn" id="wrSave" aria-label="笛を吹いた記録を保存する">記録する</button>
        <button type="button" class="btn whistle-act-btn" id="wrCancel" aria-label="記録をやめる">やめる</button>
      </div>`;
    const cntInp = $("wrCount"), prevEl = $("wrBerryPrev"), msgEl = $("wrMsg");
    cntInp.addEventListener("input", () => {
      const c = PKO.clampWhistleCount ? PKO.clampWhistleCount(cntInp.value) : 1;
      prevEl.textContent = `+${fmt(berryPer * c)}`;
    });
    cntInp.addEventListener("change", () => { const c = PKO.clampWhistleCount(cntInp.value); cntInp.value = String(c); prevEl.textContent = `+${fmt(berryPer * c)}`; });   // 範囲の外・小数は、確定したときに欄も直す
    $("wrCancel").addEventListener("click", () => dlg.close());
    $("wrSave").addEventListener("click", () => {
      const d = $("wrDate").value, tm = $("wrTime").value;
      const c = PKO.clampWhistleCount ? PKO.clampWhistleCount(cntInp.value) : 1;
      if (!d || !tm) { msgEl.textContent = "日付と時刻を入れてください"; msgEl.className = "msg ng"; return; }
      cntInp.value = String(c); prevEl.textContent = `+${fmt(berryPer * c)}`;
      const when = new Date(`${d}T${tm}`);
      if (Number.isFinite(when.getTime()) && when.getTime() > Date.now() + 60 * 1000 && !confirm(`${d} ${tm} は未来の日時です。このまま記録しますか？`)) return;
      const entry = {
        at: `${d}T${tm}`,
        count: c,
        berryPer,
        berryTotal: berryPer * c,
        field: fieldName,
        members: w.members.map(m => ({ label: m.label, name: m.name, level: m.level }))
      };
      const saved = PKO.addWhistleLog(entry);
      if (!saved.ok) { msgEl.textContent = "記録を保存できませんでした"; msgEl.className = "msg ng"; return; }
      PKO.emit("whistleLog");
      vs.whistleMsg = `笛${c}回（きのみ +${fmt(berryPer * c)}）を実績に記録しました`;
      vs.whistleMsgSeq = null;
      vs.whistleMsgNg = false;
      dlg.close();
      refreshWhistleDyn(cardEl, "record");
    });
    if (dlg.showModal) dlg.showModal();
  }

  // 回数の欄か、立て直しの在庫の欄に入力中か
  const isWhistleNumberInput = el => !!(el && el.matches && el.matches("[data-w-input], [data-rbstock]"));

  // カードの中身を描き直す。前と同じなら何もしない。知らせと「元に戻す」の欄(.whistle-feedback)だけが違うなら、そこだけを書き換える(ボタンは同じ要素のまま)
  function paintWhistleDyn(dyn, r, vs) {
    const next = document.createElement("div");
    next.innerHTML = whistleDynHtml(r, vs);
    const fbNext = next.querySelector(".whistle-feedback"), fbNow = dyn.querySelector(".whistle-feedback");
    if (fbNext && fbNow) {
      const rest = el => { const c = el.cloneNode(true); c.querySelector(".whistle-feedback").textContent = ""; return c.innerHTML.replace(/\s+/g, " ").trim(); };
      if (rest(next) === rest(dyn)) { if (fbNext.innerHTML !== fbNow.innerHTML) fbNow.innerHTML = fbNext.innerHTML; return; }
    }
    dyn.innerHTML = next.innerHTML;
  }

  function bindWhistleCard(host, r, vs) {
    const card = host.querySelector("[data-whistle-card]");
    if (!card || !r || !r.whistle) return;
    const dyn = card.querySelector("[data-whistle-dyn]");
    if (dyn) dyn._wr = () => paintWhistleDyn(dyn, r, vs);   // 在庫の履歴が変わったとき(別のカードからの操作も)に描き直す
    const inp = card.querySelector("[data-w-input]");
    const btnDec = card.querySelector('[data-w-step="-1"]');
    const btnInc = card.querySelector('[data-w-step="1"]');

    const syncEdge = n => {
      if (btnDec) { const ed = n <= PKO.WHISTLE_COUNT_MIN; btnDec.setAttribute("aria-disabled", ed ? "true" : "false"); btnDec.classList.toggle("is-edge", ed); }
      if (btnInc) { const ed = n >= PKO.WHISTLE_COUNT_MAX; btnInc.setAttribute("aria-disabled", ed ? "true" : "false"); btnInc.classList.toggle("is-edge", ed); }
    };
    const applyCount = nextVal => {
      const n = PKO.clampWhistleCount ? PKO.clampWhistleCount(nextVal) : 1;
      vs.whistleCount = n; vs.whistleMsg = "";   // 回数を変えたら、前の操作の「足しました」の文は消す
      if (inp && String(inp.value) !== String(n)) inp.value = String(n);
      syncEdge(n);
      if (dyn) paintWhistleDyn(dyn, r, vs);
    };

    card.addEventListener("toggle", () => { vs.whistleOpen = card.open; });
    if (btnDec) btnDec.addEventListener("click", () => applyCount((vs.whistleCount || 1) - 1));
    if (btnInc) btnInc.addEventListener("click", () => applyCount((vs.whistleCount || 1) + 1));
    if (inp) {
      inp.addEventListener("input", () => {
        if (inp.value === "") return;
        const raw = Number(inp.value);
        if (!Number.isFinite(raw)) return;
        const n = PKO.clampWhistleCount ? PKO.clampWhistleCount(raw) : 1;
        vs.whistleCount = n; vs.whistleMsg = "";
        syncEdge(n);
        if (dyn) paintWhistleDyn(dyn, r, vs);
      });
      inp.addEventListener("change", () => applyCount(inp.value));
    }
    // 数字を打ってすぐボタンを押したとき:押している間は入力欄のフォーカスを外さない(外すと確定の処理で中身が変わり、1回目の押下が効かなくなる)
    card.addEventListener("mousedown", ev => {
      if (ev.target.closest("[data-w-act]") && isWhistleNumberInput(document.activeElement)) ev.preventDefault();
    });
    card.addEventListener("click", ev => {
      const btn = ev.target.closest("[data-w-act]");
      if (!btn) return;
      const act = btn.dataset.wAct;
      // 押し終えてから入力を確定する(打ったばかりの回数・在庫の値で動く)
      if (isWhistleNumberInput(document.activeElement)) { document.activeElement.blur(); if (btn.focus) btn.focus({ preventScroll: true }); }
      if (act === "addStock") {
        openWhistleStockDialog(r, vs, card);
      } else if (act === "undoStock") {
        const done = PKO.undoWhistleStock();   // 今の在庫が足した直後と同じときだけ戻す(足す前の在庫に)
        if (!done) { vs.whistleMsg = done === false ? "在庫を保存できませんでした（元に戻していません）" : "在庫が変わっているので、元に戻せません"; vs.whistleMsgNg = true; vs.whistleMsgSeq = null; refreshWhistleDyn(card, "addStock"); return; }
        vs.whistleMsg = `足した${done.chainCount}回分（計${fmt(done.totalAdded)}個）の食材を元に戻しました`;
        vs.whistleMsgNg = false;
        vs.whistleMsgSeq = PKO.whistleStockSeq;
        refreshWhistleDyn(card, "addStock");
      } else if (act === "record") {
        openWhistleRecordDialog(r, vs, card);
      }
    });
  }

  function nowCard(r, loc) {
    const blk = loc.block, d = Math.floor(blk / 3), b = blk % 3;
    const t = T(d), w = t.wakeMin;
    const st = w + t.blockStart[b] * 60, en = w + t.blockEnd[b] * 60;
    const ch = changes(r, blk);
    let nm = manual === null ? loc.nextMeal : nextMealOfBlock(blk);
    if (view && nm != null && nm < view.startMeal) nm = view.startMeal;   // 立て直し:過ぎたごはんの代わりに、最初に作るごはん
    const opts = [`<option value="">時計で決める</option>`].concat(Array.from({ length: 21 }, (_, i) => `<option value="${i}"${manual === i ? " selected" : ""}>${PKO.DAY_NAMES[Math.floor(i / 3)]}曜 ${PKO.BLOCK_LABELS[i % 3]}</option>`)).join("");
    const badge = manual !== null ? '<span class="live-badge is-manual">時間帯指定</span>' : '<span class="live-badge">NOW</span>';
    return `<div class="panel now">
      <div class="now-top">
        <div class="when">${badge}<span>${loc.preWeek && manual === null ? "新しい週の起床前です。起床したら:" : "今の時間帯にやること"}</span></div>
        <select class="now-pick" aria-label="時間帯を手で選ぶ">${opts}</select>
      </div>
      <div class="now-title">
        <h2><span class="day-chip d${d}">${PKO.DAY_NAMES[d]}</span>${PKO.DAY_NAMES[d]}曜 ${PKO.BLOCK_LABELS[b]}</h2>
        <span class="time-pill">${clock(st)} 〜 ${clock(en)}</span>
      </div>
      ${blk > 0 && ch.del.length
        ? `<div class="chg"><span class="chg-grp"><span class="chg-lbl">外す</span><span class="outt">${ch.del.map(i => nameOf(r, i)).join("、")}</span></span></div>`
        : '<div class="note chg-none">前の時間帯からの入れ替えはありません</div>'}
      ${teamList(r, blk)}
      <div class="now-meal">${nm != null ? mealLine(r, nm, true, blk) : '<div class="note">今週の料理はおしまいです</div>'}</div>
      <div class="now-nav-row">
        <button type="button" class="btn small now-step" data-step-blk="${(blk + 20) % 21}">◀ 前の時間帯</button>
        <button type="button" class="btn small now-step" data-step-blk="${(blk + 1) % 21}">次の時間帯 ▶</button>
      </div>
    </div>`;
  }

  function blockCardHtml(r, blk, cur) {
    const d = Math.floor(blk / 3), b = blk % 3;
    const t = T(d);
    const st = t.wakeMin + t.blockStart[b] * 60, en = t.wakeMin + t.blockEnd[b] * 60;
    if (view && blk < view.startBlock) return `<div class="sched-card rb-past"><div class="sched-head"><b>${PKO.DAY_NAMES[d]}曜 ${PKO.BLOCK_LABELS[b]}</b><span class="note">${clock(st)}〜</span></div><p class="note" style="margin:4px 0 0;">立て直しの前なので計算していません</p></div>`;
    const ch = changes(r, blk);
    const ms = mealsInBlock(blk);
    const mealLines = ms.length
      ? ms.map(m => {
          const x = r.meals[m], k = m % 3, ico = (PKO.MEAL_ICONS && PKO.MEAL_ICONS[k]) || "🍽";
          const mLbl = `${PKO.MEAL_NAMES[k]}ごはん`;
          const full = x.recipe || x.label || "";
          const shortName = PKO.shortRecipe ? PKO.shortRecipe(full) : full;
          return x.recipe
            ? `<div class="sched-meal-line" title="${esc(full)}"><span class="sched-meal-name">${ico} ${mLbl}：${esc(shortName)}</span><b class="sched-meal-e">${fmt(x.energy)}</b></div>`
            : `<div class="sched-meal-line is-skip"><span class="sched-meal-name">${ico} ${mLbl}：見送り</span></div>`;
        }).join("")
      : `<div class="sched-meal-sleep">💤 睡眠中（ごはん無し）</div>`;
    return `<div class="sched-card${cur ? " is-cur" : ""}">
      <div class="sched-head"><b>${PKO.DAY_NAMES[d]}曜 ${PKO.BLOCK_LABELS[b]}</b><span class="note">${clock(st)}〜${clock(en)}</span></div>
      ${blk > 0 && ch.del.length ? `<div class="chg" style="margin:4px 0 6px;"><span class="chg-grp"><span class="chg-lbl">外す</span><span class="outt">${ch.del.map(i => nameOf(r, i)).join("、")}</span></span></div>` : ""}
      ${teamList(r, blk)}
      <div class="sched-meals">${mealLines}</div>
    </div>`;
  }

  function ganttHtml(r) {
    const active = r.pokes.filter(p => p.hours > 0).sort((a, b) => b.hours - a.hours).slice(0, 8);
    if (!active.length) return "";
    const colors = ["var(--skill)", "var(--berry)", "var(--recipe)", "var(--extra)", "var(--accent)", "#ec4899", "#14b8a6", "#f97316"];
    return `<div class="panel gantt-card" data-open-work="-1" role="button" tabindex="0" aria-label="週間稼働マップ（タップで今週の出番を表示）">
      <div class="gantt-head"><b>週間 稼働マップ</b><span class="note gantt-tap-hint">タップで出番詳細 ▸</span></div>
      <div class="gantt-grid">
        <div class="gantt-hdr"><span></span>${PKO.DAY_NAMES.map(d => `<span>${d}</span>`).join("")}</div>
        ${active.map((p, idx) => {
          const col = colors[idx % colors.length];
          return `<div class="gantt-row is-clickable" data-open-work="${p.i}"><span class="gantt-name">${pokeName(p)}</span><span class="gantt-cells">${r.sched.map((blk, bi) => `<i class="${blk.includes(p.i) ? "on" : ""}${bi % 3 === 0 ? " gap" : ""}" style="--gc:${col}"></i>`).join("")}</span></div>`;
        }).join("")}
      </div>
    </div>`;
  }

  function weeklyRecipesCard(r) {
    const map = new Map();
    const m0 = view ? view.startMeal : 0;
    let totalMeals = 0;
    for (let m = m0; m < r.meals.length; m++) {
      const x = r.meals[m];
      if (!x || !x.recipe) continue;
      totalMeals++;
      let row = map.get(x.recipe);
      if (!row) {
        let need = Array.isArray(x.need) && x.need.length ? x.need : [];
        if (!need.length && typeof RECIPES !== "undefined" && Array.isArray(RECIPES) && typeof ING_NAMES !== "undefined") {
          const ref = RECIPES.find(rc => rc.jp === x.recipe);
          if (ref && ref.need) need = ING_NAMES.map((n, k) => [n, ref.need[k]]).filter(it => it[1] > 0);
        }
        row = { name: x.recipe, count: 0, energy: 0, need };
        map.set(x.recipe, row);
      }
      row.count++;
      row.energy += x.energy || 0;
    }
    const list = [...map.values()].sort((a, b) => b.count - a.count || b.energy - a.energy);
    if (!list.length) return "";
    return `<div class="panel wrec-card">
      <div class="gantt-head"><b>${view ? "これから作る料理" : "今週作る料理"}</b><span class="note">計 ${totalMeals}食</span></div>
      <div class="wrec-list">${list.map(it => {
        const chips = it.need.length ? `<div class="wrec-ings">${it.need.map(([n, c]) => `<span class="wrec-chip" title="${esc(n)}">${PKO.ingEmoji(n)}<b>×${c}</b></span>`).join("")}</div>` : "";
        return `<div class="wrec-item">
          <div class="wrec-top"><b class="wrec-name">${esc(it.name)}</b><span class="pill pill-accent">×${it.count}回</span><span class="wrec-e">${fmt(it.energy)}</span></div>
          ${chips}
        </div>`;
      }).join("")}</div>
      <details class="fold" style="margin-top:10px;"><summary>週の食材集計（必須・すきま）</summary><div class="inner">${ingTable(r)}</div></details>
    </div>`;
  }

  function openWorkDialog(r, focusIdx) {
    let dlg = $("workDlg");
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "workDlg";
      dlg.className = "sheet-dlg work-dlg";
      document.body.appendChild(dlg);
      dlg.addEventListener("click", ev => { if (ev.target === dlg) dlg.close(); });
    }
    const activePokes = r.pokes.filter(p => p.hours > 0).sort((a, b) => b.hours - a.hours);
    dlg.innerHTML = `<div class="sheet-head"><h2>今週の出番（168時間中）</h2><button type="button" class="btn small" id="workDlgClose">閉じる</button></div>
      <p class="note" style="margin:0 0 10px;">編成に入っている合計時間と平均げんき</p>
      <div class="work-list">${activePokes.map(p => {
        const w = Math.min(100, Math.round(p.hours / 168 * 100));
        const foc = focusIdx === p.i ? " is-focus" : "";
        return `<div class="work-item${foc}"><div class="work-top"><b>${pokeName(p)}</b><span class="note">${p.hours.toFixed(0)}時間 · げんき平均 ${p.genkiAvg.toFixed(0)}</span></div><div class="work-bar"><i style="width:${w}%"></i></div></div>`;
      }).join("")}</div>`;
    const cls = dlg.querySelector("#workDlgClose");
    if (cls) cls.addEventListener("click", () => dlg.close());
    if (dlg.showModal) dlg.showModal();
  }

  function ingTable(r) {
    const cols = r.ing.cols;
    const f = v => v < 0.5 ? "–" : fmt(v);
    const hasCi = !!r.ing.useCarryIngs;
    return `<div class="tablewrap"><table class="ing"><thead><tr><th>食材</th>${cols.map(i => `<th>${nameOf(r, i)}</th>`).join("")}${r.ing.useStock ? "<th>備蓄</th>" : ""}${hasCi ? "<th>おてブ</th>" : ""}<th>合計</th><th>使用 必須</th><th>使用 すきま</th></tr></thead><tbody>
      ${r.ing.rows.map(x => `<tr><td>${esc(x.name)}</td>${x.per.map(v => `<td>${f(v)}</td>`).join("")}${r.ing.useStock ? `<td>${f(x.stock)}</td>` : ""}${hasCi ? `<td>${f(x.carryIng || 0)}</td>` : ""}<td class="${x.short > 0.5 ? "short" : ""}">${f(x.total)}</td><td>${f(x.usedR)}</td><td>${f(x.usedE)}</td></tr>`).join("")}
    </tbody></table></div>
    <p class="note">「使用 必須」は21食のレシピに必要な数、「使用 すきま」はなべの余り枠に入れる数です(元ツールと同じ数え方)。${hasCi ? "「おてブ」は2食目(月曜昼)以降に追加される回収食材です。" : ""}</p>`;
  }

  // 立て直しが今の週(月曜4:00〜)に保存したものか(T-054)。保存の時刻は savedAt、なければ結果の計算時刻(result.at)。どちらもなければ今週とみなさない
  PKO.isRebuildThisWeek = function (rb, now) {
    if (!rb || !rb.result || !rb.result.rebuild) return false;
    const t = Number(rb.savedAt) > 0 ? Number(rb.savedAt) : Number(rb.result.at) > 0 ? Number(rb.result.at) : 0;
    if (!t) return false;
    return PKO.weekKey(PKO.weekStartOf(t)) === PKO.weekKey(PKO.weekStartOf(now || new Date()));
  };
  PKO.isRebuildActive = function (now) {
    const rb = S().rebuild, plan = S().result;
    if (!rb || !rb.result || !rb.result.rebuild) return false;
    if (!PKO.isRebuildThisWeek(rb, now)) return false;   // 先週の立て直しは出さない(データは消さない)
    if (rb.active === false) return false;
    if (rb.active === true) return true;
    return !plan || !plan.result || (rb.savedAt || 0) >= (plan.savedAt || 0);
  };

  function render() {
    const host = $("resultHost"), saved = S().result, rb = S().rebuild;
    const useRb = PKO.isRebuildActive();
    const activeRes = useRb ? rb.result : (saved && saved.result);
    if (!activeRes) {
      host.innerHTML = `<div class="panel">
        <p class="note" style="margin:0 0 10px;">まだ結果がありません。BOXにポケモンを登録して右上の「計算」から最適化を実行してください。</p>
        <div class="btnrow" style="margin:0;"><button type="button" class="btn small" data-open-rebuild>🔄 途中から立て直す</button></div>
      </div>`;
      const b = host.querySelector("[data-open-rebuild]");
      if (b) b.addEventListener("click", () => { if (PKO.openRebuildDrawer) PKO.openRebuildDrawer(true); });
      return;
    }
    renderView(host, activeRes, planView, render);
  }
  // 結果を host に描く。vs は手で選んだブロック({ manual })、again は描き直す関数。r.rebuild があれば立て直しの結果(T-014):始まりより前は計算していないと出す
  function renderView(host, r, vs, again) {
    manual = vs.manual; view = r.rebuild || null;
    try { renderBody(host, r, vs, again); } finally { manual = null; view = null; }
  }
  PKO.renderResultView = renderView;
  function renderBody(host, r, vs, again) {
    let loc = manual === null ? PKO.locateNow(new Date(), S().cond) : { block: manual, d: Math.floor(manual / 3), b: manual % 3, nextMeal: nextMealOfBlock(manual) };
    if (view && manual === null && loc.block < view.startBlock) loc = { block: view.startBlock, d: Math.floor(view.startBlock / 3), b: view.startBlock % 3, nextMeal: view.startMeal };
    const d0 = view ? Math.floor(view.startBlock / 3) : 0;
    if (vs.day == null || vs.day < d0) vs.day = loc.d;
    if (!vs.sub || vs.sub === "prog") vs.sub = "now";

    // 条件・レシピLv・備蓄の全体比較(変更漏れをなくす)
    const condKey = c => {
      const n = PKO.normalizeCond(c);
      const copy = Object.assign({}, n);
      delete copy.ccTarget;   // 表示だけの目安は再計算不要
      return JSON.stringify(copy);
    };
    const candStale = (() => { const then = r.pokes.map(p => p.id); if (then.some(x => x == null)) return false; const now = PKO.selectCandidates(S().box, S().cond.candLimit).map(x => x.id); return now.length !== then.length || now.some(x => !then.includes(x)); })();
    const condStale = !!r.condSnapshot && condKey(r.condSnapshot) !== condKey(S().cond);
    const recipeStale = !!r.recipeLvSnapshot && JSON.stringify(r.recipeLvSnapshot) !== JSON.stringify({ mode: S().recipeLv.mode, uniform: S().recipeLv.uniform, levels: S().recipeLv.levels || {} });
    const stockStale = !view && !!r.stockSnapshot && S().cond.stockInput === "manual" && JSON.stringify(r.stockSnapshot) !== JSON.stringify(S().stock || {});
    const staleReasons = [];
    if (condStale) staleReasons.push("条件");
    if (recipeStale) staleReasons.push("レシピLv");
    if (stockStale) staleReasons.push("繰越");
    if (candStale) staleReasons.push("BOX候補");
    const stale = staleReasons.length ? `<div class="panel stale-banner"><p class="note" style="color:var(--warn);margin:0;">⚠ ${staleReasons.join("・")}が前回の計算から変更されています。「最適化する」を押し直すと反映されます。</p></div>` : "";
    const old = r.engine !== PKO.ENGINE_VERSION ? `<p class="note" style="color:var(--warn)">この結果は計算の版 ${esc(r.engine)} で出したものです。</p>` : "";

    const bTot = Math.max(1, r.breakdown.berry + r.breakdown.skill + r.breakdown.recipe + r.breakdown.extra);
    const segs = [
      { cls: "seg-berry", label: "きのみ", val: r.breakdown.berry },
      { cls: "seg-skill", label: "スキル", val: r.breakdown.skill },
      { cls: "seg-recipe", label: "料理", val: r.breakdown.recipe },
      { cls: "seg-extra", label: "追加食材", val: r.breakdown.extra }
    ];
    const ef = r.condSnapshot && PKO.effortModeOf ? PKO.effortModeOf(r.condSnapshot.effort) : null;
    const efPill = ef ? ` <span class="effort-pill is-${esc(ef.id)}">${esc(ef.name)}</span>` : "";
    const planRes = S().result && S().result.result;
    const hasSavedRb = PKO.isRebuildThisWeek(S().rebuild);   // 先週の立て直しは「見る」を出さない(T-054)
    let heroSummary = "";
    if (view) {
      const pt = view.planTotal;
      const diff = pt != null ? r.total - pt : null;
      const diffPct = pt != null && pt > 0 ? ((r.total / pt - 1) * 100).toFixed(1) : "0.0";
      const diffBadge = diff != null
        ? `<span class="pill ${diff >= 0 ? "pill-gain" : ""}" style="${diff < 0 ? "background:var(--out);color:var(--out-ink);" : ""}">${diff >= 0 ? "+" : ""}${fmt(diff)} (${diff >= 0 ? "+" : ""}${diffPct}%)</span>`
        : "";
      heroSummary = `<div class="panel hero-summary rb-active-hero">
        <div class="hero-top">
          <div>
            <div class="note hero-label-row" style="margin:0;"><span class="pill pill-accent">立て直し反映中</span><span>残りの予想(${PKO.DAY_NAMES[Math.floor(view.startMeal / 3)]}曜${PKO.MEAL_NAMES[view.startMeal % 3]}〜日曜)</span>${efPill}</div>
            <div class="hero-num">${fmt(r.total)}</div>
          </div>
          <div class="hero-gain">
            ${diffBadge}
            <div class="note" style="text-align:right;">${pt != null ? `予定のまま ${fmt(pt)}` : "予定との比較なし"}</div>
          </div>
        </div>
        <div class="stack-bar" aria-label="エナジー内訳">${segs.map(s => `<div class="${s.cls}" style="width:${(s.val / bTot * 100).toFixed(1)}%"></div>`).join("")}</div>
        <div class="stack-legend">${segs.map(s => `<div class="leg-item"><span class="leg-dot ${s.cls}"></span><span>${s.label}</span><b>${fmt(s.val)}</b></div>`).join("")}</div>
        ${r.zoneEnd ? `<p class="note" style="margin:6px 0 0;">きのみゾーン最終見込み: ${Object.entries(r.zoneEnd).filter(([, v]) => v > 0).map(([t, v]) => `${esc(t)} +${Number(v).toFixed(1)}%`).join("・")}${view.zone > 0 ? `（開始時 +${Number(view.zone).toFixed(1)}%）` : ""}</p>` : ""}
        ${planRes ? `<p class="note" style="margin:6px 0 0;">週はじめの予定合計: ${fmt(planRes.total)}（実績タブの予測はこの値で固定）</p>` : ""}
        <div class="hero-act-row">
          <button type="button" class="btn small primary" data-open-rebuild>🔄 もう一度立て直す</button>
          ${planRes ? '<button type="button" class="btn small" data-use-plan>週初の予定に戻す</button>' : ""}
        </div>
      </div>`;
    } else {
      heroSummary = `<div class="panel hero-summary">
        <div class="hero-top">
          <div>
            <div class="note hero-label-row" style="margin:0;"><span>週間予想エナジー</span>${efPill}</div>
            <div class="hero-num">${fmt(r.total)}</div>
          </div>
          <div class="hero-gain">
            <span class="pill pill-gain">5体固定比 ${r.gain >= 0 ? "+" : ""}${r.gain.toFixed(1)}%</span>
            <div class="note" style="text-align:right;">固定最良 ${fmt(r.baseTotal)}</div>
          </div>
        </div>
        <div class="stack-bar" aria-label="エナジー内訳">${segs.map(s => `<div class="${s.cls}" style="width:${(s.val / bTot * 100).toFixed(1)}%"></div>`).join("")}</div>
        <div class="stack-legend">${segs.map(s => `<div class="leg-item"><span class="leg-dot ${s.cls}"></span><span>${s.label}</span><b>${fmt(s.val)}</b></div>`).join("")}</div>
        ${r.zoneEnd ? `<p class="note" style="margin:6px 0 0;">きのみゾーン最終見込み: ${Object.entries(r.zoneEnd).filter(([, v]) => v > 0).map(([t, v]) => `${esc(t)} +${Number(v).toFixed(1)}%`).join("・")}${r.condSnapshot && Number(r.condSnapshot.carryZone) > 0 ? `（月曜の朝 +${Number(r.condSnapshot.carryZone).toFixed(1)}%）` : ""}</p>` : ""}
        ${r.baselineSched ? `<p class="note" style="margin:8px 0 0;">5体固定の最良編成: ${r.baselineSched.map(i => nameOf(r, i)).join("、")}</p>` : ""}
        <div class="hero-act-row">
          <button type="button" class="btn small" data-open-rebuild>🔄 途中から立て直す</button>
          ${hasSavedRb ? '<button type="button" class="btn small" data-use-rebuild>立て直し結果を見る</button>' : ""}
        </div>
      </div>`;
    }

    const dayBar = `<div class="day-strip">${PKO.DAY_NAMES.map((dn, d) => {
      const dis = d < d0, active = d === vs.day;
      const totK = r.dayTot[d] >= 1000 ? `${Math.round(r.dayTot[d] / 1000)}k` : fmt(r.dayTot[d]);
      const cls = ["day-pill", d === 5 ? "is-sat" : "", d === 6 ? "is-sun" : "", active ? "is-active" : "", dis ? "is-dis" : ""].filter(Boolean).join(" ");
      return `<button type="button" class="${cls}" data-pick-day="${d}"${dis ? " disabled" : ""}><span>${dn}${d === 6 ? "★" : ""}</span><small>${totK}</small></button>`;
    }).join("")}</div>`;

    const dayBlocks = [0, 1, 2].map(b => blockCardHtml(r, 3 * vs.day + b, 3 * vs.day + b === loc.block)).join("");

    const subTabs = `<div class="res-subtabs" role="tablist">
      <button type="button" class="rsub-btn${vs.sub === "now" ? " active" : ""}" data-rsub="now" role="tab">今やること</button>
      <button type="button" class="rsub-btn${vs.sub === "sched" ? " active" : ""}" data-rsub="sched" role="tab">1週間</button>
    </div>`;

    const warnText = w => esc(PKO.maskWarningText ? PKO.maskWarningText(w, r) : w);
    const warnHtml = r.warnings.length ? `<details class="fold"><summary>注意(${r.warnings.length})</summary><div class="inner">${r.warnings.map(w => `<p class="note">・${warnText(w)}</p>`).join("")}</div></details>` : "";

    let bodyHtml = "";
    if (vs.sub === "now") {
      bodyHtml = `${vs.hideHero ? "" : heroSummary}${nowCard(r, loc)}${trainSwapCard(r)}${whistleCard(r, vs)}${warnHtml}`;
    } else {
      bodyHtml = `${dayBar}<div class="sched-list">${dayBlocks}</div>${ganttHtml(r)}${weeklyRecipesCard(r)}`;
    }

    host.innerHTML = `${stale}${subTabs}${bodyHtml}<p class="note">計算日時 ${new Date(r.at).toLocaleString("ja-JP")} ・ 計算の版 ${esc(r.engine)}${ef ? ` ・ ${esc(ef.name)}` : ""}</p>${old}`;
    const pick = host.querySelector(".now-pick");
    if (pick) pick.addEventListener("change", ev => { vs.manual = ev.target.value === "" ? null : Number(ev.target.value); again(); });
    host.querySelectorAll("[data-step-blk]").forEach(b => b.addEventListener("click", () => { vs.manual = Number(b.dataset.stepBlk); again(); }));
    host.querySelectorAll("[data-rsub]").forEach(b => b.addEventListener("click", () => { vs.sub = b.dataset.rsub; again(); }));
    host.querySelectorAll("[data-pick-day]").forEach(b => b.addEventListener("click", () => { vs.day = Number(b.dataset.pickDay); again(); }));
    host.querySelectorAll("[data-open-rebuild]").forEach(b => b.addEventListener("click", () => {
      if (PKO.openRebuildDrawer) { PKO.openRebuildDrawer(true); window.scrollTo({ top: 0, behavior: "smooth" }); }
    }));
    host.querySelectorAll("[data-use-plan]").forEach(b => b.addEventListener("click", () => {
      if (S().rebuild) { S().rebuild.active = false; PKO.save("rebuild", S().rebuild); }
      vs.manual = null;
      again();
    }));
    host.querySelectorAll("[data-use-rebuild]").forEach(b => b.addEventListener("click", () => {
      if (PKO.isRebuildThisWeek(S().rebuild)) { S().rebuild.active = true; PKO.save("rebuild", S().rebuild); }
      vs.manual = null;
      again();
    }));
    host.querySelectorAll("[data-open-work]").forEach(el => {
      el.addEventListener("click", ev => {
        ev.stopPropagation();
        openWorkDialog(r, Number(el.dataset.openWork));
      });
    });
    bindWhistleCard(host, r, vs);
  }

  function isResultStale() {
    const saved = S().result, r = saved && saved.result;
    if (!r) return false;
    const condKey = c => { const n = PKO.normalizeCond(c); const copy = Object.assign({}, n); delete copy.ccTarget; return JSON.stringify(copy); };
    const candStale = (() => { const then = r.pokes.map(p => p.id); if (then.some(x => x == null)) return false; const now = PKO.selectCandidates(S().box, S().cond.candLimit).map(x => x.id); return now.length !== then.length || now.some(x => !then.includes(x)); })();
    const condStale = !!r.condSnapshot && condKey(r.condSnapshot) !== condKey(S().cond);
    const recipeStale = !!r.recipeLvSnapshot && JSON.stringify(r.recipeLvSnapshot) !== JSON.stringify({ mode: S().recipeLv.mode, uniform: S().recipeLv.uniform, levels: S().recipeLv.levels || {} });
    const stockStale = !r.rebuild && !!r.stockSnapshot && S().cond.stockInput === "manual" && JSON.stringify(r.stockSnapshot) !== JSON.stringify(S().stock || {});
    return candStale || condStale || recipeStale || stockStale;
  }
  PKO.isResultStale = isResultStale;

  function syncRunPanelVisibility() {
    const panel = $("runStatusPanel");
    if (!panel) return;
    const busy = !$("btnCancel").classList.contains("hidden");
    const hasMsg = !!($("runMsg") && $("runMsg").textContent.trim());
    const hasWarn = !!($("runInfo") && $("runInfo").textContent.trim());
    panel.classList.toggle("hidden", !busy && !hasMsg && !hasWarn);
    if (PKO.updateRunTopButton) PKO.updateRunTopButton();
  }

  function updateInfo() {
    const c = S().cond || PKO.defaultCond();
    const n = PKO.selectCandidates(S().box, c.candLimit).length;
    const info = $("runInfo");
    if (info) {
      info.textContent = "";
      if (n > 0 && n < 5) {
        const w = document.createElement("div");
        w.className = "run-warn";
        w.style.cssText = "color:var(--warn);";
        w.textContent = `候補が${n}匹です。5匹より少ないので、${n}匹だけで編成します(BOXで増やせます)`;
        info.appendChild(w);
      }
    }
    syncRunPanelVisibility();
  }

  function run() {
    const cands = PKO.selectCandidates(S().box, S().cond.candLimit);
    const msg = $("runMsg");
    if (!cands.length) { msg.textContent = "候補のポケモンがいません。BOXに登録してください"; msg.className = "msg ng"; syncRunPanelVisibility(); return; }
    if (PKO.optimizerBusy()) { msg.textContent = "立て直しの計算中です。終わってから押してください"; msg.className = "msg ng"; syncRunPanelVisibility(); return; }
    $("btnRun").disabled = true; $("btnCancel").classList.remove("hidden");
    $("runBar").classList.remove("hidden"); $("runBar").firstElementChild.style.width = "0%";
    msg.textContent = "準備しています…"; msg.className = "msg";
    syncRunPanelVisibility();
    const t0 = Date.now();
    const finish = () => { $("btnRun").disabled = false; $("btnCancel").classList.add("hidden"); $("runBar").classList.add("hidden"); syncRunPanelVisibility(); };
    PKO.runOptimizer({ candidates: cands, cond: S().cond, recipeLv: S().recipeLv, stock: S().stock }, {
      onProgress: (p, m) => { $("runBar").firstElementChild.style.width = Math.round(p * 100) + "%"; msg.textContent = `${m}(${Math.round(p * 100)}%)`; },
      onDone: result => {
        S().result = { result, savedAt: Date.now() };
        const ok = PKO.save("result", S().result);
        if (S().rebuild) { S().rebuild.active = false; PKO.save("rebuild", S().rebuild); }
        if (PKO.openRebuildDrawer) PKO.openRebuildDrawer(false);
        msg.textContent = `計算しました(${((Date.now() - t0) / 1000).toFixed(0)}秒)` + (ok ? "" : "。※この端末には保存できませんでした");
        msg.className = "msg ok";
        finish();
        planView.manual = null; render(); PKO.emit("result");
      },
      onError: (m, stack) => { msg.textContent = "計算できませんでした:" + m; msg.className = "msg ng"; finish(); if (stack) console.warn(stack); }
    });
  }

  PKO.initResult = function () {
    $("btnRun").addEventListener("click", run);
    $("btnCancel").addEventListener("click", () => {
      if (PKO.cancelOptimizer()) { $("runMsg").textContent = "中止しました"; $("runMsg").className = "msg"; }
      $("btnRun").disabled = false; $("btnCancel").classList.add("hidden"); $("runBar").classList.add("hidden");
      syncRunPanelVisibility();
    });
    PKO.on("box", () => { updateInfo(); if ($("tab_result").classList.contains("hidden")) render(); });   // 候補を変えたら、結果の「古い結果です」の注意も合わせる
    PKO.on("cond", () => { updateInfo(); if ($("tab_result").classList.contains("hidden")) render(); });   // 時刻を変えたら表示も合わせる
    PKO.on("maskSpecies", render);
    PKO.on("rebuild", () => { planView.manual = null; render(); });
    // 立て直しの在庫に笛の食材を足した・戻した・入れ替えたとき:どのカードの笛の欄も、履歴(S().rebuild.whistleAdd)に合わせて描き直す
    PKO.on("whistleStock", () => document.querySelectorAll("[data-whistle-dyn]").forEach(d => { if (d._wr) d._wr(); }));
    updateInfo(); render();
    // 時間帯が変わったときだけ描き直す(開いている折りたたみを勝手に閉じないため)
    let lastBlock = PKO.locateNow(new Date(), S().cond).block;
    setInterval(() => {
      const b = PKO.locateNow(new Date(), S().cond).block;
      if (b !== lastBlock && planView.manual === null && S().result) { lastBlock = b; render(); PKO.emit("clockBlock"); }
    }, 60 * 1000);
    // 開いたまま月曜4:00をまたいだら、前の週の「〇回分を元に戻す」を笛カードから消す(在庫の履歴は週が違えば無効なので、描き直すだけ)
    let lastWeek = PKO.weekKey(PKO.weekStartOf(new Date()));
    setInterval(() => {
      const wk = PKO.weekKey(PKO.weekStartOf(new Date()));
      if (wk !== lastWeek) { lastWeek = wk; PKO.emit("whistleStock"); }
    }, 60 * 1000);
  };
})();

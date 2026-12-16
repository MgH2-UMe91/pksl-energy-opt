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
          <div class="extra-chips">${exList.map(([n, c, w]) => `<span class="extra-chip${w ? " is-warn" : ""}" title="${esc(n)}${w ? "（後の料理でも使用・その分は残しています）" : ""}">${PKO.ingEmoji(n)}<b>×${fmt(c)}</b>${w ? '<span class="ex-w">⚠</span>' : ""}</span>`).join("")}</div>
          ${hasWarn ? '<p class="note" style="margin:5px 0 0;">※⚠は後の料理でも使う食材です(その料理に要る分は残してあります)。</p>' : ""}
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
    if (!data) return `<div class="panel train-card">${head}<p class="note">「時刻」で育成チームの同期があります。この結果には、その見込みがありません。「最適化する」を押し直してください。</p></div>`;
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

  function whistleCard(r) {
    const w = r && r.whistle;
    if (!w || !Array.isArray(w.members) || !w.members.length) return "";
    const title = w.members.length === 5 ? "笛ならこの5匹" : `笛ならこの${w.members.length}匹`;
    const fieldPct = Math.round((w.field || 0) * 100);
    const rows = w.members.map(m => {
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
    const ingBox = Array.isArray(w.ings) && w.ings.length
      ? `<div class="whistle-ings-box">
          <div class="whistle-ings-head"><b>集まる食材（種類ごと）</b><span class="note">島ボ+${fieldPct}%込み · 基礎値</span></div>
          <div class="extra-chips">${w.ings.map(it => `<span class="extra-chip" title="${esc(it.name)} (${fmt(it.energy)})" aria-label="${esc(it.name)} ${fmt(it.count)}個">${PKO.ingEmoji(it.name)}<b>×${fmt(it.count)}</b></span>`).join("")}</div>
        </div>`
      : `<div class="whistle-ings-box"><div class="whistle-ings-head"><b>集まる食材（種類ごと）</b><span class="note">0個（きのみのみ）</span></div></div>`;
    return `<details class="panel whistle-card">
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
        <p class="note whistle-sub withinfo">おてつだいホイッスル（3時間分）の期待値が最大<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="whistleInfo">i</button></p>
        <div class="infotip hidden" id="whistleInfo" role="note"><ul class="whistle-info-list"><li>チェック入り候補(${fmt(w.candCount || w.members.length)}匹)から算出</li><li>げんき最大(×0.45)</li><li>メインスキルの発動なし</li><li>いいキャンプチケット・イベントの効果なし</li><li>${w.favMult > 2 ? `EXのきのみエナジー(好物×${w.favMult})は反映。おてつだい時間などのEXの効果はなし` : "EXのおてつだい時間などの効果はなし"}</li><li>1匹ごとに3時間分の期待個数を四捨五入して計算</li></ul></div>
        <div class="whistle-summary">
          <span class="pill whistle-pill-berry">きのみ <b>${fmt(w.berryE)}</b> <small>(${fmt(w.berryCount)}個)</small></span>
          <span class="pill whistle-pill-ing">食材 <b>${fmt(w.ingE)}</b></span>
          ${w.oteboCount > 0 ? `<span class="pill pill-accent">おてぼ ×${w.oteboCount}</span>` : ""}
        </div>
        <ul class="whistle-list">${rows}</ul>
        ${ingBox}
      </div>
    </details>`;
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

  function render() {
    const host = $("resultHost"), saved = S().result;
    if (!saved || !saved.result) { host.innerHTML = `<div class="panel"><p class="note">まだ結果がありません。BOXにポケモンを登録して「最適化する」を押してください。</p></div>`; return; }
    renderView(host, saved.result, planView, render);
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
    if (stockStale) staleReasons.push("備蓄");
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
    const heroSummary = `<div class="panel hero-summary">
      <div class="hero-top">
        <div>
          <div class="note hero-label-row" style="margin:0;"><span>${view ? `残りの予想エナジー(${PKO.DAY_NAMES[Math.floor(view.startMeal / 3)]}曜の${PKO.MEAL_NAMES[view.startMeal % 3]}ごはんから)` : "週間予想エナジー"}</span>${efPill}</div>
          <div class="hero-num">${fmt(r.total)}</div>
        </div>
        <div class="hero-gain">
          <span class="pill pill-gain">5体固定比 ${r.gain >= 0 ? "+" : ""}${r.gain.toFixed(1)}%</span>
          <div class="note" style="text-align:right;">固定最良 ${fmt(r.baseTotal)}</div>
        </div>
      </div>
      <div class="stack-bar" aria-label="エナジー内訳">${segs.map(s => `<div class="${s.cls}" style="width:${(s.val / bTot * 100).toFixed(1)}%"></div>`).join("")}</div>
      <div class="stack-legend">${segs.map(s => `<div class="leg-item"><span class="leg-dot ${s.cls}"></span><span>${s.label}</span><b>${fmt(s.val)}</b></div>`).join("")}</div>
      ${r.baselineSched ? `<p class="note" style="margin:8px 0 0;">5体固定の最良編成: ${r.baselineSched.map(i => nameOf(r, i)).join("、")}</p>` : ""}
    </div>`;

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
      // 立て直し結果(view あり)では上の「予定と見比べる」カードに合計と内訳バーを統合しているため heroSummary を重複表示しない
      bodyHtml = `${view ? "" : heroSummary}${nowCard(r, loc)}${trainSwapCard(r)}${whistleCard(r)}${warnHtml}`;
    } else {
      bodyHtml = `${dayBar}<div class="sched-list">${dayBlocks}</div>${ganttHtml(r)}${weeklyRecipesCard(r)}`;
    }

    host.innerHTML = `${stale}${subTabs}${bodyHtml}<p class="note">計算日時 ${new Date(r.at).toLocaleString("ja-JP")} ・ 計算の版 ${esc(r.engine)}${ef ? ` ・ ${esc(ef.name)}` : ""}</p>${old}`;
    const pick = host.querySelector(".now-pick");
    if (pick) pick.addEventListener("change", ev => { vs.manual = ev.target.value === "" ? null : Number(ev.target.value); again(); });
    host.querySelectorAll("[data-step-blk]").forEach(b => b.addEventListener("click", () => { vs.manual = Number(b.dataset.stepBlk); again(); }));
    host.querySelectorAll("[data-rsub]").forEach(b => b.addEventListener("click", () => { vs.sub = b.dataset.rsub; again(); }));
    host.querySelectorAll("[data-pick-day]").forEach(b => b.addEventListener("click", () => { vs.day = Number(b.dataset.pickDay); again(); }));
    host.querySelectorAll("[data-open-work]").forEach(el => {
      el.addEventListener("click", ev => {
        ev.stopPropagation();
        openWorkDialog(r, Number(el.dataset.openWork));
      });
    });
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
    updateInfo(); render();
    // 時間帯が変わったときだけ描き直す(開いている折りたたみを勝手に閉じないため)
    let lastBlock = PKO.locateNow(new Date(), S().cond).block;
    setInterval(() => {
      const b = PKO.locateNow(new Date(), S().cond).block;
      if (b !== lastBlock && planView.manual === null && S().result) { lastBlock = b; render(); PKO.emit("clockBlock"); }
    }, 60 * 1000);
  };
})();

/* 条件画面(元ツールの「① 条件」「③ 最適化」の設定+起床時刻+候補の上限) */
(function () {
  "use strict";
  const PKO = window.PKO, S = () => PKO.state, $ = id => document.getElementById(id), esc = s => PKS.esc(s);
  const opt = (v, l, sel) => `<option value="${esc(v)}"${String(v) === String(sel) ? " selected" : ""}>${esc(l)}</option>`;

  // 数の欄の範囲 [最小, 最大, 整数にする]
  const NUM_RANGE = { pot: [15, Infinity, true], field: [0, Infinity, false], e0: [0, 150, false], carryBoost: [0, Infinity, false], carryPot: [0, Infinity, true], carryCC: [0, 100, false], carryZone: [0, 24, false], stock: [0, PKO.STOCK_MAX, true] };
  let activeDay = 0;   // 「曜日ごと」のときに表示中の曜日(月=0〜日=6)
  let copyMsg = "";    // 「この日を全曜日にコピー」を押したあとの一言
  let activeSub = "basic";   // 条件タブ内のサブタブ(basic / stock / time / recipe)
  let presetMode = null;     // 備蓄パターンの操作欄(null | "rename" | "copy")
  let presetMsg = "";        // 備蓄パターン操作後のメッセージ
  let carryIngsOpen = false; // 2食目以降のおてブ回収食材の内訳表示フラグ

  function applySubTab() {
    document.querySelectorAll("#condSubTabs .csub-btn").forEach(b => {
      const on = b.dataset.csub === activeSub;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    const rPane = $("condRecipePane");
    if (rPane) rPane.classList.toggle("hidden", activeSub !== "recipe");
    const host = $("condHost");
    if (host) {
      host.classList.toggle("hidden", activeSub === "recipe");
      host.querySelectorAll("[data-csec]").forEach(el => {
        el.classList.toggle("hidden", el.dataset.csec !== activeSub);
      });
    }
  }
  PKO.showCondSub = function (sub) {
    if (!["basic", "stock", "time", "recipe"].includes(sub)) return;
    activeSub = sub;
    applySubTab();
  };
  function numField(k, label, attrs, note) {
    return `<label class="field"><span>${label}</span><input type="number" data-k="${k}" value="${esc(S().cond[k] ?? "")}" ${attrs || ""} inputmode="decimal">${note ? `<span class="note">${note}</span>` : ""}</label>`;
  }
  function selField(k, label, options) {
    return `<label class="field"><span>${label}</span><select data-k="${k}">${options.map(([v, l]) => opt(v, l, S().cond[k])).join("")}</select></label>`;
  }

  // 表示中のタブ(「毎日同じ」または曜日 0〜6)の1日分の時刻(dayTimes の形。「毎日同じ」は写し)
  function currentDay(c) {
    return c.wake.mode === "perDay" ? c.dayTimes[activeDay] : PKO.sameDayOf(c);
  }
  // 表示中のタブの1日分を書き換える(「毎日同じ」なら、条件の「毎日同じ」の項目に書き戻す)
  function editDay(c, fn) {
    if (c.wake.mode === "perDay") {
      const day = c.dayTimes[activeDay];
      fn(day);
      c.wake.days[activeDay] = day.wake;
      return;
    }
    const day = PKO.sameDayOf(c);
    fn(day);
    c.wake.same = day.wake; c.meals = day.meals; c.swaps = day.swaps; c.bed = day.bed;
    const [ni, na] = day.sync;
    Object.assign(c, { nightSyncOn: ni.on, nightSyncAt: ni.at, nightSyncScore: ni.score, nightSyncTeam: ni.team, napSyncOn: na.on, napSyncAt: na.at, napSyncScore: na.score, napSyncTeam: na.team });
  }
  // 表示中のタブの段取り(js/settings.js の PKO.weekPlanOf の1日分)。「毎日同じ」は月曜の分(7日とも同じ)
  const planDay = c => { const p = PKO.weekPlanOf(c); return { p, t: p.days[c.wake.mode === "perDay" ? activeDay : 0] }; };
  // 夜の睡眠の同期は翌日の起床から数える。翌日の起床時刻(分)
  const nextWakeMin = c => PKO.clockMin(c.wake.mode === "perDay" ? c.dayTimes[(activeDay + 1) % 7].wake : c.wake.same) ?? 420;
  const hm = m => PKO.clockStr(m).replace(/^0/, "");

  // 食材の画面の読み取り(js/ui/scan.js の #scanBagHost)を、備蓄の欄の中に置く。描き直す前にいったん外へ出して、消えないようにする
  function parkBag() { const b = $("scanBagHost"); if (b) $("condHost").before(b); }
  function placeBag() { const b = $("scanBagHost"), slot = $("bagSlot"); if (b && slot) slot.appendChild(b); }

  // 描き直しでスクロールの位置とキーボードのフォーカスが飛ばないよう、描く前に覚えて、描いたあとに戻す
  function focusSelector(el) {
    if (!el || el === document.body) return "";
    if (el.id) return `#${el.id}`;
    for (const a of ["data-stock-preset", "data-sp-copy-to", "data-stock", "data-k", "data-time-tab"]) {
      if (el.hasAttribute && el.hasAttribute(a)) return `[${a}="${el.getAttribute(a)}"]`;
    }
    return "";
  }
  function render() {
    const host = $("condHost");
    const scrolls = [];
    for (let n = host; n && n !== document.documentElement; n = n.parentElement) if (n.scrollTop || n.scrollLeft) scrolls.push([n, n.scrollTop, n.scrollLeft]);
    const wx = window.scrollX, wy = window.scrollY;
    const ae = document.activeElement;
    const sel = host && ae && host.contains(ae) ? focusSelector(ae) : "";
    renderInner();
    // 指で操作する端末では、選択欄にフォーカスを戻さない(iPhone は、選び終えた直後に選択リストがもう一度開くため)
    const touch = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
    if (sel && !(touch && ae.tagName === "SELECT")) { const el = host.querySelector(sel); if (el && typeof el.focus === "function") el.focus({ preventScroll: true }); }
    for (const [n, t, l] of scrolls) { n.scrollTop = t; n.scrollLeft = l; }
    if (window.scrollX !== wx || window.scrollY !== wy) window.scrollTo(wx, wy);
  }
  function renderInner() {
    parkBag();
    const c = S().cond;
    // EXの選択欄の初期値は元ツールと同じ TYPE_NAMES[0..2]
    if (!c.main) c.main = TYPE_NAMES[0];
    if (!c.sub1) c.sub1 = TYPE_NAMES[1];
    if (!c.sub2) c.sub2 = TYPE_NAMES[2];
    const types = TYPE_NAMES.map(t => [t, t]);
    const isEx = PKO.isExMode(c.mode);
    const ev = c.events;
    $("condHost").innerHTML = `
    <div class="panel" data-csec="basic">
      <h2 class="withinfo">フィールド${PKO.EX_KARI[c.mode] ? `<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="fieldInfo">i</button>` : ""}</h2>
      ${PKO.EX_KARI[c.mode] ? `<div class="infotip hidden" id="fieldInfo" role="note">${esc(PKO.exKariNote(c.mode))}。</div>` : ""}
      ${selField("mode", "フィールド", PKO.MODES)}
      <div class="${c.mode === "normal" ? "" : "hidden"}"><span class="note">好物のきのみ(3種)</span><div class="favs">${TYPE_NAMES.map(t => `<label class="check"><input type="checkbox" data-fav value="${esc(t)}"${c.favs.includes(t) ? " checked" : ""}>${esc(t)}</label>`).join("")}</div></div>
      <div class="${isEx ? "" : "hidden"}">
        <div class="grid2">
          ${selField("main", "好きなきのみ:メイン", types)}
          ${selField("exBuff", "EXのボーナス", [["berry", "きのみエナジー(2倍→2.4倍)"], ["ing", "食材獲得数+1"], ["skill", "スキル確率×1.25"]])}
          ${selField("sub1", "サブ1", types)}
          ${selField("sub2", "サブ2", types)}
        </div>
      </div>
      <div class="grid2">
        ${numField("field", "フィールドボーナス(%)", 'min="0" step="1"')}
        ${numField("pot", "なべの容量(個)", 'min="15" step="1"')}
        ${numField("e0", "月曜朝のげんき", 'min="0" max="150" step="1"')}
        ${selField("genre", "今週の料理ジャンル", [["", "指定なし(全ジャンル)"]].concat(PKO.GENRES))}
        <div class="field" style="grid-column: 1 / -1;"><span class="withinfo">料理の大成功の基本の確率(%)<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="ccBaseInfo">i</button></span>
          <div class="infotip hidden" id="ccBaseInfo" role="note">通説10%。日曜はこれに+20%で計算します(ウィークエンドボーナス)。</div>
          <input type="number" data-k="ccBase" value="${esc(S().cond.ccBase ?? "")}" min="0" max="10" step="1" inputmode="decimal" aria-label="料理の大成功の基本の確率(%)"></div>
      </div>
      <div class="toggle-group">
        <label class="switch-row"><span>いいキャンプチケットを使う</span><input type="checkbox" class="sw-input" data-bool="camp"${c.camp ? " checked" : ""}><span class="sw-track" aria-hidden="true"></span></label>
        <label class="switch-row"><span>睡眠中も毎分タップ</span><input type="checkbox" class="sw-input" data-bool="sleepTap"${c.sleepTap ? " checked" : ""}><span class="sw-track" aria-hidden="true"></span></label>
      </div>
    </div>

    <div class="panel" data-csec="basic">
      <h2>イベント</h2>
      <label class="switch-row" style="margin-bottom:8px;"><span>イベントの効果を入れる</span><input type="checkbox" class="sw-input" data-evon${ev.on ? " checked" : ""}><span class="sw-track" aria-hidden="true"></span></label>
      <div id="evList">${ev.list.map((e, i) => evRow(e, i)).join("") || '<p class="note">効果はまだありません。</p>'}</div>
      <div class="btnrow">
        <button class="btn small" type="button" id="evAdd">+ 効果を追加</button>
        <select class="ev-preset" id="evPreset" aria-label="イベントプリセット"><option value="">イベントプリセット…</option>${(PKO.EV_PRESETS || []).map(p => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join("")}</select>
      </div>
    </div>

    <div class="panel" data-csec="stock">
      <div class="rlvhead">
        <h2 class="withinfo">持ち越し<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="carryInfo">i</button></h2>
        <button type="button" class="btn small otebu-open-btn" id="btnOpenOtebu">⚡ おてブカウンター</button>
      </div>
      <div class="infotip hidden" id="carryInfo" role="note"><b>きのみゾーン</b>:日曜にためたサイコブレイクを月曜の朝に発動して付く%です(上限24%)。月曜の朝から週の終わりまで、エスパーのきのみに掛けます。発動で入るエナジーは「持ち越しエナジー」に入れます。</div>
      <div class="grid2">
        ${numField("carryBoost", "持ち越しエナジー", 'min="0" step="1"')}
        ${numField("carryPot", "持ち越し:なべ拡張(個)", 'min="0" step="1"')}
        ${numField("carryCC", "持ち越し:大成功率アップ(%)", 'min="0" max="100" step="1"')}
        ${numField("carryZone", "持ち越し:きのみゾーン(%)", 'min="0" max="24" step="0.2"')}
      </div>
      ${carryIngsBannerHtml(c)}
    </div>

    <div class="panel" data-csec="stock">
      <div class="rlvhead"><h2 class="withinfo">週末備蓄<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="bagInfo">i</button></h2>
        <label class="iconbtn rlvadd" title="食材の画面のスクショを読む"><input type="file" id="bagFile" accept="image/*" multiple class="visually-hidden" aria-label="食材の画面のスクショから備蓄を読む"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg><span>食材画面を読む</span></label></div>
      <div class="infotip hidden" id="bagInfo" role="note">バッグ → 食材 の画面のスクショを選びます(上とスクロール後の2枚など)。食材名でまとめ、写っていない食材は0個とします。読み取った個数は、確認の画面で直してから「手動」の個数に入れられます。</div>
      ${selField("stockInput", "備蓄の入れ方", [["auto", "自動(総数だけ入れて、組み合わせはツールが提案)"], ["manual", "手動(食材ごとに個数を入れる)"]])}
      <div id="bagSlot"></div>
      <div class="${c.stockInput === "manual" ? "hidden" : ""}">
        ${numField("stock", "週末備蓄の総数(個)", `min="0" max="${PKO.STOCK_MAX}" step="1"`)}
        ${selField("stockMode", "備蓄の使い方", [["all", "すべての食材を対象(すきま食材にも使う)"], ["recipe", "作る料理のレシピ食材だけを対象"]])}
      </div>
      <div class="${c.stockInput === "manual" ? "" : "hidden"}">
        ${stockPresetsHtml()}
        <div class="grid2">${ING_NAMES.map(n => `<label class="field"><span>${esc(n)}</span><input type="number" min="0" step="1" data-stock="${esc(n)}" value="${esc(S().stock[n] ?? "")}" inputmode="numeric"></label>`).join("")}</div>
        <p class="note" id="stockTotal"></p>
      </div>
    </div>

    <div class="panel" id="timePanel" data-csec="time">
      <h2>スケジュール</h2>
      <label class="switch-row"><span>曜日ごとに設定する</span><input type="checkbox" class="sw-input" data-time-mode${c.wake.mode === "perDay" ? " checked" : ""}><span class="sw-track" aria-hidden="true"></span></label>
      <div class="time-tabs" role="tablist" aria-label="スケジュールを設定する曜日">
        <button type="button" class="time-tab is-same${c.wake.mode !== "perDay" ? " active" : ""}" role="tab" aria-selected="${c.wake.mode !== "perDay"}" data-time-tab="same">毎日同じ</button>
        ${PKO.DAY_NAMES.map((d, i) => `<button type="button" class="time-tab${c.wake.mode === "perDay" && activeDay === i ? " active" : ""}" role="tab" aria-selected="${c.wake.mode === "perDay" && activeDay === i}" data-time-tab="${i}"${c.wake.mode !== "perDay" ? " disabled" : ""}>${d}</button>`).join("")}
      </div>
      ${timeTabBody(c)}
    </div>

    <div class="panel" data-csec="basic">
      <h2 class="withinfo">探索<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="searchInfo">i</button></h2>
      <div class="infotip hidden" id="searchInfo" role="note">
        <p><b>候補の上限</b>:<b>100匹ほどに絞ると精度が上がります</b>(上限200匹)。BOXで候補にした個体から、この数まで計算します。</p>
        <p><b>計算の速さ</b>:右上の「計算」から選べます。</p>
        <p><b>育成チームへの入れ替え</b>:「スケジュール」の睡眠の同期で、回復するチームを「育成チーム」にします。</p>
      </div>
      ${numField("candLimit", "候補の上限(匹)", 'min="5" max="200" step="1"')}
    </div>`;
    updateStockTotal();
    updateSync();
    placeBag();
    applySubTab();
  }

  // 「時刻」カードのタブの中身(上から: その日の段取り → 起床 → ごはん3回 → 編成替え3回 → 就寝 → 睡眠の同期)
  function timeTabBody(c) {
    const isPerDay = c.wake.mode === "perDay", cur = currentDay(c), { t } = planDay(c);
    const dayBar = isPerDay ? `<div class="time-daybar">
      <span class="time-daylabel">${PKO.DAY_NAMES[activeDay]}曜日の時刻</span>
      <button type="button" class="btn small" id="copyDayTimes">この日を全曜日にコピー</button>
    </div>${copyMsg ? `<p class="msg ok" id="copyDayMsg">${esc(copyMsg)}</p>` : ""}` : "";
    // 編成替え:既定の並び(null)なら、起床・中間・就寝の時刻を見せる
    const swapVals = cur.swaps || t.swapT.map(h => PKO.clockStr(t.wakeMin + h * 60));
    // 睡眠の同期は、その日に寝始めた順(昼寝をした日は 昼寝=1回目・夜の睡眠=2回目、昼寝なしなら夜の睡眠=1回目)
    const napOn = cur.sync[1].on;
    const rows = napOn ? [[1, "同期1回目(昼寝)"], [0, "同期2回目(夜の睡眠)"]] : [[0, "同期1回目(夜の睡眠)"], [1, "同期2回目(昼寝)"]];
    return `${dayBar}
      <div class="day-plan-wrap"><div class="time-sec">${isPerDay ? `${PKO.DAY_NAMES[activeDay]}曜の段取り` : "毎日の段取り"}</div><ol class="day-plan" id="dayPlan"></ol><p class="note" id="timeInfo"></p></div>
      <label class="field"><span>起床時刻</span><input type="time" data-tf="wake" value="${esc(cur.wake)}"></label>
      <div class="time-sec">ごはん(3回)</div>
      <div class="grid3">${PKO.MEAL_NAMES.map((n, k) => `<label class="field"><span>${n}ごはん</span><input type="time" data-tf="meal:${k}" value="${esc(cur.meals[k])}"></label>`).join("")}</div>
      <div class="time-sec">編成替え(3回)<span class="note">${cur.swaps ? `<button type="button" class="linkbtn" id="swapAuto">既定に戻す</button>` : "既定: 起床・起床と就寝の中間・就寝(起床・就寝についてきます)"}</span></div>
      <div class="grid3">${["1回目", "2回目", "3回目"].map((n, k) => `<label class="field"><span>${n}</span><input type="time" data-tf="swap:${k}" value="${esc(swapVals[k])}"></label>`).join("")}</div>
      <label class="field"><span>就寝時刻</span><input type="time" data-tf="bed" value="${esc(cur.bed)}"></label>
      <h3 class="withinfo">睡眠の同期<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="syncInfo">i</button></h3>
      <div class="infotip hidden" id="syncInfo" role="note">
        <p><b>1回目・2回目</b>:その日に寝始めた順です(ゲームの1日は朝4時区切り。睡眠は寝始めた日に入ります)。夜の睡眠は、翌日の朝などに同期する時刻を入れます。</p>
        <p><b>夜の編成</b>:同期した時刻に場にいる編成(ふつうは夜に置いておいた編成)が、睡眠スコアの分だけ元気を回復します(性格とげんき回復ボーナスの補正つき)。編成を替える時刻と同じなら、替える前の編成が回復します。</p>
        <p><b>育成チーム</b>:育成チームに替えて同期します(入れている時間は点とみなします)。夜の編成は回復せず、同期の直前(朝ごはんとためたスキルの後)に夜の編成の5匹全員が元気100以上になる編成を探します。</p>
        <p><b>2回目</b>:睡眠スコアは1日の合計100までなので、2回目は「100 − 1回目」までになります。スコア18(1時間30分)未満の昼寝では回復しません。</p>
        <p><b>ボックスの子</b>:同期のたびに睡眠スコアの5%回復します(性格の補正あり、上限100、げんき回復ボーナスは効きません)。</p>
        <p><b>月曜の朝</b>:日曜の夜の睡眠の回復は、週の初めの元気に入っているものとします。</p>
      </div>
      ${rows.map(([idx, label]) => syncRow(c, idx, label, cur)).join("")}
      <p class="note" id="syncNote" aria-live="polite"></p>`;
  }

  // 睡眠の同期の1組(idx 0 = 夜の睡眠、1 = 昼寝)
  function syncClock(c, cur, idx) {
    const sy = cur.sync[idx];
    return idx === 0 ? PKO.clockStr(nextWakeMin(c) + sy.at * 60) : PKO.clockStr((PKO.clockMin(cur.wake) ?? 420) + sy.at * 60);
  }
  function syncRow(c, idx, label, cur) {
    const sy = cur.sync[idx], clock = syncClock(c, cur, idx), night = idx === 0;
    const toggle = night ? `${label}:回復させる` : (sy.on ? `${label}:回復させる` : "昼寝もした日(同期を2回)");
    return `<div class="sync" data-sync="${idx}">
      <label class="switch-row"><span>${toggle}</span><input type="checkbox" class="sw-input" data-sync-on="${idx}"${sy.on ? " checked" : ""}><span class="sw-track" aria-hidden="true"></span></label>
      <div class="sync-fields${sy.on ? "" : " is-off"}${!night && !sy.on ? " hidden" : ""}">
        <label class="field"><span>同期の時刻${night ? "(翌日)" : ""}</span><input type="time" data-sync-time="${idx}" value="${esc(clock)}"><span class="note" data-sync-round="${idx}">計算では ${night ? "翌 " : ""}${esc(hm(PKO.clockMin(clock)))} として扱います</span></label>
        <label class="field"><span>睡眠スコア</span><input type="number" data-sync-score="${idx}" value="${esc(sy.score)}" min="0" max="100" step="1" inputmode="numeric"></label>
        <label class="field sync-team"><span>回復するチーム</span><select data-sync-team="${idx}">${opt("sleep", "夜の編成", sy.team)}${opt("train", "育成チーム(夜の編成は回復なし)", sy.team)}</select></label>
        ${!night ? `<p class="note sync-low${sy.score < PKO.NAP_MIN_SCORE ? "" : " hidden"}" data-sync-low>1時間30分未満の睡眠は回復しません</p>` : ""}
      </div></div>`;
  }
  function updateSync(syncTimeInputs) {
    const note = $("syncNote");
    if (!note) return;
    const c = S().cond, cur = currentDay(c), { t } = planDay(c);
    for (const idx of [0, 1]) {
      const box = document.querySelector(`#condHost [data-sync="${idx}"]`);
      if (!box) continue;
      const sy = cur.sync[idx], clock = syncClock(c, cur, idx);
      box.querySelector(".sync-fields").classList.toggle("is-off", !sy.on);
      const rEl = box.querySelector(`[data-sync-round="${idx}"]`);
      if (rEl) rEl.textContent = `計算では ${idx === 0 ? "翌 " : ""}${hm(PKO.clockMin(clock))} として扱います`;
      if (syncTimeInputs) { const ti = box.querySelector(`[data-sync-time="${idx}"]`); if (ti) ti.value = clock; }
    }
    // 2回目(昼寝をした日の夜の睡眠)は「100 − 昼寝」まで
    const napEff = cur.sync[1].on && cur.sync[1].score >= PKO.NAP_MIN_SCORE ? cur.sync[1].score : 0;
    const inpN = document.querySelector('#condHost [data-sync-score="0"]');
    if (inpN) inpN.max = String(cur.sync[1].on ? 100 - napEff : 100);
    const lowEl = document.querySelector("#condHost [data-sync-low]");
    if (lowEl) lowEl.classList.toggle("hidden", !(cur.sync[1].score < PKO.NAP_MIN_SCORE));
    const parts = t.syncs.map(s => `同期${s.no}回目(${s.role === "night" ? "夜の睡眠" : "昼寝"})は ${s.score} で計算します${s.team === "train" ? "(育成チーム)" : ""}`);
    note.textContent = (parts.length ? parts.join("。") : "睡眠の同期による回復はなしです") + "。";
    updateDayPlan();
  }

  // その日の段取り(時刻の順)と、時刻の誤り
  function updateDayPlan() {
    const el = $("dayPlan"), info = $("timeInfo");
    if (!el || !info) return;
    const c = S().cond, { p, t } = planDay(c), cur = currentDay(c);
    const items = [];
    const at = (h, k, label, sub) => items.push({ h, k, label, sub });
    at(0, 0, "起床");
    t.swapT.forEach((h, k) => at(h, 2, `編成替え${k + 1}`, t.swapAuto ? "既定" : ""));
    t.mealT.forEach((h, k) => at(h, 3, `${PKO.MEAL_NAMES[k]}ごはん`));
    at(t.awake, 4, "就寝");
    for (const s of t.syncs) {
      const h = s.role === "night" ? t.nextWakeH + s.at : s.at;
      const team = s.team === "train" ? "育成チームに替えて同期(夜の編成は回復なし・直前に元気100以上か判定)" : "夜の編成が回復";
      at(h, 1, `同期${s.no}回目(${s.role === "night" ? "夜の睡眠" : "昼寝"})`, `スコア${s.score}・${team}`);
    }
    items.sort((a, b) => a.h - b.h || a.k - b.k);
    el.innerHTML = items.map(x => {
      const next = x.h >= t.nextWakeH - 1e-9;
      return `<li class="${x.k === 1 ? "is-sync" : ""}"><span class="dp-time">${next ? "翌 " : ""}${hm(t.wakeMin + x.h * 60)}</span><span class="dp-what">${esc(x.label)}${x.sub ? `<small>${esc(x.sub)}</small>` : ""}</span></li>`;
    }).join("");
    if (!t.ok || !p.ok) {
      info.textContent = "⚠ " + (t.ok ? p.error : t.error) + "(直すまで最適化できません)";
      info.style.color = "var(--ng)";
      return;
    }
    info.style.color = "";
    const hh = h => (Math.round(h * 100) / 100).toString();
    info.textContent = `起きている時間は${hh(t.awake)}時間、睡眠は${hh(t.nextWakeH - t.awake)}時間です。` + (c.wake.mode === "perDay" ? "計算は曜日ごとの時刻で行います。" : "");
  }

  function evRow(e, i) {
    const K = PKO.EV_KINDS[e.kind] || PKO.EV_KINDS.dishMult;
    const kinds = Object.entries(PKO.EV_KINDS).map(([k, v]) => opt(k, v.label, e.kind)).join("");
    const targets = [["all", "全員"]].concat(["きのみ", "食材", "スキル"].map(k => ["spec:" + k, "とくいなもの:" + k]), TYPE_NAMES.map(t => ["type:" + t, "タイプ:" + t]));
    return `<div class="panel" style="padding:8px;" data-ev="${i}">
      <select data-evf="kind">${kinds}</select>
      ${K.target ? `<select data-evf="target">${targets.map(([v, l]) => opt(v, l, e.target)).join("")}</select>` : ""}
      ${K.ing ? `<select data-evf="ing">${ING_NAMES.map(n => opt(n, n, e.ing)).join("")}</select>` : ""}
      <div class="btnrow"><input type="number" step="${K.step}" data-evf="value" value="${Number.isFinite(e.value) ? e.value : ""}" style="flex:1;" inputmode="decimal"><button type="button" class="btn small danger" data-evdel>削除</button></div>
    </div>`;
  }
  function newEffect(kind) {
    const K = PKO.EV_KINDS[kind];
    const ingDef = kind === "ingBoost" ? "ひとくちナッツ" : "とくせんリンゴ";
    return { kind, target: K.tdef || "all", value: K.def, ing: K.ing ? (ING_NAMES.includes(ingDef) ? ingDef : ING_NAMES[0]) : "" };
  }

  function carryIngsBannerHtml(c) {
    const ci = c && c.carryIngs ? c.carryIngs : {};
    const total = PKO.carryIngsTotal ? PKO.carryIngsTotal(ci) : 0;
    if (!(total > 0)) return "";
    const list = Object.entries(ci).filter(([, v]) => Number(v) > 0).sort((a, b) => b[1] - a[1]);
    return `<div class="carry-ings-box">
      <div class="carry-ings-head">
        <span class="carry-ings-lbl">🥘 2食目以降のおてブ回収食材：<b>合計 ${total}個</b></span>
        <span class="carry-ings-acts">
          <button type="button" class="btn small" id="btnCarryIngsToggle" aria-expanded="${carryIngsOpen ? "true" : "false"}">${carryIngsOpen ? "閉じる" : "確認"}</button>
          <button type="button" class="btn small danger" id="btnCarryIngsClear">解除</button>
        </span>
      </div>
      ${carryIngsOpen ? `<div class="extra-chips carry-ings-chips">${list.map(([n, v]) => `<span class="extra-chip" title="${esc(n)}">${PKO.ingEmoji(n)} ${esc(n)} <b>×${v}</b></span>`).join("")}</div><p class="note" style="margin:6px 0 0;">月曜朝(1食目)はバッグ在庫のみで作り、月曜昼(2食目)以降からこの食材が使われます（立て直しには適用されません）。</p>` : ""}
    </div>`;
  }

  function stockPresetsHtml() {
    const sp = S().stockPresets;
    if (!sp || !Array.isArray(sp.slots)) return "";
    const active = sp.active, cur = sp.slots[active] || { name: PKO.defaultStockPresetName(0), stock: {} };
    const pills = sp.slots.map((slot, i) => {
      const cnt = i === active ? PKO.stockTotalCount(S().stock) : PKO.stockTotalCount(slot.stock);
      const on = i === active;
      return `<button type="button" class="stock-preset-pill${on ? " is-active" : ""}" data-stock-preset="${i}" aria-pressed="${on ? "true" : "false"}"><span class="sp-name">${esc(slot.name)}</span><span class="sp-cnt" data-sp-cnt="${i}">${cnt}個</span></button>`;
    }).join("");
    let sub = "";
    if (presetMode === "rename") {
      sub = `<div class="stock-preset-sub sp-rename-bar">
        <input type="text" id="spRenameInput" maxlength="20" value="${esc(cur.name)}" placeholder="${esc(PKO.defaultStockPresetName(active))}" aria-label="パターン名">
        <div class="sp-sub-btns">
          <button type="button" class="btn small primary" id="spRenameSave">保存</button>
          <button type="button" class="btn small" id="spSubCancel">やめる</button>
        </div>
      </div>`;
    } else if (presetMode === "copy") {
      sub = `<div class="stock-preset-sub sp-copy-bar">
        <span class="note" style="margin:0;">「${esc(cur.name)}」をコピーする先を選んでください</span>
        <div class="sp-copy-targets">
          ${sp.slots.map((slot, i) => i === active ? "" : `<button type="button" class="btn small" data-sp-copy-to="${i}">${esc(slot.name)}</button>`).join("")}
          <button type="button" class="btn small" id="spSubCancel">やめる</button>
        </div>
      </div>`;
    }
    return `<div class="stock-presets">
      <div class="stock-preset-grid" role="group" aria-label="食材備蓄のパターン切替">${pills}</div>
      <div class="stock-preset-acts">
        <button type="button" class="btn small${presetMode === "rename" ? " is-on" : ""}" id="spRenameToggle">名前変更</button>
        <button type="button" class="btn small${presetMode === "copy" ? " is-on" : ""}" id="spCopyToggle">別パターンへコピー</button>
        <button type="button" class="btn small danger" id="spClear">全0クリア</button>
      </div>
      ${sub}
      ${presetMsg ? `<p class="msg ok" id="spMsg">${esc(presetMsg)}</p>` : ""}
    </div>`;
  }

  function updateStockTotal() {
    const el = $("stockTotal");
    if (!el) return;
    const s = ING_NAMES.reduce((a, n) => a + Math.max(0, Math.floor(Number(S().stock[n]) || 0)), 0);
    el.textContent = `合計 ${s} / ${PKO.STOCK_MAX} 個` + (s > PKO.STOCK_MAX ? "（上限超過・そのまま計算可）" : "");
    el.style.color = s > PKO.STOCK_MAX ? "var(--warn)" : "";
    const sp = S().stockPresets;
    if (sp) {
      const cntEl = document.querySelector(`#condHost [data-sp-cnt="${sp.active}"]`);
      if (cntEl) cntEl.textContent = `${s}個`;
    }
  }

  function onChange(ev) {
    const t = ev.target, c = S().cond;
    let rerender = false;
    if (t.dataset.k) {
      const k = t.dataset.k;
      c[k] = t.type === "number" ? (t.value === "" ? "" : Number(t.value)) : t.value;
      if (k === "mode" && PKO.EX_KARI[c.mode]) [c.main, c.sub1, c.sub2] = PKO.EX_KARI[c.mode].favs;
      if (k === "candLimit") { c[k] = Math.min(PKO.PAPA_MAX, Math.max(5, Math.round(Number(t.value) || 200))); t.value = c[k]; }   // 範囲外の数は、収めた値を欄にも見せる
      if (k === "ccBase" && t.value !== "") { c[k] = Math.min(PKO.CC_BASE_MAX, Math.max(0, Number(t.value) || 0)); t.value = c[k]; }   // 10%までに収め、欄にも見せる
      // 数の欄は、範囲の外の数を入れたら収めた値を欄にも書き戻す(空欄は「既定の値」のまま)。なべの容量はゲームの最小の15
      const R = NUM_RANGE[k];
      if (R && t.value !== "") { const n = Number(t.value); c[k] = Math.min(R[1], Math.max(R[0], R[2] ? Math.round(n) : n)); if (!Number.isFinite(c[k])) c[k] = R[0]; t.value = c[k]; }
      rerender = ["mode", "stockInput"].includes(k);
    } else if (t.dataset.fav !== undefined) {
      c.favs = [...document.querySelectorAll("#condHost [data-fav]:checked")].map(x => x.value);
    } else if (t.dataset.bool) {
      c[t.dataset.bool] = t.checked;
    } else if (t.id === "evPreset") {
      const p = (PKO.EV_PRESETS || []).find(x => x.id === t.value);
      if (!p) return;
      if (c.events.list.length && !confirm(`今のイベント効果(${c.events.list.length}件)を消して、「${p.label}」の内容に置き換えます。よろしいですか?`)) { t.value = ""; return; }
      c.events.on = true;
      c.events.list = p.effects.map(e => Object.assign({}, e));
      rerender = true;
    } else if (t.dataset.evon !== undefined) {
      c.events.on = t.checked;
    } else if (t.dataset.evf) {
      const i = Number(t.closest("[data-ev]").dataset.ev), f = t.dataset.evf;
      if (f === "kind") { c.events.list[i] = newEffect(t.value); rerender = true; }
      else if (f === "value") {
        // 倍の種類は0より大きく、足す種類は0以上に収め、欄にも見せる(空欄は0のまま扱われる)
        const K = PKO.EV_KINDS[c.events.list[i].kind] || {}, mult = /×倍/.test(K.label || "");
        let n = Number(t.value);
        if (t.value !== "" && Number.isFinite(n)) { n = Math.max(mult ? K.step : 0, n); t.value = n; }
        c.events.list[i].value = n;
      } else c.events.list[i][f] = t.value;
    } else if (t.dataset.timeMode !== undefined) {
      c.wake.mode = t.checked ? "perDay" : "same";
      copyMsg = "";
      if (t.checked) toPerDay(c);
      rerender = true;
    } else if (t.dataset.tf) {
      if (PKO.clockMin(t.value) == null) return;
      copyMsg = "";
      const f = t.dataset.tf;
      if (f === "wake") editDay(c, d => { d.wake = t.value; });
      else if (f === "bed") editDay(c, d => { d.bed = t.value; });
      else if (f.startsWith("meal:")) editDay(c, d => { d.meals[Number(f.slice(5))] = t.value; });
      else if (f.startsWith("swap:")) {
        // 編成替えを1つ変えたら、3つとも入れた時刻にする(既定の並びだったときは、見えていた時刻を残す)
        const vals = [0, 1, 2].map(k => document.querySelector(`#condHost [data-tf="swap:${k}"]`).value);
        vals[Number(f.slice(5))] = t.value;
        editDay(c, d => { d.swaps = vals.every(v => PKO.clockMin(v) != null) ? vals : d.swaps; });
        rerender = !!(currentDay(c).swaps);   // 「既定に戻す」を出す
      }
      if (f === "wake" || f === "bed") rerender = true;   // 既定の編成替え・夜の睡眠の同期の時刻が動く
      else updateSync();
    } else if (t.dataset.syncOn !== undefined) {
      const idx = Number(t.dataset.syncOn);
      copyMsg = "";
      editDay(c, d => {
        d.sync[idx].on = t.checked;
        // 昼寝をした日:夜の睡眠は2回目になり、スコアは「100 − 昼寝」を入れる(上限も同じ)
        if (idx === 1 && t.checked && d.sync[0].on) d.sync[0].score = Math.max(0, 100 - (d.sync[1].score >= PKO.NAP_MIN_SCORE ? d.sync[1].score : 0));
      });
      rerender = true;   // 1回目・2回目の並びが変わる
    } else if (t.dataset.syncTeam !== undefined) {
      const idx = Number(t.dataset.syncTeam);
      copyMsg = "";
      editDay(c, d => { d.sync[idx].team = t.value === "train" ? "train" : "sleep"; });
      updateSync();
    } else if (t.dataset.syncTime !== undefined) {
      const m = PKO.clockMin(t.value);
      if (m == null) return;
      const idx = Number(t.dataset.syncTime), cur = currentDay(c);
      // 夜の睡眠は翌日の起床から、昼寝はその日の起床から数える(0.5時間刻み)
      const base = idx === 0 ? nextWakeMin(c) : (PKO.clockMin(cur.wake) ?? 420);
      let rounded = Math.round((((m - base) % 1440) + 1440) % 1440 / 60 * 2) / 2;
      if (rounded >= 24) rounded = 0;
      if (idx === 1 && rounded < 0.5) rounded = 0.5;
      copyMsg = "";
      editDay(c, d => { d.sync[idx].at = rounded; });
      updateSync(true);
    } else if (t.dataset.syncScore !== undefined) {
      const idx = Number(t.dataset.syncScore), cur = currentDay(c);
      copyMsg = "";
      let n = Math.round(Number(t.value));
      if (t.value === "" || !Number.isFinite(n)) n = 0;
      n = Math.min(100, Math.max(0, n));
      const napOn = cur.sync[1].on, napEff = s => s >= PKO.NAP_MIN_SCORE ? s : 0;
      if (idx === 1) {
        // 昼寝(1回目)を変えたら、夜の睡眠(2回目)に「100 − 昼寝」を入れる
        editDay(c, d => { d.sync[1].score = n; if (d.sync[0].on) d.sync[0].score = 100 - napEff(n); });
        const inpN = document.querySelector('#condHost [data-sync-score="0"]');
        if (inpN && cur.sync[0].on) inpN.value = 100 - napEff(n);
      } else {
        if (napOn) n = Math.min(n, 100 - napEff(cur.sync[1].score));   // 2回目は「100 − 1回目」まで
        editDay(c, d => { d.sync[0].score = n; });
      }
      t.value = n;
      updateSync();
    } else if (t.dataset.stock) {
      S().stock[t.dataset.stock] = t.value === "" ? "" : Math.max(0, Math.floor(Number(t.value) || 0));
      PKO.saveStock(); updateStockTotal(); return;
    } else return;
    PKO.saveCond();
    if (rerender) render();
  }
  // 「曜日ごと」に切り替えたとき:曜日ごとの時刻をまだ分けていなければ(7日とも同じなら)、「毎日同じ」の値を7日に写す
  function toPerDay(c) {
    const key = d => JSON.stringify(d);
    if (c.dayTimes.every(d => key(d) === key(c.dayTimes[0]))) {
      for (let i = 0; i < 7; i++) { c.dayTimes[i] = PKO.sameDayOf(c); c.wake.days[i] = c.wake.same; }
      copyMsg = "「毎日同じ」の時刻を7日に写しました";
    }
  }
  function onClick(ev) {
    const c = S().cond;
    if (ev.target.closest("#btnOpenOtebu")) {
      if (PKO.openOtebuDialog) PKO.openOtebuDialog();
      return;
    }
    if (ev.target.id === "btnCarryIngsToggle") {
      carryIngsOpen = !carryIngsOpen;
      render();
      return;
    }
    if (ev.target.id === "btnCarryIngsClear") {
      c.carryIngs = {};
      carryIngsOpen = false;
      PKO.saveCond();
      render();
      return;
    }
    const spBtn = ev.target.closest("[data-stock-preset]");
    if (spBtn) {
      const idx = Number(spBtn.dataset.stockPreset);
      presetMode = null; presetMsg = "";
      PKO.selectStockPreset(idx);
      render();
      return;
    }
    if (ev.target.id === "spRenameToggle") {
      presetMode = presetMode === "rename" ? null : "rename";
      presetMsg = "";
      render();
      const inp = $("spRenameInput");
      if (inp) { inp.focus(); inp.select(); }
      return;
    }
    if (ev.target.id === "spRenameSave") {
      const inp = $("spRenameInput");
      if (inp && S().stockPresets) {
        const nm = PKO.renameStockPreset(S().stockPresets.active, inp.value);
        presetMode = null;
        presetMsg = `パターン名を「${nm}」に変更しました`;
        render();
      }
      return;
    }
    if (ev.target.id === "spCopyToggle") {
      presetMode = presetMode === "copy" ? null : "copy";
      presetMsg = "";
      render();
      return;
    }
    const copyTo = ev.target.closest("[data-sp-copy-to]");
    if (copyTo && S().stockPresets) {
      const from = S().stockPresets.active, to = Number(copyTo.dataset.spCopyTo);
      const dst = S().stockPresets.slots[to];
      const dstCnt = dst ? PKO.stockTotalCount(dst.stock) : 0;
      if (dstCnt > 0 && !confirm(`「${dst.name}」(合計${dstCnt}個)を上書きコピーします。よろしいですか?`)) return;
      PKO.copyStockPreset(from, to);
      if (PKO.otebuPatternCopied) PKO.otebuPatternCopied(from, to);   // おてブの分を合算保存した記録も写す
      presetMode = null;
      presetMsg = `「${dst.name}」へコピーしました`;
      render();
      return;
    }
    if (ev.target.id === "spSubCancel") {
      presetMode = null;
      render();
      return;
    }
    if (ev.target.id === "spClear" && S().stockPresets) {
      const idx = S().stockPresets.active, cur = S().stockPresets.slots[idx];
      const cnt = PKO.stockTotalCount(S().stock);
      if (cnt > 0 && !confirm(`「${cur.name}」の備蓄(合計${cnt}個)をすべて0にクリアします。よろしいですか?`)) return;
      PKO.clearStockPreset(idx);
      presetMode = null;
      presetMsg = `「${cur.name}」をすべて0にクリアしました`;
      render();
      return;
    }
    const tabBtn = ev.target.closest("[data-time-tab]");
    if (tabBtn && !tabBtn.disabled) {
      const val = tabBtn.dataset.timeTab;
      copyMsg = "";
      if (val === "same") {
        if (c.wake.mode !== "same") { c.wake.mode = "same"; PKO.saveCond(); render(); }
      } else {
        activeDay = Number(val);
        render();
      }
      return;
    }
    if (ev.target.id === "swapAuto") {
      editDay(c, d => { d.swaps = null; });
      copyMsg = "";
      PKO.saveCond(); render();
      return;
    }
    if (ev.target.id === "copyDayTimes") {
      const src = c.dayTimes[activeDay];
      for (let i = 0; i < 7; i++) {
        c.dayTimes[i] = PKO.copyDay(src);
        c.wake.days[i] = src.wake;
      }
      copyMsg = `${PKO.DAY_NAMES[activeDay]}曜日の設定を全曜日にコピーしました`;
      PKO.saveCond();
      render();
      return;
    }
    if (ev.target.id === "evAdd") { c.events.list.push(newEffect("dishMult")); PKO.saveCond(); render(); }
    else if (ev.target.closest("[data-evdel]")) { c.events.list.splice(Number(ev.target.closest("[data-ev]").dataset.ev), 1); PKO.saveCond(); render(); }
  }

  PKO.initConditions = function () {
    $("condHost").addEventListener("change", onChange);
    $("condHost").addEventListener("click", onClick);
    $("condHost").addEventListener("keydown", ev => {
      if (ev.key === "Enter" && ev.target && ev.target.id === "spRenameInput") {
        ev.preventDefault();
        const btn = $("spRenameSave");
        if (btn) btn.click();
      }
    });
    const subTabs = $("condSubTabs");
    if (subTabs) subTabs.addEventListener("click", ev => {
      const b = ev.target.closest("[data-csub]");
      if (b) PKO.showCondSub(b.dataset.csub);
    });
    PKO.on("condRerender", render);
    render();
  };
})();

/* 条件画面(元ツールの「① 条件」「③ 最適化」の設定+起床時刻+候補の上限) */
(function () {
  "use strict";
  const PKO = window.PKO, S = () => PKO.state, $ = id => document.getElementById(id), esc = s => PKS.esc(s);
  const opt = (v, l, sel) => `<option value="${esc(v)}"${String(v) === String(sel) ? " selected" : ""}>${esc(l)}</option>`;

  // 数の欄の範囲 [最小, 最大, 整数にする]
  const NUM_RANGE = { pot: [15, Infinity, true], field: [0, Infinity, false], e0: [0, 150, false], carryBoost: [0, Infinity, false], carryPot: [0, Infinity, true], carryCC: [0, 100, false], nightSyncScore: [0, 100, true], napSyncScore: [0, 100, true] };
  function numField(k, label, attrs, note) {
    return `<label class="field"><span>${label}</span><input type="number" data-k="${k}" value="${esc(S().cond[k] ?? "")}" ${attrs || ""} inputmode="decimal">${note ? `<span class="note">${note}</span>` : ""}</label>`;
  }
  function selField(k, label, options) {
    return `<label class="field"><span>${label}</span><select data-k="${k}">${options.map(([v, l]) => opt(v, l, S().cond[k])).join("")}</select></label>`;
  }

  // 食材の画面の読み取り(js/ui/scan.js の #scanBagHost)を、備蓄の欄の中に置く。描き直す前にいったん外へ出して、消えないようにする
  function parkBag() { const b = $("scanBagHost"); if (b) $("condHost").before(b); }
  function placeBag() { const b = $("scanBagHost"), slot = $("bagSlot"); if (b && slot) slot.appendChild(b); }

  function render() {
    parkBag();
    const c = S().cond;
    // EXの選択欄の初期値は元ツールと同じ TYPE_NAMES[0..2]
    if (!c.main) c.main = TYPE_NAMES[0];
    if (!c.sub1) c.sub1 = TYPE_NAMES[1];
    if (!c.sub2) c.sub2 = TYPE_NAMES[2];
    const types = TYPE_NAMES.map(t => [t, t]);
    const isEx = c.mode === "wakakusa" || c.mode === "cyan";
    const ev = c.events;
    $("condHost").innerHTML = `
    <div class="panel">
      <h2>フィールド</h2>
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

    <div class="panel">
      <div class="rlvhead"><h2 class="withinfo">週末備蓄・持ち越し<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="bagInfo">i</button></h2>
        <label class="iconbtn rlvadd" title="食材の画面のスクショを読む"><input type="file" id="bagFile" accept="image/*" multiple class="visually-hidden" aria-label="食材の画面のスクショから備蓄を読む"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg><span>食材画面を読む</span></label></div>
      <div class="infotip hidden" id="bagInfo" role="note">バッグ → 食材 の画面のスクショを選びます(上とスクロール後の2枚など)。食材名でまとめ、写っていない食材は0個とします。読み取った個数は、確認の画面で直してから「手動」の個数に入れられます。</div>
      ${selField("stockInput", "備蓄の入れ方", [["auto", "自動(総数だけ入れて、組み合わせはツールが提案)"], ["manual", "手動(食材ごとに個数を入れる)"]])}
      <div id="bagSlot"></div>
      <div class="${c.stockInput === "manual" ? "hidden" : ""}">
        ${numField("stock", "週末備蓄の総数(個)", 'min="0" step="1"')}
        ${selField("stockMode", "備蓄の使い方", [["all", "すべての食材を対象(すきま食材にも使う)"], ["recipe", "作る料理のレシピ食材だけを対象"]])}
      </div>
      <div class="${c.stockInput === "manual" ? "" : "hidden"}">
        <div class="grid2">${ING_NAMES.map(n => `<label class="field"><span>${esc(n)}</span><input type="number" min="0" step="1" data-stock="${esc(n)}" value="${esc(S().stock[n] ?? "")}" inputmode="numeric"></label>`).join("")}</div>
        <p class="note" id="stockTotal"></p>
      </div>
      <div class="grid2">
        ${numField("carryBoost", "持ち越し:料理エナジーのブースト", 'min="0" step="1"')}
        ${numField("carryPot", "持ち越し:なべ拡張(個)", 'min="0" step="1"')}
        ${numField("carryCC", "持ち越し:大成功率アップ(%)", 'min="0" max="100" step="1"')}
      </div>
    </div>

    <div class="panel">
      <h2>イベント</h2>
      <label class="switch-row" style="margin-bottom:8px;"><span>イベントの効果を入れる</span><input type="checkbox" class="sw-input" data-evon${ev.on ? " checked" : ""}><span class="sw-track" aria-hidden="true"></span></label>
      <div id="evList">${ev.list.map((e, i) => evRow(e, i)).join("") || '<p class="note">効果はまだありません。</p>'}</div>
      <div class="btnrow"><button class="btn small" type="button" id="evAdd">+ 効果を追加</button></div>
    </div>

    <div class="panel">
      <h2>時刻</h2>
      <label class="field"><span>起床時刻</span><select data-wake="mode">${opt("same", "毎日同じ", c.wake.mode)}${opt("perDay", "曜日ごと", c.wake.mode)}</select></label>
      <div class="${c.wake.mode === "same" ? "" : "hidden"}"><label class="field"><span>毎日</span><input type="time" data-wake="same" value="${esc(c.wake.same)}"></label></div>
      <div class="grid2 ${c.wake.mode === "perDay" ? "" : "hidden"}">${PKO.DAY_NAMES.map((d, i) => `<label class="field"><span>${d}曜</span><input type="time" data-wake="${i}" value="${esc(c.wake.days[i])}"></label>`).join("")}</div>
      <div class="grid2">
        ${PKO.MEAL_NAMES.map((n, k) => `<label class="field"><span>${n}ごはんを作る時刻</span><input type="time" data-time="${k}" value="${esc(c.meals[k])}"></label>`).join("")}
        <label class="field"><span>就寝時刻</span><input type="time" data-time="bed" value="${esc(c.bed)}"></label>
      </div>
      <p class="note" id="timeInfo"></p>
    </div>

    <div class="panel">
      <h2>探索</h2>
      ${selField("effort", "探索の細かさ", [["fast", "速い(目安)"], ["normal", "標準"], ["deep", "じっくり(時間がかかります)"]])}
      ${selField("scope", "探索の範囲", [["both", "両方試して、よいほうを採用(おすすめ)"], ["core", "主要な役から始める → そのあと全候補で入れ替え"], ["all", "全候補から探す"]])}
      ${numField("candLimit", "候補の上限(匹)", 'min="5" max="200" step="1"', "BOXの「候補」でチェックを付けた個体 → レベルの高い順に、この数まで候補にします。")}
      <h3 class="withinfo">睡眠の同期<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="syncInfo">i</button></h3>
      <div class="infotip hidden" id="syncInfo" role="note">
        <p><b>夜の睡眠</b>:同期した時刻の編成が、睡眠スコアの分だけ元気を回復します(性格とげんき回復ボーナスの補正つき)。編成を替える時刻と同じなら、替える前の編成が回復します。</p>
        <p><b>昼寝</b>:睡眠スコアは1日の合計100までなので、夜は「100 − 昼寝」までになります。スコア18(1時間30分)未満の昼寝では回復しません。</p>
        <p><b>ボックスの子</b>:同期のたびに睡眠スコアの5%回復します(性格の補正あり、上限100、げんき回復ボーナスは効きません)。</p>
        <p><b>月曜</b>:月曜の朝の回復は、週の初めの元気に入っているものとします。</p>
        <p><b>入れ替え朝</b>:チェックした日は、夜の睡眠を起床と同時に同期し、夜の睡眠のスコアで判定します。</p>
      </div>
      ${syncRow("night", "夜の睡眠")}
      ${syncRow("nap", "昼寝")}
      <p class="note" id="syncNote" aria-live="polite"></p>
      <h3 class="withinfo">育成の入れ替え朝<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="trainInfo">i</button></h3>
      <div class="infotip hidden" id="trainInfo" role="note">チェックした曜日の朝、睡眠チームの5匹全員が、朝ごはんとスキル発動の後に元気100以上になる編成を探します。そのあと育成チームへ入れ替える使い方を想定しています。</div>
      <div class="daychecks" role="group" aria-label="育成の入れ替えをする朝">${PKO.DAY_NAMES.map((d, i) => `<label class="daycheck"><input type="checkbox" data-train-day="${i}"${(S().cond.trainSwapDays || [])[i] ? " checked" : ""}><span>${d}</span></label>`).join("")}</div>
    </div>`;
    updateStockTotal();
    updateTimeInfo();
    updateSync();
    placeBag();
  }

  // 睡眠の同期(夜の睡眠・昼寝)の1組。時刻の選択肢と薄い表示は updateSync で入れる
  function syncRow(k, label) {
    return `<div class="sync" data-sync="${k}">
      <label class="switch-row"><span>${label}:回復させる</span><input type="checkbox" class="sw-input" data-bool="${k}SyncOn"${S().cond[k + "SyncOn"] ? " checked" : ""}><span class="sw-track" aria-hidden="true"></span></label>
      <div class="sync-fields">
        <label class="field"><span>${label}を同期する時刻</span><select data-k="${k}SyncAt"></select></label>
        ${numField(k + "SyncScore", "睡眠スコア", 'min="0" max="100" step="1"')}
      </div></div>`;
  }
  function updateSync() {
    const note = $("syncNote");
    if (!note) return;
    const c = S().cond, t = PKO.timingOf(c), s = PKO.sleepSyncOf(c);
    for (const k of ["night", "nap"]) {
      const box = document.querySelector(`#condHost [data-sync="${k}"]`), cur = Number(c[k + "SyncAt"]) || 0;
      const list = [];
      for (let h = k === "nap" ? 0.5 : 0; h < t.awake; h += 0.5) list.push(h);
      if (!list.includes(cur)) list.push(cur);   // 就寝より後になった保存値も、消さずに見せる
      box.querySelector("select").innerHTML = list.map(h => opt(h, `${PKO.clockStr(t.wakeMin + h * 60)}(${h ? `起床${h}時間後` : "起床と同時"})`, cur)).join("");
      box.querySelector(".sync-fields").classList.toggle("is-off", !c[k + "SyncOn"]);
    }
    const night = s.night.on ? `夜の睡眠は ${s.night.eff} で計算します` : "夜の睡眠の回復はなしです";
    const nap = !s.nap.on ? "" : s.nap.eff ? `。昼寝は ${s.nap.eff} です(合わせて1日100まで)` : `。昼寝は${PKO.NAP_MIN_SCORE}未満のため回復しません`;
    const err = PKO.sleepSyncError(c);
    note.textContent = night + nap + "。" + (err ? ` ⚠ ${err}(直すまで最適化できません)` : "");
    note.style.color = err ? "var(--ng)" : "";
  }

  // 計算に使う時刻のまとめ(起床からの時間)
  function updateTimeInfo() {
    const el = $("timeInfo");
    if (!el) return;
    const c = S().cond, t = PKO.timingOf(c);
    if (!t.ok) { el.textContent = "⚠ " + t.error + "(直すまで最適化できません)"; el.style.color = "var(--ng)"; return; }
    const at = h => PKO.clockStr(t.wakeMin + h * 60).replace(/^0/, "");
    const hh = h => (Math.round(h * 100) / 100).toString();
    el.style.color = "";
    el.innerHTML = `料理は 朝 ${at(t.mealT[0])}(起床+${hh(t.mealT[0])}時間)・昼 ${at(t.mealT[1])}(+${hh(t.mealT[1])})・夜 ${at(t.mealT[2])}(+${hh(t.mealT[2])})、起きている時間は${hh(t.awake)}時間です。` +
      `編成の入れ替えは、起床 ${at(0)}・${at(t.blockStart[1])}(起床と就寝の中間)・就寝 ${at(t.awake)} の3回です。` +
      (c.wake.mode === "perDay" ? `<br>曜日ごとの起床のときは、計算では${PKO.DAY_NAMES[t.d]}曜の起床時刻を使い、結果の表示は曜日ごとの起床に合わせます。` : "");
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

  function updateStockTotal() {
    const el = $("stockTotal");
    if (!el) return;
    const s = ING_NAMES.reduce((a, n) => a + Math.max(0, Math.floor(Number(S().stock[n]) || 0)), 0);
    el.textContent = `合計 ${s} / ${PKO.STOCK_MAX} 個` + (s > PKO.STOCK_MAX ? "(上限を超えています)" : "");
    el.style.color = s > PKO.STOCK_MAX ? "var(--ng)" : "";
  }

  function onChange(ev) {
    const t = ev.target, c = S().cond;
    let rerender = false;
    if (t.dataset.k) {
      const k = t.dataset.k;
      c[k] = t.type === "number" ? (t.value === "" ? "" : Number(t.value)) : t.value;
      if (k === "candLimit") { c[k] = Math.min(PKO.PAPA_MAX, Math.max(5, Math.round(Number(t.value) || 200))); t.value = c[k]; }   // 範囲外の数は、収めた値を欄にも見せる
      if (k === "ccBase" && t.value !== "") { c[k] = Math.min(PKO.CC_BASE_MAX, Math.max(0, Number(t.value) || 0)); t.value = c[k]; }   // 10%までに収め、欄にも見せる
      // 数の欄は、範囲の外の数を入れたら収めた値を欄にも書き戻す(空欄は「既定の値」のまま)。なべの容量はゲームの最小の15
      const R = NUM_RANGE[k];
      if (R && t.value !== "") { const n = Number(t.value); c[k] = Math.min(R[1], Math.max(R[0], R[2] ? Math.round(n) : n)); if (!Number.isFinite(c[k])) c[k] = R[0]; t.value = c[k]; }
      if (/SyncAt$/.test(k)) c[k] = Number(t.value);
      if (/Sync(At|Score)$/.test(k)) updateSync();
      rerender = ["mode", "stockInput"].includes(k);
    } else if (t.dataset.fav !== undefined) {
      c.favs = [...document.querySelectorAll("#condHost [data-fav]:checked")].map(x => x.value);
    } else if (t.dataset.trainDay !== undefined) {
      const days = Array.isArray(c.trainSwapDays) ? c.trainSwapDays.slice() : []; while (days.length < 7) days.push(false);
      days[Number(t.dataset.trainDay)] = t.checked; c.trainSwapDays = days;
    } else if (t.dataset.bool) {
      c[t.dataset.bool] = t.checked;
      if (/SyncOn$/.test(t.dataset.bool)) updateSync();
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
    } else if (t.dataset.wake) {
      const w = t.dataset.wake;
      if (w === "mode") { c.wake.mode = t.value; rerender = true; }
      else if (w === "same") c.wake.same = t.value;
      else c.wake.days[Number(w)] = t.value;
      updateTimeInfo(); updateSync();
    } else if (t.dataset.time) {
      if (PKO.clockMin(t.value) == null) return;
      if (t.dataset.time === "bed") c.bed = t.value; else c.meals[Number(t.dataset.time)] = t.value;
      updateTimeInfo(); updateSync();
    } else if (t.dataset.stock) {
      S().stock[t.dataset.stock] = t.value === "" ? "" : Math.max(0, Math.floor(Number(t.value) || 0));
      PKO.saveStock(); updateStockTotal(); return;
    } else return;
    PKO.saveCond();
    if (rerender) render();
  }
  function onClick(ev) {
    const c = S().cond;
    if (ev.target.id === "evAdd") { c.events.list.push(newEffect("dishMult")); PKO.saveCond(); render(); }
    else if (ev.target.closest("[data-evdel]")) { c.events.list.splice(Number(ev.target.closest("[data-ev]").dataset.ev), 1); PKO.saveCond(); render(); }
  }

  PKO.initConditions = function () {
    $("condHost").addEventListener("change", onChange);
    $("condHost").addEventListener("click", onClick);
    PKO.on("condRerender", render);
    render();
  };
})();

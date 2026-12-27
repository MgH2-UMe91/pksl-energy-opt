/* 立て直しのタブ(T-014):今の食材の在庫から、その日から日曜までの編成と料理を計算し直す。
 * 週はじめの予定(結果のタブ)は消さない。立て直しの結果は最新の1つだけ残す(localStorage の pkopt_rebuild_v1)。
 * 始まりは今の時刻から自動で決める(ゲームの時間帯:朝 4:00〜11:59・昼 12:00〜17:59・夜 18:00〜翌3:59。攻略Wiki「料理」)。
 * 元気はBOXの現在げんき(未設定の子と、引き継がないときは基準げんき)。積み立てた料理チャンスとなべの増加は、最初に作るごはんに足す。候補・探索の細かさ・時刻などは条件タブと同じ。 */
(function () {
  "use strict";
  const PKO = window.PKO, S = () => PKO.state, $ = id => document.getElementById(id), esc = s => PKS.esc(s);
  const fmt = v => Math.round(v).toLocaleString("ja-JP");
  const view = { manual: null, sub: "now", day: null, hideHero: true };   // 結果の「時間帯を手で選ぶ」
  const emitWs = () => { if (PKO.emit) PKO.emit("whistleStock"); };
  let running = false;   // 立て直しの計算中(入力の欄を描き直さない)
  let stockOpen = null;   // 今の在庫の折りたたみ状態(null=結果があれば閉じる・なければ開く)

  function defaults() { return { auto: true, d: 0, k: 0, cooked: false, cc: 0, pot: 0, zone: 0, e0: 100, useBoxGenki: true, stock: {}, result: null, savedAt: 0, active: false, whistleAdd: null }; }
  function R() { return S().rebuild; }
  function save() { return PKO.save("rebuild", R()); }
  const isMergedUi = () => !!$("rebuildDrawer");

  PKO.openRebuildDrawer = function (open) {
    const dr = $("rebuildDrawer");
    if (!dr) return;
    const show = open === undefined ? dr.classList.contains("hidden") : !!open;
    dr.classList.toggle("hidden", !show);
    if (show) renderForm();
  };
  PKO.isRebuildDrawerOpen = function () {
    const dr = $("rebuildDrawer");
    return !!(dr && !dr.classList.contains("hidden"));
  };

  // 始まり:{ d, k, m(まだ作っていない最初のごはん), done(今週のごはんが残っていない) }
  function startOf() {
    const x = R();
    const g = x.auto ? PKO.gameMealAt(new Date()) : { d: x.d, k: x.k };
    const m = 3 * g.d + g.k, first = x.cooked ? m + 1 : m;
    return { d: g.d, k: g.k, m, first, done: first > 20 };
  }
  const mealName = m => `${PKO.DAY_NAMES[Math.floor(m / 3)]}曜の${PKO.MEAL_NAMES[m % 3]}ごはん`;
  const opt = (v, label, cur) => `<option value="${v}"${String(v) === String(cur) ? " selected" : ""}>${esc(label)}</option>`;

  function stockTotal() { return Object.values(R().stock).reduce((a, b) => a + (Number(b) || 0), 0); }
  function stockEntries() { return ING_NAMES.map(n => [n, Math.max(0, Math.floor(Number(R().stock[n]) || 0))]).filter(([, v]) => v > 0); }
  function stockSummaryHtml() {
    const entries = stockEntries(), tot = entries.reduce((a, [, v]) => a + v, 0);
    const chips = entries.length
      ? `<div class="rb-stock-chips">${entries.map(([n, v]) => `<span class="rb-chip" title="${esc(n)}">${PKO.ingEmoji(n)}<b>${fmt(v)}</b></span>`).join("")}</div>`
      : `<p class="note" style="margin:4px 0 0;">在庫は0個です</p>`;
    return { tot, kinds: entries.length, chips };
  }

  function renderForm() {
    if (!$("rebuildHost")) return;
    const x = R(), st = startOf(), hasRes = !!x.result;
    const isStockOpen = stockOpen === null ? !hasRes : stockOpen;
    const ss = stockSummaryHtml();
    // 食材の画面の読み取り(js/ui/scan.js の #scanBagHost)をこのタブに出しているときは、描き直しで消えないように、いったん外へ出して戻す
    const bagEl = $("scanBagHost"), bagHere = !!bagEl && $("rebuildHost").contains(bagEl);
    if (bagHere) $("rebuildHost").before(bagEl);
    $("rebuildHost").innerHTML = `
    <div class="panel rb-card">
      <div class="rb-head">
        <h2 class="withinfo">途中から立て直す<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="rbInfo">i</button></h2>
        ${isMergedUi() ? '<button type="button" class="btn small" id="rbCloseDrawer" aria-label="立て直し入力を閉じる">閉じる</button>' : (hasRes ? '<button type="button" class="btn small rb-jump" id="rbJumpResult">結果を見る ↓</button>' : "")}
      </div>
      <div class="infotip hidden" id="rbInfo" role="note">今の食材の在庫から、その日から日曜までの編成と料理を計算し直します。今週タブの表が立て直し結果に切り替わりますが、実績タブの予測(週はじめの予定)は変わりません。元気はBOXの現在げんき(未設定の子は下の基準げんき)、条件は条件タブと同じです。</div>
      <label class="switch-row"><span>始まりを今の時刻から決める</span><input type="checkbox" class="sw-input" data-rb="auto"${x.auto ? " checked" : ""}><span class="sw-track" aria-hidden="true"></span></label>
      <div class="grid2 rb-when-grid">
        <label class="field"><span>曜日</span><select data-rb="d"${x.auto ? " disabled" : ""}>${PKO.DAY_NAMES.map((n, i) => opt(i, n + "曜", st.d)).join("")}</select></label>
        <label class="field"><span>ごはん</span><select data-rb="k"${x.auto ? " disabled" : ""}>${PKO.MEAL_NAMES.map((n, i) => opt(i, n + "ごはん", st.k)).join("")}</select></label>
      </div>
      <label class="switch-row"><span>このごはんはもう作った</span><input type="checkbox" class="sw-input" data-rb="cooked"${x.cooked ? " checked" : ""}><span class="sw-track" aria-hidden="true"></span></label>
      <div class="rb-range-bar${st.done ? " is-done" : ""}" id="rbStartNote">${st.done ? "今週のごはんは、もう残っていません。" : `計算範囲：<b>${esc(mealName(st.first))}</b> 〜 日曜の夜ごはん`}</div>
    </div>
    <div class="panel rb-card">
      <div class="rb-head">
        <h2>今の在庫</h2>
        <span class="pill pill-accent" id="rbStockTotal">合計 ${fmt(ss.tot)}個・${ss.kinds}種</span>
      </div>
      <div class="btnrow rb-stock-acts">
        <button type="button" class="btn small" id="rbCopyStock">繰越の備蓄を写す</button>
        <label class="btn small rb-cam-btn"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg><span>食材画面を読む</span><input type="file" id="rbBagFile" accept="image/*" multiple class="visually-hidden" aria-label="食材の画面のスクショから今の在庫を読む"></label>
        <button type="button" class="btn small" id="rbClearStock">全部0にする</button>
      </div>
      <div id="rbBagSlot"></div>
      <div id="rbStockPreview">${ss.chips}</div>
      <details class="rb-stock-fold" id="rbStockFold"${isStockOpen ? " open" : ""}>
        <summary><span>食材ごとに入力する</span><span class="chev" aria-hidden="true"></span></summary>
        <div class="rb-stock-grid">${ING_NAMES.map(n => `<label class="rb-ing-item"><span title="${esc(n)}">${PKO.ingEmoji(n)} ${esc(n)}</span><input type="number" min="0" step="1" inputmode="numeric" data-rbstock="${esc(n)}" value="${esc(x.stock[n] ?? "")}" placeholder="0"></label>`).join("")}</div>
      </details>
    </div>
    <div class="panel rb-card">
      <h2 class="withinfo">積み立て・目安<button type="button" class="infobtn" aria-label="説明" aria-expanded="false" aria-controls="rbCarryInfo">i</button></h2>
      <div class="infotip hidden" id="rbCarryInfo" role="note">ゲームのなべや料理の画面で見られる今の値(料理チャンスは最大70%)は最初に作るごはんに足します。きのみゾーン(サイコブレイク、上限24%)は立て直し開始時の値として引き継ぎます。</div>
      <div class="grid2">
        <label class="field"><span>料理チャンスの積み立て(%)</span><input type="number" min="0" max="70" step="1" inputmode="numeric" data-rb="cc" value="${esc(x.cc)}"></label>
        <label class="field"><span>なべの増加(個)</span><input type="number" min="0" step="1" inputmode="numeric" data-rb="pot" value="${esc(x.pot)}"></label>
        <label class="field" style="grid-column: 1 / -1;"><span>きのみゾーン:エスパー(%)</span><input type="number" min="0" max="24" step="0.2" inputmode="decimal" data-rb="zone" value="${esc(x.zone ?? 0)}"></label>
      </div>
      <div class="rb-genki-box">
        <label class="switch-row"><span>BOXの現在げんきを引き継ぐ</span><input type="checkbox" class="sw-input" data-rb="useBoxGenki"${x.useBoxGenki !== false ? " checked" : ""}><span class="sw-track" aria-hidden="true"></span></label>
        <div class="rb-genki-slider">
          <div class="rb-genki-top"><span class="note">未設定の子の基準げんき</span><b id="rbE0Val">${Number.isFinite(Number(x.e0)) ? x.e0 : 100}</b></div>
          <input type="range" min="0" max="150" step="5" data-rb="e0" value="${Number.isFinite(Number(x.e0)) ? x.e0 : 100}">
        </div>
      </div>
    </div>
    <div class="panel run-panel rb-run">
      <div class="btnrow" style="margin:0;"><button class="btn primary run-cta" id="rbRun" type="button"${st.done ? " disabled" : ""}>立て直す</button><button class="btn hidden" id="rbCancel" type="button">中止</button></div>
      <div class="progress hidden" id="rbBar"><div></div></div>
      <div class="msg" id="rbMsg"></div>
    </div>`;
    if (bagHere) $("rbBagSlot").appendChild(bagEl);
    const fold = $("rbStockFold");
    if (fold) fold.addEventListener("toggle", () => { stockOpen = fold.open; });
  }

  // 料理チャンスの目安(T-015):条件(cond.ccTarget)に保存する。結果の各ごはんに、積み上げ(期待値)が届いたかの目印を出すだけで、計算と探索には使わない。
  // 週はじめの予定か立て直しの結果の編成に、大成功の確率を上げる子(料理チャンスなど)がいるときだけ出す
  let tgtNote = "";
  function ccTargetField() {
    const plan = S().result && S().result.result;
    if (!PKO.resultHasCc(plan) && !PKO.resultHasCc(R().result)) return "";
    const v = PKO.normCcTarget(S().cond.ccTarget);
    return `<div class="rb-tgt-sec">
      <label class="field"><span>料理チャンスの目安(%) <small class="rb-tag-disp">表示のみ</small></span><input type="number" min="0" max="${PKO.CC_TARGET_MAX}" step="1" inputmode="numeric" data-rbtgt value="${esc(v)}" placeholder="空欄で目安なし"></label>
      <p class="note" id="rbTgtNote">${tgtNote || `結果の各ごはんで、ごはん前の積み上げ(期待値)が目安に届いたところに目印を出します。計算は変わりません(上限${PKO.CC_TARGET_MAX}%)。`}</p>
    </div>`;
  }

  function renderResult() {
    const host = $("rebuildResultHost"), x = R();
    if (!host) return;
    if (isMergedUi() || !x.result) { host.innerHTML = ""; return; }
    const r = x.result, rb = r.rebuild, plan = S().result && S().result.result;
    const pt = rb.planTotal;
    const diff = pt != null ? r.total - pt : null;
    const diffPct = pt != null && pt > 0 ? ((r.total / pt - 1) * 100).toFixed(1) : "0.0";
    const bTot = Math.max(1, r.breakdown.berry + r.breakdown.skill + r.breakdown.recipe + r.breakdown.extra);
    const segs = [
      { cls: "seg-berry", label: "きのみ", val: r.breakdown.berry },
      { cls: "seg-skill", label: "スキル", val: r.breakdown.skill },
      { cls: "seg-recipe", label: "料理", val: r.breakdown.recipe },
      { cls: "seg-extra", label: "追加食材", val: r.breakdown.extra }
    ];
    const diffBadge = diff != null
      ? `<span class="pill ${diff >= 0 ? "pill-gain" : ""}" style="${diff < 0 ? "background:var(--out);color:var(--out-ink);" : ""}">${diff >= 0 ? "+" : ""}${fmt(diff)} (${diff >= 0 ? "+" : ""}${diffPct}%)</span>`
      : "";
    const cmp = `<div class="panel rb-compare hero-summary">
      <div class="hero-top">
        <div>
          <div class="note" style="margin:0;">立て直し後（${esc(mealName(rb.startMeal))}〜日曜）</div>
          <div class="hero-num">${fmt(r.total)}</div>
        </div>
        <div class="hero-gain">
          ${diffBadge}
          <div class="note" style="text-align:right;">${pt != null ? `予定のまま ${fmt(pt)}` : "予定との比較なし"}</div>
        </div>
      </div>
      <div class="stack-bar" aria-label="エナジー内訳">${segs.map(s => `<div class="${s.cls}" style="width:${(s.val / bTot * 100).toFixed(1)}%"></div>`).join("")}</div>
      <div class="stack-legend">${segs.map(s => `<div class="leg-item"><span class="leg-dot ${s.cls}"></span><span>${s.label}</span><b>${fmt(s.val)}</b></div>`).join("")}</div>
      ${r.zoneEnd ? `<p class="note" style="margin:6px 0 0;">きのみゾーン最終見込み: ${Object.entries(r.zoneEnd).filter(([, v]) => v > 0).map(([t, v]) => `${esc(t)} +${Number(v).toFixed(1)}%`).join("・")}${rb.zone > 0 ? `（開始時 +${Number(rb.zone).toFixed(1)}%）` : ""}</p>` : ""}
      <p class="note" style="margin:8px 0 0;">${plan ? `週はじめの予定合計: ${fmt(plan.total)} · ` : ""}計算日時 ${new Date(r.at).toLocaleString("ja-JP")}</p>
    </div>`;
    host.innerHTML = cmp + '<div id="rbView"></div>';
    PKO.renderResultView($("rbView"), r, view, renderResult);
  }

  function setMsg(t, cls) { const m = $("rbMsg"); if (m) { m.textContent = t; m.className = "msg" + (cls ? " " + cls : ""); } }

  function run() {
    const st = startOf();
    if (st.done) { setMsg("今週のごはんは、もう残っていません", "ng"); return; }
    const cands = PKO.selectCandidates(S().box, S().cond.candLimit);
    if (!cands.length) { setMsg("候補のポケモンがいません。BOXに登録してください", "ng"); return; }
    if (PKO.optimizerBusy()) { setMsg("結果のタブで計算中です。終わってから押してください", "ng"); return; }
    // 週はじめの予定の編成(番号の代わりに id)。予定の子が候補にいなければ、Worker が見込みを出さない
    const plan = S().result && S().result.result;
    const planSched = plan && plan.pokes.every(p => p.id != null) ? plan.sched.map(b => b.map(i => plan.pokes[i] ? plan.pokes[i].id : null)) : null;
    const x = R();
    const stock = {};
    for (const n of ING_NAMES) { const v = Math.max(0, Math.floor(Number(x.stock[n]) || 0)); if (v) stock[n] = v; }
    const whistleIn = PKO.whistleCountInStock();   // この在庫に入っている笛の回数(合算で二重に数えない)
    running = true;
    $("rbRun").disabled = true; $("rbCancel").classList.remove("hidden");
    $("rbBar").classList.remove("hidden"); $("rbBar").firstElementChild.style.width = "0%";
    setMsg("準備しています…");
    const t0 = Date.now();
    const finish = () => { running = false; $("rbRun").disabled = false; $("rbCancel").classList.add("hidden"); $("rbBar").classList.add("hidden"); };
    PKO.runOptimizer({ candidates: cands, cond: S().cond, recipeLv: S().recipeLv, stock: S().stock,
      rebuild: { meal: st.m, cooked: !!x.cooked, cc: Number(x.cc) || 0, pot: Number(x.pot) || 0, zone: Number(x.zone) || 0, e0: Number.isFinite(Number(x.e0)) ? Number(x.e0) : 100, useBoxGenki: x.useBoxGenki !== false, stock, planSched } }, {
      onProgress: (p, m) => { $("rbBar").firstElementChild.style.width = Math.round(p * 100) + "%"; setMsg(`${m}(${Math.round(p * 100)}%)`); },
      onDone: result => {
        finish();
        result.whistleStockCount = whistleIn;
        x.result = result; x.savedAt = Date.now(); x.active = true;
        save();
        stockOpen = false;
        view.manual = null; renderForm(); renderResult();
        if (isMergedUi()) PKO.openRebuildDrawer(false);
        PKO.emit("rebuild");
        const doneMsg = `立て直しました(${((Date.now() - t0) / 1000).toFixed(0)}秒)`;
        setMsg(doneMsg, "ok");
        if (isMergedUi() && PKO.notify) PKO.notify(doneMsg);
      },
      onError: (m, stack) => { finish(); setMsg("計算できませんでした:" + m, "ng"); if (stack) console.warn(stack); }
    });
  }

  // 在庫の欄・合計・一覧だけを今の在庫に合わせる(描き直さないので、計算中の「中止」と進みのバーも消えない)
  function refreshStockUi() {
    const host = $("rebuildHost"); if (!host) return;
    host.querySelectorAll("[data-rbstock]").forEach(i => { const v = R().stock[i.dataset.rbstock]; i.value = v == null ? "" : String(v); });
    const ss = stockSummaryHtml();
    const tot = $("rbStockTotal"); if (tot) tot.textContent = `合計 ${fmt(ss.tot)}個・${ss.kinds}種`;
    const pv = $("rbStockPreview"); if (pv) pv.innerHTML = ss.chips;
  }
  const stockNorm = s => { const o = {}; for (const n of ING_NAMES) { const v = Math.max(0, Math.floor(Number(s && s[n]) || 0)); if (v) o[n] = v; } return o; };
  const stockSame = (a, b) => { const x = stockNorm(a), y = stockNorm(b), k = Object.keys(x); return k.length === Object.keys(y).length && k.every(n => x[n] === y[n]); };
  PKO.stockSame = stockSame;
  PKO.whistleStockSeq = 0;   // 在庫が変わるたびに増やす(古い「足しました」の文を出さないため)
  const stockChanged = () => { PKO.whistleStockSeq++; emitWs(); };

  // 食材の画面の読み取り(js/ui/scan.js)・「全部0にする」・「条件の備蓄を写す」:在庫をまるごと入れ替えるので、笛の食材を足した履歴も消す
  PKO.setRebuildStock = function (stock) {
    R().stock = Object.assign({}, stock); R().whistleAdd = null; save();
    if (running) refreshStockUi(); else renderForm();
    stockChanged();
  };

  // 笛の食材を足した履歴(1つだけ。S().rebuild.whistleAdd に保存する)。壊れた値・古いデータ・別の週のものは null
  // { week, count(今の在庫に入っている笛の回数), chainCount・added・totalAdded(「元に戻す」で戻る分), before(足す前の在庫), after(足した直後の在庫) }
  const cleanCounts = o => { const r = {}; if (o && typeof o === "object") for (const n of ING_NAMES) { const v = Math.floor(Number(o[n])); if (Number.isFinite(v) && v > 0) r[n] = v; } return r; };
  PKO.getWhistleAdd = function () {
    const x = R(), h = x && x.whistleAdd;
    if (!h || typeof h !== "object") return null;
    const count = Math.floor(Number(h.count));
    if (!Number.isFinite(count) || count < 1 || count > 1000) return null;
    if (typeof h.week !== "string" || h.week !== PKO.weekKey(PKO.weekStartOf(new Date()))) return null;
    const before = cleanCounts(h.before), after = cleanCounts(h.after), added = cleanCounts(h.added);
    const chain = Math.min(count, Math.max(0, Math.floor(Number(h.chainCount)) || 0));
    const totalAdded = Object.values(added).reduce((a, b) => a + b, 0);
    // 足す前 + 足した分 = 足した直後 でない(保存データが壊れた)ときは、戻さない
    const sum = Object.assign({}, before); for (const [k, v] of Object.entries(added)) sum[k] = (sum[k] || 0) + v;
    return { week: h.week, count, chainCount: chain, added, totalAdded, before, after, canUndo: chain > 0 && !stockSame(before, after) && stockSame(sum, after) && stockSame(x.stock, after) };
  };
  // 手で在庫を直して足す前と同じに戻ったら、その分の履歴は消す(食材が抜けないように)
  function dropRestoredWhistle() {
    const h = PKO.getWhistleAdd();
    if (!h || !h.chainCount || stockSame(h.before, h.after) || !stockSame(R().stock, h.before)) return;
    const rest = h.count - h.chainCount, cur = stockNorm(R().stock);
    R().whistleAdd = rest > 0 ? { week: h.week, count: rest, chainCount: 0, added: {}, totalAdded: 0, before: cur, after: cur } : null;
  }
  // 立て直しに使う在庫に入っている笛の回数(手で在庫を変えても、足した回数はそのまま)
  PKO.whistleCountInStock = () => { const h = PKO.getWhistleAdd(); return h ? h.count : 0; };

  // 笛の食材を足す(res は PKO.addWhistleIngredientsToStock の返り値)。足した回数 n と履歴を一緒に保存する。保存できないときは何も変えず null
  PKO.commitWhistleStock = function (res, n) {
    const x = R(), prev = PKO.getWhistleAdd();
    const old = { stock: x.stock, whistleAdd: x.whistleAdd };
    const chain = prev && prev.canUndo;   // 足した直後のままなら、前の分と一緒に元に戻せる
    const before = chain ? prev.before : stockNorm(x.stock);
    const added = Object.assign({}, chain ? prev.added : {});
    for (const [k, v] of Object.entries(res.added || {})) added[k] = (added[k] || 0) + v;
    x.stock = Object.assign({}, res.stock);
    x.whistleAdd = { week: PKO.weekKey(PKO.weekStartOf(new Date())), count: (prev ? prev.count : 0) + n, chainCount: (chain ? prev.chainCount : 0) + n, added, totalAdded: Object.values(added).reduce((a, b) => a + b, 0), before, after: stockNorm(res.stock) };
    if (!save()) { Object.assign(x, old); return null; }
    refreshStockUi(); stockChanged();
    return PKO.getWhistleAdd();
  };
  // 「元に戻す」:今の在庫が足した直後と同じときだけ、足す前の在庫に戻す。戻せないときは null
  PKO.undoWhistleStock = function () {
    const h = PKO.getWhistleAdd();
    if (!h || !h.canUndo) return null;
    const x = R();
    const old = { stock: x.stock, whistleAdd: x.whistleAdd };
    x.stock = Object.assign({}, h.before);
    const rest = h.count - h.chainCount;
    const cur = stockNorm(x.stock);
    x.whistleAdd = rest > 0 ? { week: h.week, count: rest, chainCount: 0, added: {}, totalAdded: 0, before: cur, after: cur } : null;
    if (!save()) { Object.assign(x, old); return false; }
    refreshStockUi(); stockChanged();
    return h;
  };

  PKO.initRebuild = function () {
    const raw = PKO.load("rebuild", null);
    S().rebuild = Object.assign(defaults(), raw && typeof raw === "object" ? raw : {});
    if (!S().rebuild.stock || typeof S().rebuild.stock !== "object") S().rebuild.stock = {};
    const host = $("rebuildHost");
    host.addEventListener("change", ev => {
      const t = ev.target, x = R();
      if ("rbtgt" in t.dataset) {
        const raw = t.value.trim(), n = Number(raw);
        S().cond.ccTarget = PKO.normCcTarget(raw);
        tgtNote = raw !== "" && Number.isFinite(n) && n > PKO.CC_TARGET_MAX ? `料理チャンスの積み上げは${PKO.CC_TARGET_MAX}%までなので、${PKO.CC_TARGET_MAX}%にしました。` : "";
        PKO.saveCond(); renderForm(); renderResult(); tgtNote = ""; return;
      }
      if (t.dataset.rbstock) {
        x.stock[t.dataset.rbstock] = t.value === "" ? "" : Math.max(0, Math.floor(Number(t.value) || 0));
        dropRestoredWhistle();
        save();
        stockChanged();   // 笛のカードの「元に戻す」と「足しました」の文を、その場で合わせる(入力中の欄は描き直さない)
        const ss = stockSummaryHtml();
        $("rbStockTotal").textContent = `合計 ${fmt(ss.tot)}個・${ss.kinds}種`;
        const pv = $("rbStockPreview"); if (pv) pv.innerHTML = ss.chips;
        return;
      }
      const k = t.dataset.rb;
      if (!k) return;
      if (k === "auto") {
        x.auto = t.checked;
        if (!x.auto) { const g = PKO.gameMealAt(new Date()); x.d = g.d; x.k = g.k; }   // 手で選ぶときは、今の時間帯から始める
      } else if (k === "cooked") x.cooked = t.checked;
      else if (k === "useBoxGenki") x.useBoxGenki = t.checked;
      else if (k === "e0") { x.e0 = Math.min(150, Math.max(0, Math.round(Number(t.value) || 0))); const ev2 = $("rbE0Val"); if (ev2) ev2.textContent = x.e0; save(); return; }
      else if (k === "d" || k === "k") x[k] = Number(t.value);
      else if (k === "cc") x.cc = Math.min(70, Math.max(0, Math.floor(Number(t.value) || 0)));
      else if (k === "pot") x.pot = Math.max(0, Math.floor(Number(t.value) || 0));
      else if (k === "zone") x.zone = Math.min(PKO.ZONE_MAX || 24, Math.max(0, Math.round((Number(t.value) || 0) * 10) / 10));
      save();
      // 打つ欄の確定では入力欄を描き直さない(描き直すと、押している最中の「立て直す」が消える)。丸めた値だけ欄に戻す
      if (k === "cc" || k === "pot" || k === "zone") t.value = x[k];
      else renderForm();
    });
    host.addEventListener("click", ev => {
      const id = ev.target.id;
      if (id === "rbRun") {
        const a = document.activeElement;
        if (a && a.matches && a.matches('[data-rb="cc"], [data-rb="pot"], [data-rb="zone"]')) a.blur();   // 打ったばかりの値を確定してから計算する
        run();
      }
      else if (id === "rbCloseDrawer") { PKO.openRebuildDrawer(false); }
      else if (id === "rbJumpResult") { const el = $("rebuildResultHost"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }
      else if (id === "rbCancel") { if (PKO.cancelOptimizer()) { running = false; setMsg("中止しました"); } $("rbRun").disabled = false; $("rbCancel").classList.add("hidden"); $("rbBar").classList.add("hidden"); }
      else if (id === "rbCopyStock") { const s = {}; for (const n of ING_NAMES) { const v = Math.max(0, Math.floor(Number(S().stock[n]) || 0)); if (v) s[n] = v; } PKO.setRebuildStock(s); }
      else if (id === "rbClearStock") PKO.setRebuildStock({});
    });
    renderForm(); renderResult();
    emitWs();   // 結果のタブの笛のカードが先に描かれていたときも、保存した履歴(元に戻す・警告)に合わせる
    // 時刻で始まりを決めるときは、時間帯が変わったら入力の欄も合わせる(結果のタブと同じ1分ごとの見回り)
    let last = startOf().m;
    setInterval(() => { if (!R().auto) return; const m = startOf().m; if (m !== last) { last = m; if (!$("rbRun") || !$("rbRun").disabled) renderForm(); } }, 60 * 1000);
    PKO.on("cond", () => { const tr = $("tab_rebuild") || $("tab_result"); if (tr && tr.classList.contains("hidden")) renderResult(); });
    PKO.on("result", () => { if (!$("rbRun") || !$("rbRun").disabled) renderForm(); });   // 週はじめの予定が変わったら、料理チャンスの目安の欄を出すかを決め直す
    PKO.on("maskSpecies", renderResult);
  };
})();

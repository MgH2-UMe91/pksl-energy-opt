/* 立て直しのタブ(T-014):今の食材の在庫から、その日から日曜までの編成と料理を計算し直す。
 * 週はじめの予定(結果のタブ)は消さない。立て直しの結果は最新の1つだけ残す(localStorage の pkopt_rebuild_v1)。
 * 始まりは今の時刻から自動で決める(ゲームの時間帯:朝 4:00〜11:59・昼 12:00〜17:59・夜 18:00〜翌3:59。攻略Wiki「料理」)。
 * 元気は全員100とみなす。積み立てた料理チャンスとなべの増加は、最初に作るごはんに足す。候補・探索の細かさ・時刻などは条件タブと同じ。 */
(function () {
  "use strict";
  const PKO = window.PKO, S = () => PKO.state, $ = id => document.getElementById(id), esc = s => PKS.esc(s);
  const fmt = v => Math.round(v).toLocaleString("ja-JP");
  const view = { manual: null };   // 結果の「時間帯を手で選ぶ」

  function defaults() { return { auto: true, d: 0, k: 0, cooked: false, cc: 0, pot: 0, stock: {}, result: null, savedAt: 0 }; }
  function R() { return S().rebuild; }
  function save() { PKO.save("rebuild", R()); }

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

  function renderForm() {
    const x = R(), st = startOf();
    // 食材の画面の読み取り(js/ui/scan.js の #scanBagHost)をこのタブに出しているときは、描き直しで消えないように、いったん外へ出して戻す
    const bagEl = $("scanBagHost"), bagHere = !!bagEl && $("rebuildHost").contains(bagEl);
    if (bagHere) $("rebuildHost").before(bagEl);
    $("rebuildHost").innerHTML = `
    <div class="panel">
      <h2>立て直し</h2>
      <p class="note">今の食材の在庫から、その日から日曜までの編成と料理を計算し直します。結果のタブ(週はじめの予定)はそのまま残ります。元気は全員100として計算します。候補・探索の細かさ・時刻などは条件タブと同じです。</p>
      <label class="switch-row"><span>始まりを今の時刻から決める</span><input type="checkbox" class="sw-input" data-rb="auto"${x.auto ? " checked" : ""}><span class="sw-track" aria-hidden="true"></span></label>
      <div class="grid2">
        <label class="field"><span>曜日</span><select data-rb="d"${x.auto ? " disabled" : ""}>${PKO.DAY_NAMES.map((n, i) => opt(i, n + "曜", st.d)).join("")}</select></label>
        <label class="field"><span>ごはん</span><select data-rb="k"${x.auto ? " disabled" : ""}>${PKO.MEAL_NAMES.map((n, i) => opt(i, n + "ごはん", st.k)).join("")}</select></label>
      </div>
      <label class="switch-row"><span>このごはんはもう作った</span><input type="checkbox" class="sw-input" data-rb="cooked"${x.cooked ? " checked" : ""}><span class="sw-track" aria-hidden="true"></span></label>
      <p class="note" id="rbStartNote">${st.done ? "今週のごはんは、もう残っていません。" : `${esc(mealName(st.first))}から日曜の夜ごはんまでを計算します。`}</p>
    </div>
    <div class="panel">
      <h2>今の在庫</h2>
      <div class="btnrow">
        <button type="button" class="btn small" id="rbCopyStock">条件の備蓄(手入力)を写す</button>
        <label class="btn small">食材の画面を読む<input type="file" id="rbBagFile" accept="image/*" multiple class="visually-hidden" aria-label="食材の画面のスクショから今の在庫を読む"></label>
        <button type="button" class="btn small" id="rbClearStock">全部0にする</button>
      </div>
      <div id="rbBagSlot"></div>
      <div class="grid2">${ING_NAMES.map(n => `<label class="field"><span>${esc(n)}</span><input type="number" min="0" step="1" inputmode="numeric" data-rbstock="${esc(n)}" value="${esc(x.stock[n] ?? "")}"></label>`).join("")}</div>
      <p class="note" id="rbStockTotal">合計 ${fmt(stockTotal())} 個</p>
    </div>
    <div class="panel">
      <h2>積み立て</h2>
      <div class="grid2">
        <label class="field"><span>料理チャンスの積み立て(%)</span><input type="number" min="0" max="70" step="1" inputmode="numeric" data-rb="cc" value="${esc(x.cc)}"></label>
        <label class="field"><span>なべの増加(個)</span><input type="number" min="0" step="1" inputmode="numeric" data-rb="pot" value="${esc(x.pot)}"></label>
      </div>
      <p class="note">ゲームのなべや料理の画面で見られる、今の値を入れます(料理チャンスは最大70%)。最初に作るごはんに足します。</p>
      ${ccTargetField()}
    </div>
    <div class="panel run-panel">
      <div class="btnrow" style="margin:0;"><button class="btn primary run-cta" id="rbRun" type="button"${st.done ? " disabled" : ""}>立て直す</button><button class="btn hidden" id="rbCancel" type="button">中止</button></div>
      <div class="progress hidden" id="rbBar"><div></div></div>
      <div class="msg" id="rbMsg"></div>
    </div>`;
    if (bagHere) $("rbBagSlot").appendChild(bagEl);
  }

  // 料理チャンスの目安(T-015):条件(cond.ccTarget)に保存する。結果の各ごはんに、積み上げ(期待値)が届いたかの目印を出すだけで、計算と探索には使わない。
  // 週はじめの予定か立て直しの結果の編成に、大成功の確率を上げる子(料理チャンスなど)がいるときだけ出す
  let tgtNote = "";
  function ccTargetField() {
    const plan = S().result && S().result.result;
    if (!PKO.resultHasCc(plan) && !PKO.resultHasCc(R().result)) return "";
    const v = PKO.normCcTarget(S().cond.ccTarget);
    return `<label class="field" style="margin-top:8px;"><span>ここまで貯めたい料理チャンスの目安(%)</span><input type="number" min="0" max="${PKO.CC_TARGET_MAX}" step="1" inputmode="numeric" data-rbtgt value="${esc(v)}" placeholder="空欄で目安なし"></label>
      <p class="note" id="rbTgtNote">${tgtNote || `結果の各ごはんで、ごはんの前の積み上げ(期待値)が目安に届いたところに目印を出します。表示だけで、計算は変わりません。上限は${PKO.CC_TARGET_MAX}%です。`}</p>`;
  }

  function renderResult() {
    const host = $("rebuildResultHost"), x = R();
    if (!x.result) { host.innerHTML = ""; return; }
    const r = x.result, rb = r.rebuild, plan = S().result && S().result.result;
    const pt = rb.planTotal;
    const cmp = `<div class="panel rb-compare">
      <h2>予定と見比べる</h2>
      <div class="kv"><span>週はじめの予定(結果のタブ)の週合計</span><b>${plan ? fmt(plan.total) : "まだありません"}</b></div>
      <div class="kv"><span>予定の編成のまま、${esc(mealName(rb.startMeal))}から続けたとき</span><b>${pt != null ? fmt(pt) : "出せません"}</b></div>
      <div class="kv"><span>立て直し(${esc(mealName(rb.startMeal))}から)</span><b>${fmt(r.total)}</b></div>
      ${pt != null ? `<div class="kv"><span>立て直しで増える分</span><b>${r.total - pt >= 0 ? "+" : ""}${fmt(r.total - pt)}(${pt > 0 ? ((r.total / pt - 1) * 100).toFixed(1) : "0.0"}%)</b></div>` : `<p class="note">週はじめの予定がないか、予定に入っていた子が今の候補にいないため、予定のままの見込みは出せません。</p>`}
      <p class="note">どちらも、同じ始まり・同じ在庫・元気100で計算した見込みです。計算日時 ${new Date(r.at).toLocaleString("ja-JP")}</p>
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
    $("rbRun").disabled = true; $("rbCancel").classList.remove("hidden");
    $("rbBar").classList.remove("hidden"); $("rbBar").firstElementChild.style.width = "0%";
    setMsg("準備しています…");
    const t0 = Date.now();
    const finish = () => { $("rbRun").disabled = false; $("rbCancel").classList.add("hidden"); $("rbBar").classList.add("hidden"); };
    PKO.runOptimizer({ candidates: cands, cond: S().cond, recipeLv: S().recipeLv, stock: S().stock,
      rebuild: { meal: st.m, cooked: !!x.cooked, cc: Number(x.cc) || 0, pot: Number(x.pot) || 0, stock, planSched } }, {
      onProgress: (p, m) => { $("rbBar").firstElementChild.style.width = Math.round(p * 100) + "%"; setMsg(`${m}(${Math.round(p * 100)}%)`); },
      onDone: result => {
        finish();
        x.result = result; x.savedAt = Date.now();
        save();
        setMsg(`計算しました(${((Date.now() - t0) / 1000).toFixed(0)}秒)`, "ok");
        view.manual = null; renderResult();
      },
      onError: (m, stack) => { finish(); setMsg("計算できませんでした:" + m, "ng"); if (stack) console.warn(stack); }
    });
  }

  // 食材の画面の読み取り(js/ui/scan.js)で、今の在庫に反映したとき
  PKO.setRebuildStock = function (stock) {
    R().stock = Object.assign({}, stock); save(); renderForm();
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
        save(); $("rbStockTotal").textContent = `合計 ${fmt(stockTotal())} 個`; return;
      }
      const k = t.dataset.rb;
      if (!k) return;
      if (k === "auto") {
        x.auto = t.checked;
        if (!x.auto) { const g = PKO.gameMealAt(new Date()); x.d = g.d; x.k = g.k; }   // 手で選ぶときは、今の時間帯から始める
      } else if (k === "cooked") x.cooked = t.checked;
      else if (k === "d" || k === "k") x[k] = Number(t.value);
      else if (k === "cc") x.cc = Math.min(70, Math.max(0, Math.floor(Number(t.value) || 0)));
      else if (k === "pot") x.pot = Math.max(0, Math.floor(Number(t.value) || 0));
      save(); renderForm();
    });
    host.addEventListener("click", ev => {
      const id = ev.target.id;
      if (id === "rbRun") run();
      else if (id === "rbCancel") { if (PKO.cancelOptimizer()) setMsg("中止しました"); $("rbRun").disabled = false; $("rbCancel").classList.add("hidden"); $("rbBar").classList.add("hidden"); }
      else if (id === "rbCopyStock") { const s = {}; for (const n of ING_NAMES) { const v = Math.max(0, Math.floor(Number(S().stock[n]) || 0)); if (v) s[n] = v; } PKO.setRebuildStock(s); }
      else if (id === "rbClearStock") PKO.setRebuildStock({});
    });
    renderForm(); renderResult();
    // 時刻で始まりを決めるときは、時間帯が変わったら入力の欄も合わせる(結果のタブと同じ1分ごとの見回り)
    let last = startOf().m;
    setInterval(() => { if (!R().auto) return; const m = startOf().m; if (m !== last) { last = m; if (!$("rbRun") || !$("rbRun").disabled) renderForm(); } }, 60 * 1000);
    PKO.on("cond", () => { if ($("tab_rebuild").classList.contains("hidden")) renderResult(); });
    PKO.on("result", () => { if (!$("rbRun") || !$("rbRun").disabled) renderForm(); });   // 週はじめの予定が変わったら、料理チャンスの目安の欄を出すかを決め直す
  };
})();

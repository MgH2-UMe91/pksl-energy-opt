/* おてブカウンター画面(フェーズ2-A):右上メニュー・条件タブ「持ち越し」から開く専用ダイアログ */
(function () {
  "use strict";
  const PKO = window.PKO, S = () => PKO.state, $ = id => document.getElementById(id), esc = s => PKS.esc(s);
  const fmt = v => Math.round(v).toLocaleString("ja-JP");

  let msgText = "", msgCls = "";
  let mergePresetOpen = false;
  let supportTargets = {};   // activatorId -> selected target member id

  function getState() {
    if (!S().otebu) S().otebu = PKO.normalizeOtebu(PKO.load("otebu", null), S().box);
    return S().otebu;
  }
  function saveState() {
    PKO.save("otebu", getState());
    PKO.emit("otebu");
  }
  function setMsg(text, cls) {
    msgText = text || "";
    msgCls = cls || "";
    // 読み上げ用:描き直しで消えない場所に、結果のメッセージを入れる
    const live = $("otebuLive");
    if (live) live.textContent = msgText;
  }
  const maskedNow = () => !!(PKO.isMaskSpecies && PKO.isMaskSpecies());
  // 履歴の説明:id から、いまの隠す設定に合わせて名前を作る
  function histText(h) {
    const box = S().box || [];
    return PKO.otebuHistText(h, id => { const e = box.find(b => b.id === id); return e ? dispName(e) : ""; }, maskedNow());
  }
  const idName = id => { const e = (S().box || []).find(b => b.id === id); return dispName(e); };

  // ---- 描き直しのあとも、押したボタンのフォーカスと画面の位置を残す ----
  function focusSelectorOf(el) {
    if (!el || el === document.body) return "";
    if (el.id) return "#" + CSS.escape(el.id);
    const parts = [];
    for (const a of el.attributes) {
      if (a.name.startsWith("data-otebu") || a.name === "data-delta" || a.name === "data-to-active") parts.push(`[${a.name}="${CSS.escape(a.value)}"]`);
    }
    return parts.length ? el.tagName.toLowerCase() + parts.join("") : "";
  }
  function scrollersOf(body) {
    const list = [];
    for (let n = body; n; n = n.parentElement) list.push(n);
    return list.map(n => [n, n.scrollTop, n.scrollLeft]);
  }
  // ---- 描き直しは、要素を作り直さず、変わるところだけを書き換える ----
  // 指で操作すると、「入力欄から外れる(回数を確定)」→「押した」の順に進む。ここで全体を作り直すと、押しかけたボタンが消えて押した分が効かない。
  // 同じ並びの要素はそのまま残して、数字・文字・無効の状態・幅だけを書き換える(キーボード・マウス・指・ペンのどれでも同じ)
  const keyOfNode = n => (n.nodeType === 1 ? (n.getAttribute("data-oid") || "") : "");
  function syncAttrs(a, b) {
    for (const at of [...a.attributes]) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
    for (const at of b.attributes) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
  }
  function syncNode(a, b) {
    if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    syncAttrs(a, b);
    if (a.tagName === "INPUT") {
      if (a.type === "checkbox") a.checked = b.hasAttribute("checked");
      else if (a !== document.activeElement && a.value !== (b.getAttribute("value") || "")) a.value = b.getAttribute("value") || "";
    }
    syncChildren(a, b);
    if (a.tagName === "SELECT" && a !== document.activeElement) {
      const want = [...b.options].find(o => o.hasAttribute("selected"));
      if (want && a.value !== want.value) a.value = want.value;
    }
  }
  function syncChildren(a, b) {
    const bKids = [...b.childNodes];
    const keyed = new Map();
    for (const n of a.childNodes) { const k = keyOfNode(n); if (k) keyed.set(k, n); }
    bKids.forEach((nb, i) => {
      const k = keyOfNode(nb), cur = a.childNodes[i] || null;
      if (k && keyed.has(k)) {
        const na = keyed.get(k);
        if (na !== cur) a.insertBefore(na, cur);
        syncNode(na, nb);
      } else if (cur && !keyOfNode(cur) && !k && cur.nodeType === nb.nodeType && (cur.nodeType !== 1 || cur.tagName === nb.tagName)) {
        syncNode(cur, nb);
      } else {
        a.insertBefore(nb, cur);
      }
    });
    while (a.childNodes.length > bKids.length) a.removeChild(a.lastChild);
  }
  function morphInto(host, html) {
    const tmp = document.createElement("div");
    tmp.innerHTML = html;
    syncChildren(host, tmp);
  }

  // 入力欄の数字を、保存した回数に合わせる(フォーカスが残っていても。範囲外の数は丸めた値になる)
  function writeBackHelps() {
    const st = getState();
    for (const inp of document.querySelectorAll("#otebuDlgBody [data-otebu-helps]")) {
      const m = st.members.find(x => x.id === inp.dataset.otebuHelps);
      if (m && inp.value !== String(m.helps)) inp.value = String(m.helps);
    }
  }
  function renderKeepingView() {
    const body = $("otebuDlgBody");
    if (!body) return;
    const ae = document.activeElement;
    const inBody = ae && body.contains(ae);
    const sel = inBody ? focusSelectorOf(ae) : "";
    const card = inBody && ae.closest ? ae.closest("[data-oid]") : null;
    const cardId = card ? card.dataset.oid : "";
    const scr = scrollersOf(body), winY = window.scrollY;
    render();
    writeBackHelps();
    for (const [n, t, l] of scr) { if (n.scrollTop !== t) n.scrollTop = t; if (n.scrollLeft !== l) n.scrollLeft = l; }
    if (window.scrollY !== winY) window.scrollTo(window.scrollX, winY);
    if (!inBody) return;
    let target = null;
    if (sel) { try { target = body.querySelector(sel); } catch (e) { target = null; } }
    if (target && target.disabled) target = null;
    if (!target && cardId) target = body.querySelector(`[data-oid="${CSS.escape(cardId)}"] button:not([disabled])`);
    if (!target) target = body.querySelector("button:not([disabled])");
    if (target) { try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); } }
  }

  // ---- 打ち込んだ回数を、ボタンを押す前に必ず反映する ----
  function commitHelpsInputs() {
    const st = getState();
    let changed = false;
    for (const inp of document.querySelectorAll("#otebuDlgBody [data-otebu-helps]")) {
      const id = inp.dataset.otebuHelps;
      if (PKO.otebuSetHelps(st, id, inp.value, "手動入力", { t: "input", a: id })) changed = true;
    }
    if (changed) saveState();
    return changed;
  }

  // ---- 選ぶ確認(OK/キャンセルでは足りないとき) ----
  function askChoice(text, options) {
    return new Promise(resolve => {
      const dlg = document.createElement("dialog");
      dlg.className = "card-dlg otebu-choice-dlg";
      dlg.setAttribute("aria-label", "確認");
      dlg.innerHTML = `<p class="note otebu-choice-text">${esc(text)}</p>
        <div class="otebu-choice-btns">${options.map((o, i) => `<button type="button" class="btn${o.primary ? " primary" : ""}${o.danger ? " danger" : ""}" data-ch="${i}">${esc(o.label)}</button>`).join("")}
        <button type="button" class="btn" data-ch="-1">やめる</button></div>`;
      let done = false;
      const finish = v => { if (done) return; done = true; if (dlg.open) dlg.close(); dlg.remove(); resolve(v); };
      dlg.addEventListener("click", ev => { const b = ev.target.closest("[data-ch]"); if (b) finish(Number(b.dataset.ch)); });
      dlg.addEventListener("cancel", () => finish(-1));
      dlg.addEventListener("close", () => finish(-1));
      document.body.appendChild(dlg);
      dlg.showModal();
    });
  }
  const ingsText = obj => {
    const e = Object.entries(obj || {}).filter(([, v]) => v > 0);
    return e.slice(0, 4).map(([k, v]) => `${k}×${v}`).join("、") + (e.length > 4 ? `ほか${e.length - 4}種` : "");
  };
  const overlapNames = (a, b) => Object.keys(a || {}).filter(k => a[k] > 0 && b && b[k] > 0);
  // 備蓄パターンに、前にここから合算保存した食材が、いまも入っているものを返す(知らせを出すためだけに使う記録)。
  // パターンを手で直して減っているときは、入っているとはみなさない
  function mergedInPatterns(st, ingCounts, onlySlot) {
    const sp = S().stockPresets, out = [];
    for (const g of st.merged || []) {
      if (onlySlot != null && g.slot !== onlySlot) continue;
      const slot = sp && sp.slots ? sp.slots[g.slot] : null;
      if (!slot) continue;
      const ov = overlapNames(g.ings, ingCounts).filter(k => (Number(slot.stock && slot.stock[k]) || 0) >= g.ings[k]);
      if (ov.length) out.push({ slot: g.slot, name: slot.name, ov });
    }
    return out;
  }
  // 知らせて「このまま進める」「やめる」を選んでもらう。進める=true。何も書き換えない
  async function askProceed(text) {
    return (await askChoice(text, [{ label: "このまま進める", primary: true }])) === 0;
  }

  function dispName(entry) {
    if (!entry) return "?";
    return PKO.formatPokeName ? PKO.formatPokeName(entry, { hasLevel: false }) : (entry.label || entry.p || "?");
  }
  function skillBadgeHtml(r) {
    const sk = r.rawSk;
    if (sk.kind === "boost") return `<span class="otebu-tag is-boost">⚡ おてブ Lv${r.cand.sl}</span>`;
    if (sk.kind === "helpSup") {
      const lbl = /カバー/.test(r.cand.skillType || "") ? "おてカバ" : "おてサポ";
      return `<span class="otebu-tag is-sup">🤝 ${lbl} Lv${r.cand.sl}</span>`;
    }
    return "";
  }

  function memberCardHtml(r, isBench) {
    const nm = dispName(r.entry);
    const favTag = r.cand.isFav ? '<span class="otebu-tag is-fav">好物</span>' : "";
    const pctStr = r.pct.toFixed(1);
    const progNote = r.isFull
      ? `<b class="otebu-full-lbl">🎉 上限999個到達！</b>（超過分は切り捨て）`
      : `予想 <b>${Math.round(r.rawItems)}</b> / 999個 · あと約<b>${fmt(r.remHelps)}</b>回${r.remBoosts != null ? `（おてブ約${fmt(r.remBoosts)}回）` : ""}`;
    const normNote = r.normalItems > 0 ? `<span class="otebu-norm-pill">+通常枠 ${r.normalItems}個</span>` : "";
    // 食材の行は、0回でも同じ高さをいつも空けておく(回数を入れて行が出ても、下のカードが動かない)
    const ingHtml = `<div class="otebu-mem-ings">${r.ings.map(it => `<span class="whistle-mini-chip" title="${esc(it.name)}">${PKO.ingEmoji(it.name)}<b>×${it.count || it.raw.toFixed(1)}</b></span>`).join("")}</div>`;
    return `<div class="otebu-mem${isBench ? " is-bench" : ""}${r.isFull ? " is-full" : ""}" data-oid="${esc(r.id)}">
      <div class="otebu-mem-top">
        <div class="otebu-mem-info">
          <b class="otebu-mem-name">${esc(nm)}</b>
          ${skillBadgeHtml(r)}${favTag}
        </div>
        <div class="otebu-mem-btns">
          <button type="button" class="btn small otebu-mv-btn" data-otebu-toggle="${esc(r.id)}" data-to-active="${isBench ? "1" : "0"}">${isBench ? "場に出す" : "控えへ"}</button>
          <button type="button" class="btn small danger otebu-del-btn" data-otebu-del="${esc(r.id)}" aria-label="${esc(nm)}を外す">✕</button>
        </div>
      </div>
      <div class="otebu-ctrl-row">
        <div class="otebu-stepper">
          <button type="button" class="btn small otebu-step" data-otebu-step="${esc(r.id)}" data-delta="-1" aria-label="1回減らす"${r.helps <= 0 ? " disabled" : ""}>−</button>
          <input type="number" class="otebu-helps-inp" min="0" max="9999" step="1" inputmode="numeric" data-otebu-helps="${esc(r.id)}" value="${r.helps}" aria-label="${esc(nm)}の貯蓄回数">
          <span class="otebu-unit">回</span>
          <button type="button" class="btn small otebu-step" data-otebu-step="${esc(r.id)}" data-delta="1" aria-label="1回増やす">＋</button>
        </div>
        <div class="otebu-mem-e">
          <span class="note">きのみ</span>
          <b>${fmt(r.berryEnergy)}</b>
        </div>
      </div>
      <div class="otebu-prog-wrap">
        <div class="otebu-prog-track" aria-hidden="true"><div class="otebu-prog-fill${r.isFull ? " is-full" : ""}" style="width:${pctStr}%"></div></div>
        <div class="otebu-prog-meta"><span>${progNote}</span>${normNote}</div>
      </div>
      ${ingHtml}
    </div>`;
  }

  function render() {
    const body = $("otebuDlgBody");
    if (!body) return;
    const st = getState();
    const box = S().box || [];
    const cond = S().cond || PKO.defaultCond();
    const calc = PKO.otebuCalc(st, box, cond, S().recipeLv);
    const modeName = (PKO.MODES.find(m => m[0] === cond.mode) || [, "ワカクサ本島"])[1];
    const lastHist = st.history.length ? st.history[st.history.length - 1] : null;

    // 備蓄6パターンのうち、現在選択中以外の5枠を合算保存先に並べる
    const sp = S().stockPresets;
    const curSlotName = sp && sp.slots && sp.slots[sp.active] ? sp.slots[sp.active].name : "現在の備蓄";
    const mergeTargets = sp && Array.isArray(sp.slots)
      ? sp.slots.map((slot, i) => ({ slot, i })).filter(x => x.i !== sp.active)
      : [];

    const mergeSubHtml = mergePresetOpen && mergeTargets.length
      ? `<div class="otebu-merge-sub">
          <span class="note" style="margin:0;">「${esc(curSlotName)}」＋おてブ回収食材を保存する先（元の備蓄は上書きしません）：</span>
          <div class="sp-copy-targets">
            ${mergeTargets.map(({ slot, i }) => `<button type="button" class="btn small" data-otebu-merge-slot="${i}">${esc(slot.name)} (${PKO.stockTotalCount(slot.stock)}個)</button>`).join("")}
            <button type="button" class="btn small" data-otebu-act="closeMergePreset">閉じる</button>
          </div>
        </div>`
      : "";

    // 食材の欄は高さを固定(1行。多いときは横にスクロール)。回数を入れて食材が出ても、下のボタンの位置が動かないようにする
    const ingChipsHtml = `<div class="otebu-ing-slot">${calc.ingList.length
      ? `<div class="extra-chips otebu-ing-chips">${calc.ingList.map(it => `<span class="extra-chip" title="${esc(it.name)} (期待値 ${it.raw.toFixed(1)}個)">${PKO.ingEmoji(it.name)}<b>×${fmt(it.count)}</b></span>`).join("")}</div>`
      : `<p class="note otebu-ing-empty">回収見込み食材はまだありません</p>`}</div>`;

    // ワンタップ発動ボタン群
    const boostBtns = calc.boosts.map(b => {
      const nm = dispName(b.entry);
      return `<button type="button" class="btn primary otebu-fire-btn" data-otebu-boost="${esc(b.id)}">
        <span>⚡ おてブ発動（${esc(nm)} · ${esc(b.boostType)}${b.speciesCount}種）</span>
        <b>場の全員 +${b.helps}回</b>
      </button>`;
    }).join("");

    const supRows = calc.supports.map(s => {
      const nm = dispName(s.entry);
      const skLbl = /カバー/.test(s.skillType) ? "おてカバ" : "おてサポ";
      const curTgt = supportTargets[s.id] && calc.active.some(a => a.id === supportTargets[s.id])
        ? supportTargets[s.id]
        : (calc.active[0] ? calc.active[0].id : "");
      supportTargets[s.id] = curTgt;
      return `<div class="otebu-sup-row">
        <select class="otebu-sup-sel" data-otebu-sup-tgt="${esc(s.id)}" aria-label="${esc(nm)}の対象メンバー">
          ${calc.active.map(a => `<option value="${esc(a.id)}"${a.id === curTgt ? " selected" : ""}>対象: ${esc(dispName(a.entry))}</option>`).join("")}
        </select>
        <button type="button" class="btn small primary otebu-sup-btn" data-otebu-sup="${esc(s.id)}">🤝 ${skLbl} +${s.helps}回</button>
      </div>`;
    }).join("");

    const triggerBody = (boostBtns || supRows)
      ? `<div class="otebu-fire-list">${boostBtns}${supRows}</div>`
      : `<p class="note" style="margin:0;">場におてつだいブースト／おてつだいサポートS／おてつだいカバーS持ちを入れると、ワンタップ加算ボタンが表示されます。</p>`;

    // 未登録のBOXポケモン(おてブ・おてサポ・おてカバを先頭に、次にLv順)
    const regIds = new Set(st.members.map(m => m.id));
    const setTmp = PKO.otebuPrepSet(cond, S().recipeLv);
    const addable = box.filter(e => !regIds.has(e.id)).map(e => {
      const c = PKO.nitoPrep ? PKO.nitoPrep(e, setTmp) : null;
      const sk = c && c.skTab && c.skTab[c.sl] ? c.skTab[c.sl] : c;
      const prio = sk && sk.kind === "boost" ? 2 : (sk && sk.kind === "helpSup" ? 1 : 0);
      const tag = prio === 2 ? " [おてブ]" : prio === 1 ? (/カバー/.test((c && c.skillType) || "") ? " [おてカバ]" : " [おてサポ]") : "";
      return { e, prio, tag };
    }).sort((a, b) => (b.prio - a.prio) || (b.e.lv - a.e.lv) || PKO.compareByLevel(a.e, b.e));

    const addSection = !box.length
      ? `<p class="note">BOXにポケモンを登録すると、ここからメンバーを追加できます。</p>`
      : addable.length
        ? `<div class="otebu-add-row">
            <select id="otebuAddSel" aria-label="BOXからメンバーを選ぶ">
              ${addable.map(({ e, tag }) => `<option value="${esc(e.id)}">${esc(dispName(e))}${PKO.isMaskSpecies && PKO.isMaskSpecies() ? "" : ` (${esc(e.p)} Lv.${e.lv})`}${tag}</option>`).join("")}
            </select>
            <button type="button" class="btn primary small" id="otebuAddBtn">＋ 追加</button>
          </div>`
        : `<p class="note">BOXのポケモンはすべて登録済みです。</p>`;

    morphInto(body, `
      <div class="otebu-summary">
        <div class="otebu-ctx">${esc(modeName)} · 島ボ +${calc.fieldPct}%${cond.camp ? " · キャンプ" : ""}</div>
        <div class="otebu-kpis">
          <div class="otebu-kpi">
            <span class="otebu-kpi-lbl">繰り越しきのみエナジー</span>
            <b class="otebu-kpi-num">${fmt(calc.totalBerryEnergy)}</b>
            <small class="note">きのみ 約${fmt(calc.totalBerries)}個</small>
          </div>
          <div class="otebu-kpi">
            <span class="otebu-kpi-lbl">回収見込み食材</span>
            <b class="otebu-kpi-num">${fmt(calc.totalIngCount)}<small>個</small></b>
            <small class="note">${calc.ingList.length}種類（場のメンバー合計）</small>
          </div>
        </div>
        ${ingChipsHtml}
        <div class="otebu-link-acts">
          <button type="button" class="btn primary small" data-otebu-act="applyBoost"${calc.totalBerryEnergy <= 0 ? " disabled" : ""}>持ち越しエナジーに反映</button>
          <button type="button" class="btn small" data-otebu-act="applyCarryIngs"${calc.totalIngCount <= 0 ? " disabled" : ""}>2食目(月曜昼)以降の追加食材にセット</button>
          ${mergeTargets.length ? `<button type="button" class="btn small${mergePresetOpen ? " is-on" : ""}" data-otebu-act="toggleMergePreset"${calc.totalIngCount <= 0 ? " disabled" : ""}>備蓄パターンに合算保存</button>` : ""}
        </div>
        ${mergeSubHtml}
        <div class="msg otebu-msgbox ${esc(msgCls)}" id="otebuMsg" aria-hidden="true">${esc(msgText)}</div>
      </div>

      <div class="otebu-triggers">
        <div class="otebu-sec-head">
          <h3>スキル発動を記録</h3>
          <div class="otebu-hist-acts">
            <button type="button" class="btn small" data-otebu-act="undo"${!lastHist ? " disabled" : ""}${lastHist ? ` title="直前: ${esc(histText(lastHist))}"` : ""}>↩ 1回戻す</button>
            <button type="button" class="btn small danger" data-otebu-act="reset"${!st.members.some(m => m.helps > 0) ? " disabled" : ""}>リセット</button>
          </div>
        </div>
        ${triggerBody}
      </div>

      <div class="otebu-opt-box">
        <label class="switch-row"><span>通常所持枠がいっぱいの前提で加算</span><input type="checkbox" class="sw-input" id="otebuNormalInv"${st.includeNormalInv ? " checked" : ""}><span class="sw-track" aria-hidden="true"></span></label>
        <p class="note" style="margin:2px 0 0;">貯蓄回数があるメンバーに通常所持枠（満タン分）を上乗せします（999個上限とは別枠）。合計には「場（最大5体）」を集計します。</p>
      </div>

      <div class="otebu-sec">
        <div class="otebu-sec-head">
          <h3>場に出ているメンバー <span class="pill pill-accent">${calc.active.length} / ${PKO.OTEBU_ACTIVE_MAX}体</span></h3>
        </div>
        <div class="otebu-list">
          ${calc.active.length ? calc.active.map(r => memberCardHtml(r, false)).join("") : '<p class="note">下の「メンバーを追加」からBOXのポケモンを選んでください。</p>'}
        </div>
      </div>

      ${calc.bench.length ? `<div class="otebu-sec">
        <div class="otebu-sec-head">
          <h3>控え（一時退避・回数保持） <span class="pill">${calc.bench.length}体</span></h3>
        </div>
        <div class="otebu-list">
          ${calc.bench.map(r => memberCardHtml(r, true)).join("")}
        </div>
      </div>` : ""}

      <div class="otebu-sec otebu-add-box">
        <h3>BOXからメンバーを追加</h3>
        ${addSection}
      </div>
    `);
  }

  async function onClick(ev) {
    // 打ち込んだ回数が先に入った状態で、押したボタンの動きを始める
    commitHelpsInputs();
    const st = getState();
    const box = S().box || [];
    const cond = S().cond || PKO.defaultCond();

    const addBtn = ev.target.closest("#otebuAddBtn");
    if (addBtn) {
      const sel = $("otebuAddSel");
      if (!sel || !sel.value) return;
      const r = PKO.otebuAddMember(st, sel.value, box);
      if (r.ok) {
        saveState();
        setMsg(r.active ? "場にメンバーを追加しました" : "場が5体のため控えに追加しました", "ok");
        renderKeepingView();
      }
      return;
    }

    const boostBtn = ev.target.closest("[data-otebu-boost]");
    if (boostBtn) {
      const id = boostBtn.dataset.otebuBoost;
      const calc = PKO.otebuCalc(st, box, cond, S().recipeLv);
      const b = calc.boosts.find(x => x.id === id);
      if (!b || !b.helps || !calc.active.length) return;
      const deltas = calc.active.map(a => ({ id: a.id, delta: b.helps }));
      PKO.otebuApplyDeltas(st, deltas, `おてブ(+${b.helps}回)`, { t: "boost", a: b.id, n: b.helps });
      saveState();
      setMsg(`場の${calc.active.length}体に +${b.helps}回 を加算しました（${b.boostType}${b.speciesCount}種）`, "ok");
      renderKeepingView();
      return;
    }

    const supBtn = ev.target.closest("[data-otebu-sup]");
    if (supBtn) {
      const id = supBtn.dataset.otebuSup;
      const calc = PKO.otebuCalc(st, box, cond, S().recipeLv);
      const s = calc.supports.find(x => x.id === id);
      const sel = document.querySelector(`#otebuDlgBody [data-otebu-sup-tgt="${CSS.escape(id)}"]`);
      const tgtId = (sel && sel.value) || supportTargets[id];
      const tgt = calc.active.find(a => a.id === tgtId);
      if (!s || !tgt || !s.helps) return;
      PKO.otebuApplyDeltas(st, [{ id: tgt.id, delta: s.helps }], `おてサポ(+${s.helps}回)`, { t: "sup", a: s.id, b: tgt.id, n: s.helps });
      saveState();
      setMsg(`${dispName(tgt.entry)} に +${s.helps}回 を加算しました`, "ok");
      renderKeepingView();
      return;
    }

    const stepBtn = ev.target.closest("[data-otebu-step]");
    if (stepBtn) {
      const id = stepBtn.dataset.otebuStep;
      const delta = Number(stepBtn.dataset.delta) || 0;
      if (PKO.otebuApplyDeltas(st, [{ id, delta }], `${delta > 0 ? "+" : ""}${delta}回`, { t: "step", a: id, n: delta })) {
        saveState();
        setMsg("", "");
        renderKeepingView();
      }
      return;
    }

    const togBtn = ev.target.closest("[data-otebu-toggle]");
    if (togBtn) {
      const id = togBtn.dataset.otebuToggle;
      const toActive = togBtn.dataset.toActive === "1";
      const r = PKO.otebuSetActive(st, id, toActive, box);
      if (!r.ok && r.reason === "full") {
        setMsg("場に出せるのは最大5体までです。先に場のメンバーを控えにしてください", "ng");
        renderKeepingView();
        return;
      }
      saveState();
      setMsg(toActive ? "場に出しました（貯蓄回数は保持しています）" : "控えに移動しました（貯蓄回数は保持しています）", "ok");
      renderKeepingView();
      return;
    }

    const delBtn = ev.target.closest("[data-otebu-del]");
    if (delBtn) {
      const id = delBtn.dataset.otebuDel;
      const m = st.members.find(x => x.id === id);
      const entry = box.find(b => b.id === id);
      if (m && m.helps > 0 && !confirm(`「${dispName(entry)}」(貯蓄 ${m.helps}回)をカウンターから外します。よろしいですか？`)) return;
      PKO.otebuRemoveMember(st, id);
      saveState();
      setMsg("", "");
      renderKeepingView();
      return;
    }

    const mergeSlotBtn = ev.target.closest("[data-otebu-merge-slot]");
    if (mergeSlotBtn) {
      const sp = S().stockPresets;
      const toIdx = Number(mergeSlotBtn.dataset.otebuMergeSlot);
      if (!sp || !sp.slots || !sp.slots[toIdx] || toIdx === sp.active) return;
      const dst = sp.slots[toIdx];
      const dstCnt = PKO.stockTotalCount(dst.stock);
      const calc = PKO.otebuCalc(st, box, cond, S().recipeLv);
      // ここから先は、全部に答えるまで何も書き換えない(途中でやめたら何も変わらない)
      if (dstCnt > 0 && !confirm(`「${dst.name}」(合計${dstCnt}個)を上書きして合算保存します。よろしいですか？`)) return;
      const notes = [];
      const ov = overlapNames(calc.ingCounts, S().cond.carryIngs);
      if (ov.length) notes.push(`2食目以降の追加食材にも、同じ食材(${ov.join("、")})が入っています。このまま合算保存すると、このパターンを選んだときに二重に数えます。追加食材は、条件タブの「備蓄」にある追加食材で消せます。`);
      const src = sp.slots[sp.active];
      const already = mergedInPatterns(st, calc.ingCounts, sp.active);
      if (already.length) notes.push(`いま選んでいる備蓄パターン「${src ? src.name : ""}」には、前におてブの分(${already[0].ov.join("、")})を合算保存してあります。これを元にさらに足すと、おてブの分が2回入ります。そのパターンの食材は、条件タブの「備蓄」で直せます。`);
      if (notes.length && !(await askProceed(notes.join("\n\n") + "\n\n押した操作(合算保存)だけを行い、ほかは変えません。"))) return;
      const merged = PKO.mergeStockWithOtebu(S().stock, calc.ingCounts);
      dst.stock = merged;
      st.merged = (st.merged || []).filter(g => g.slot !== toIdx).concat([{ slot: toIdx, ings: PKO.sanitizeCarryIngs(calc.ingCounts) }]);
      saveState();
      PKO.save("stockPresets", sp);
      PKO.emit("stock");
      PKO.emit("condRerender");   // 条件タブの備蓄パターンの個数を新しくする
      mergePresetOpen = false;
      setMsg(`「${dst.name}」に合算保存しました（合計 ${PKO.stockTotalCount(merged)}個。元の備蓄はそのままです）`, "ok");
      renderKeepingView();
      return;
    }

    const actBtn = ev.target.closest("[data-otebu-act]");
    if (!actBtn) return;
    const act = actBtn.dataset.otebuAct;
    if (act === "undo") {
      const r = PKO.otebuUndo(st);
      if (r.ok) {
        saveState();
        const tx = histText(r);
        setMsg(tx ? `「${tx}」を取り消しました` : "1回戻しました", "ok");
        renderKeepingView();
      }
      return;
    }
    if (act === "reset") {
      const curBoost = Math.max(0, Number(cond.carryBoost) || 0), curIngs = PKO.carryIngsTotal(cond.carryIngs);
      let clearCond = false;
      if (curBoost > 0 || curIngs > 0) {
        // 条件に入れた持ち越しエナジー・追加食材が残っているときは、それも消すかを聞く(手で入れた値を黙って消さない)
        const left = [curBoost > 0 ? `持ち越しエナジー ${fmt(curBoost)}` : "", curIngs > 0 ? `追加食材 合計${fmt(curIngs)}個(${ingsText(cond.carryIngs)})` : ""].filter(Boolean).join("、");
        const ch = await askChoice(`登録メンバー全員の貯蓄回数を 0 にリセットします(メンバー登録は残ります)。\n条件には、${left} が残っています。次の週に持ち越さないなら、一緒に消してください。`, [
          { label: "回数だけリセットする(条件に入れた分は残す)", primary: true },
          { label: "条件の持ち越しエナジー・追加食材も消す", danger: true }
        ]);
        if (ch < 0) return;
        clearCond = ch === 1;
      } else if (!confirm("登録メンバー全員の貯蓄回数を 0 にリセットします（メンバー登録は残ります）。よろしいですか？")) return;
      PKO.otebuReset(st);
      st.merged = [];   // 合算保存の記録(知らせを出すためだけのもの)は、リセットで消す
      saveState();
      if (clearCond) {
        S().cond.carryBoost = 0;
        S().cond.carryIngs = {};
        PKO.saveCond();
        PKO.emit("condRerender");
      }
      setMsg(clearCond ? "全員の貯蓄回数をリセットし、条件の持ち越しエナジー・追加食材も消しました" : "全員の貯蓄回数をリセットしました", "ok");
      renderKeepingView();
      return;
    }
    if (act === "applyBoost") {
      const calc = PKO.otebuCalc(st, box, cond, S().recipeLv);
      const curBoost = Math.max(0, Number(S().cond.carryBoost) || 0);
      if (curBoost > 0 && curBoost !== calc.totalBerryEnergy &&
        !confirm(`持ち越しエナジーには、いま ${fmt(curBoost)} が入っています。${fmt(calc.totalBerryEnergy)} に置き換えます。よろしいですか？`)) return;
      S().cond.carryBoost = calc.totalBerryEnergy;
      PKO.saveCond();
      PKO.emit("condRerender");
      setMsg(`持ち越しエナジーに ${fmt(calc.totalBerryEnergy)} を反映しました`, "ok");
      renderKeepingView();
      return;
    }
    if (act === "applyCarryIngs") {
      const calc = PKO.otebuCalc(st, box, cond, S().recipeLv);
      // ここから先は、全部に答えるまで何も書き換えない(途中でやめたら何も変わらない)
      const curIngs = PKO.sanitizeCarryIngs(S().cond.carryIngs);
      const curTotal = PKO.carryIngsTotal(curIngs);
      if (curTotal > 0 && JSON.stringify(curIngs) !== JSON.stringify(PKO.sanitizeCarryIngs(calc.ingCounts)) &&
        !confirm(`追加食材には、いま 合計${fmt(curTotal)}個(${ingsText(curIngs)}) が入っています。合計${fmt(calc.totalIngCount)}個(${ingsText(calc.ingCounts)}) に置き換えます。よろしいですか？`)) return;
      const dup = mergedInPatterns(st, calc.ingCounts);
      if (dup.length) {
        const lines = dup.map(d => `備蓄パターン「${d.name}」(${d.ov.join("、")})`).join("、");
        if (!(await askProceed(`${lines}には、おてブの分として同じ食材を合算保存してあります。追加食材にもセットすると、そのパターンを選んだときに二重に数えます。パターンの食材は、条件タブの「備蓄」で直せます。\n\n押した操作(追加食材にセット)だけを行い、ほかは変えません。`))) return;
      }
      S().cond.carryIngs = Object.assign({}, calc.ingCounts);
      PKO.saveCond();
      PKO.emit("condRerender");
      setMsg(`2食目(月曜昼)以降の追加食材に合計 ${fmt(calc.totalIngCount)}個 をセットしました`, "ok");
      renderKeepingView();
      return;
    }
    if (act === "toggleMergePreset") {
      mergePresetOpen = !mergePresetOpen;
      renderKeepingView();
      return;
    }
    if (act === "closeMergePreset") {
      mergePresetOpen = false;
      renderKeepingView();
      return;
    }
  }

  function onChange(ev) {
    const t = ev.target, st = getState();
    if (t.id === "otebuNormalInv") {
      st.includeNormalInv = t.checked;
      saveState();
      renderKeepingView();
      return;
    }
    if (t.dataset.otebuSupTgt) {
      supportTargets[t.dataset.otebuSupTgt] = t.value;
      return;
    }
    if (t.dataset.otebuHelps) {
      const id = t.dataset.otebuHelps;
      if (PKO.otebuSetHelps(st, id, t.value, "手動入力", { t: "input", a: id })) {
        saveState();
        setMsg("", "");
      }
      renderKeepingView();   // 要素は作り直さず、合計・進み具合・押せるかどうかだけが変わる
      return;
    }
  }

  // 備蓄パターンを別の枠へ写したとき、おてブの分が入っているという記録も写す(記録がなければ、写し先の記録を消すだけ)
  PKO.otebuPatternCopied = function (from, to) {
    const st = getState();
    const g = (st.merged || []).find(x => x.slot === from);
    const next = (st.merged || []).filter(x => x.slot !== to);
    if (g) next.push({ slot: to, ings: Object.assign({}, g.ings) });
    st.merged = next;
    PKO.save("otebu", st);
  };

  // おてブチームに登録している子(場・控え)を entries から返す。BOX 画面の削除を止めるときに使う(まだ読み込んでいなければ、ここで読む)
  PKO.otebuLocked = function (entries) {
    return PKO.otebuLockedEntries(getState(), entries);
  };

  PKO.openOtebuDialog = function () {
    const dlg = $("otebuDlg");
    if (!dlg) return;
    setMsg("", "");
    mergePresetOpen = false;
    render();
    if (!dlg.open && dlg.showModal) dlg.showModal();
  };

  PKO.initOtebu = function () {
    S().otebu = PKO.normalizeOtebu(PKO.load("otebu", null), S().box);
    const body = $("otebuDlgBody");
    if (body) {
      // 読み上げ用の場所(描き直しで消えない)
      if (!$("otebuLive")) { const lv = document.createElement("div"); lv.id = "otebuLive"; lv.className = "visually-hidden"; lv.setAttribute("role", "status"); lv.setAttribute("aria-live", "polite"); body.parentNode.insertBefore(lv, body); }
      body.addEventListener("click", onClick);
      body.addEventListener("change", onChange);
    }
    const rerenderIfOpen = () => {
      const dlg = $("otebuDlg");
      if (dlg && dlg.open) { commitHelpsInputs(); renderKeepingView(); }   // 打ち込み中の回数は、先に保存する
    };
    PKO.on("box", rerenderIfOpen);
    PKO.on("cond", rerenderIfOpen);
    PKO.on("maskSpecies", rerenderIfOpen);
  };
})();

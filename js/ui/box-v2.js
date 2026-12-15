/* BOX の一覧表示(ポケモンHPウィンドウ風 2列カード、グレーアウトで候補ON/OFF、HPバーでげんき調整、チップ+虫眼鏡で詳細絞込) */
(function () {
  "use strict";
  const PKO = window.PKO, S = () => PKO.state, $ = id => document.getElementById(id), esc = s => PKS.esc(s);

  const TYPE_DEFS = [
    { name: "ノーマル",   color: "#9095a0", svg: '<circle cx="12" cy="12" r="5" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="12" cy="12" r="2" fill="currentColor"/>' },
    { name: "ほのお",     color: "#ea5b3e", svg: '<path d="M12.5 3.2c.4 3.1-2.4 4.7-2.4 7.4 0 1.4 1 2.4 2.2 2.4 1.4 0 2.4-1.3 2.3-3.1 2.2 1.6 3.4 4 3.4 6.1a6 6 0 1 1-12 0c0-3.8 2.8-6.4 6.5-12.8z" fill="currentColor"/>' },
    { name: "みず",       color: "#3b8ef0", svg: '<path d="M12 3.2C9.2 7.5 6 11 6 14.5a6 6 0 0 0 12 0C18 11 14.8 7.5 12 3.2z" fill="currentColor"/><path d="M9.4 14.8a2.7 2.7 0 0 0 2.6 2.6" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.6" stroke-linecap="round"/>' },
    { name: "でんき",     color: "#eab308", svg: '<path d="M13.6 2.8 5.8 13h5.1l-1.5 8.2 8.8-10.8h-5.2l.6-7.6z" fill="currentColor"/>' },
    { name: "くさ",       color: "#3ea84f", svg: '<path d="M19.5 4.5C12 4.5 6 8.6 5.5 16.5c-.1 1 .7 2 1.7 2 7.8-.4 12.3-6 12.3-14z" fill="currentColor"/><path d="M7.2 16.8c2.6-2.8 5.8-5.2 9.5-7.2" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.6" stroke-linecap="round"/>' },
    { name: "こおり",     color: "#38b6d6", svg: '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 5l2.5 2 2.5-2M9.5 19l2.5-2 2.5 2M5.5 10.5l2.2-.8-.4-2.3M18.5 13.5l-2.2.8.4 2.3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>' },
    { name: "かくとう",   color: "#d97324", svg: '<g transform="translate(24 0) scale(-1 1)"><rect x="4.6" y="6.2" width="3.1" height="5.4" rx="1.4" fill="currentColor"/><rect x="8.2" y="4.8" width="3.1" height="6.8" rx="1.4" fill="currentColor"/><rect x="11.8" y="5.1" width="3.1" height="6.5" rx="1.4" fill="currentColor"/><rect x="15.4" y="6.6" width="3.1" height="5" rx="1.4" fill="currentColor"/><path d="M5.2 12.6h6.6a1.5 1.5 0 0 1 0 3H8.8a.6.6 0 0 0 0 1.2h3.2a2.7 2.7 0 0 0 2.7-2.7v-1.5h3.5c.4 0 .7.3.7.7v1.8c0 2.7-2.2 4.7-4.9 4.7H9.4c-2.7 0-4.8-2-4.8-4.7v-1.8c0-.4.3-.7.6-.7z" fill="currentColor"/></g>' },
    { name: "どく",       color: "#9b55c9", svg: '<circle cx="9.5" cy="14" r="4.3" fill="currentColor"/><circle cx="16.2" cy="10.2" r="2.7" fill="currentColor"/><circle cx="11.2" cy="6.8" r="1.7" fill="currentColor"/>' },
    { name: "じめん",     color: "#b8893a", svg: '<path d="M3.5 17.5 9.2 8.2l3.6 5 2.7-3.4 5 7.7H3.5z" fill="currentColor"/>' },
    { name: "ひこう",     color: "#6baee8", svg: '<path d="M3.8 18.6C4.8 11.4 10.6 6 20.4 4.6c-.7 3.1-2.8 5.4-6 6.5l4-.2c-1.4 2.5-3.9 4.1-7 4.6l3.3.3c-2.3 2-6 3.1-10.9 2.8z" fill="currentColor"/>' },
    { name: "エスパー",   color: "#e85d8e", svg: '<path d="M3.2 12c2.2-4 5.2-6 8.8-6s6.6 2 8.8 6c-2.2 4-5.2 6-8.8 6s-6.6-2-8.8-6z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/>' },
    { name: "むし",       color: "#8aa326", svg: '<ellipse cx="12" cy="13.5" rx="4.2" ry="5.5" fill="currentColor"/><circle cx="12" cy="6.5" r="2.2" fill="currentColor"/><path d="M9.8 5 7.5 3M14.2 5l2.3-2M7.8 11.5H4.5M19.5 11.5h-3.3M8 15.5l-3 1.5M16 15.5l3 1.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' },
    { name: "いわ",       color: "#9a8f6a", svg: '<path d="M7.5 5.5 15.2 4.5 20 10.2 17.2 18.2 7.2 19 4 12.2z" fill="currentColor"/>' },
    { name: "ゴースト",   color: "#6c4db5", svg: '<path d="M12 4a6.5 6.5 0 0 0-6.5 6.5V19l2.2-1.8 2.1 1.8 2.2-1.8 2.2 1.8 2.1-1.8 2.2 1.8v-8.5A6.5 6.5 0 0 0 12 4z" fill="currentColor"/><circle cx="9.8" cy="10.8" r="1.2" fill="#fff"/><circle cx="14.2" cy="10.8" r="1.2" fill="#fff"/>' },
    { name: "ドラゴン",   color: "#5865d6", svg: '<path fill-rule="evenodd" d="M3.8 5.2 9.4 7.3 8.4 3.4l4 3.5c2.8.1 5.6.9 7.8 2.4l.4 2-2 .2-.7 2.2-1.2-2-1.5.1-.6 1.8-1.1-1.6-2 .8 2.2 2.2 1.5-1.1.7 1.6 2.8.1-1.5 2.1c-2.6 1.1-5.8 1.2-8.4-.1-2.2-1.1-3.4-3.3-3.5-5.9 0-1.2.3-2.3.8-3.3L3.8 5.2zm7.9 3.6 3.5.9-2.8 1.2-.7-2.1z" fill="currentColor"/>' },
    { name: "あく",       color: "#524959", svg: '<path d="M17.5 14.8A6.8 6.8 0 0 1 9.2 6.5a6.8 6.8 0 1 0 8.3 8.3z" fill="currentColor"/>' },
    { name: "はがね",     color: "#738fa3", svg: '<path d="M12 3.5 19 7.5v9l-7 4-7-4v-9z" fill="currentColor"/><circle cx="12" cy="12" r="2.8" fill="#fff"/>' },
    { name: "フェアリー", color: "#df78d6", svg: '<path d="M12 3.2 14.2 9.4 20.5 12l-6.3 2.6L12 20.8l-2.2-6.2L3.5 12l6.3-2.6z" fill="currentColor"/>' }
  ];
  const TYPE_MAP = Object.fromEntries(TYPE_DEFS.map((t, i) => [t.name, Object.assign({ order: i }, t)]));
  PKO.TYPE_MAP = TYPE_MAP;

  const SORTS = [
    { id: "level",   label: "Lv順" },
    { id: "energy",  label: "エナジー順" },
    { id: "sp",      label: "SP順" },
    { id: "added",   label: "新しい順" },
    { id: "cand_lv", label: "候補→Lv順" }
  ];
  const CHIP_FILTERS = [
    { id: "all",   label: "すべて" },
    { id: "cand",  label: "候補のみ" },
    { id: "きのみ", label: "きのみ" },
    { id: "食材",   label: "食材" },
    { id: "スキル", label: "スキル" }
  ];

  let sortBy = "level";
  let chipFlt = "all";
  let filter = { q: "", type: "" };
  let cols = 0;            // 0=自動(スマホ2列/PC3列) | 2 | 3
  let selecting = false;   // 「候補を選ぶ」モード中か
  let pickOrder = null;    // 選択モード中はカードが飛ばないように入った瞬間の順を固定
  let autoMenuOpen = false;
  let msgTimer = 0;

  const limitOf = () => S().cond.candLimit;
  const pokeOf = name => S().db.find(p => p.name === name) || {};
  const genkiOf = e => Number.isFinite(Number(e.genki)) ? Math.min(150, Math.max(0, Math.round(Number(e.genki)))) : 100;
  const genkiColor = g => g >= 81 ? "#22c55e" : g >= 41 ? "#f59e0b" : "#ef4444";

  function loadPrefs() {
    const ui = PKO.load("ui", {}) || {};
    if (ui.boxSort && SORTS.some(s => s.id === ui.boxSort)) sortBy = ui.boxSort;
    if (ui.boxCols === 2 || ui.boxCols === 3) cols = ui.boxCols;
  }
  function savePrefs() {
    const ui = PKO.load("ui", {}) || {};
    ui.boxSort = sortBy;
    ui.boxCols = cols;
    PKO.save("ui", ui);
  }

  function showBoxMsg(text, cls) {
    const m = $("boxV2Msg");
    if (!m) return;
    clearTimeout(msgTimer);
    m.textContent = text;
    m.className = "msg" + (cls ? " " + cls : "");
    if (text) msgTimer = setTimeout(() => { if (m.textContent === text) { m.textContent = ""; m.className = "msg"; } }, 4500);
  }

  function displayName(e) {
    return PKO.formatPokeName ? PKO.formatPokeName(e, { hasLevel: true, boxDisplay: true }) : ((e.label && e.label !== `${e.p} Lv${e.lv}`) ? e.label : e.p);
  }

  function filteredSorted(candSet) {
    const box = S().box;
    const onlyCheck = !!S().checkOnly;
    const q = filter.q.trim().toLowerCase();
    const list = [];
    box.forEach((e, idx) => {
      const poke = pokeOf(e.p);
      const issues = PKO.checkIssues(e, poke);
      const isCand = candSet.has(e.id);
      if (onlyCheck && !issues.length) return;
      if (chipFlt === "cand" && !isCand) return;
      if (["きのみ", "食材", "スキル"].includes(chipFlt) && poke.category !== chipFlt) return;
      if (filter.type && poke.type !== filter.type) return;
      if (q) {
        const ings = PKO.entryIngs(e, poke).join(" ").toLowerCase();
        if (!(e.label || "").toLowerCase().includes(q) && !(e.p || "").toLowerCase().includes(q) && !ings.includes(q)) return;
      }
      list.push({ e, poke, issues, idx, isCand });
    });

    let energyMap = null;
    if (sortBy === "energy" && PKO.nitoStrengthParam && PKO.nitoDailyEnergy) {
      const param = PKO.nitoStrengthParam(S().cond, S().recipeLv);
      energyMap = new Map(list.map(it => [it.e.id, PKO.nitoDailyEnergy(it.e, param)]));
    }

    if (selecting && Array.isArray(pickOrder)) {
      const pos = new Map(pickOrder.map((id, k) => [id, k]));
      list.sort((a, b) => (pos.get(a.e.id) ?? 99999) - (pos.get(b.e.id) ?? 99999));
    } else {
      list.sort((a, b) => {
        if (sortBy === "cand_lv") return (b.isCand - a.isCand) || (b.e.lv - a.e.lv) || PKO.compareByLevel(a.e, b.e);
        if (sortBy === "level") return PKO.compareByLevel(a.e, b.e);
        if (sortBy === "energy" && energyMap) return (energyMap.get(b.e.id) - energyMap.get(a.e.id)) || PKO.compareByLevel(a.e, b.e);
        if (sortBy === "sp") return PKO.compareBySp(a.e, b.e);
        return ((b.e.updatedAt || 0) - (a.e.updatedAt || 0)) || (b.idx - a.idx);
      });
    }
    return list;
  }

  function cardHtml(item) {
    const { e, poke, issues, isCand } = item;
    const g = genkiOf(e);
    const gc = genkiColor(g);
    const gPct = Math.min(100, Math.round(g / 150 * 100));
    const nick = displayName(e);
    const sexHtml = e.sex === "m"
      ? '<span class="hp-sex is-m">♂</span>'
      : e.sex === "f"
        ? '<span class="hp-sex is-f">♀</span>'
        : "";
    const ings = PKO.entryIngs(e, poke);
    const unlocked = e.lv >= 60 ? 3 : e.lv >= 30 ? 2 : 1;
    const ingHtml = [0, 1, 2].map(k => {
      const nm = ings[k] || "";
      const em = nm ? PKO.ingEmoji(nm) : "—";
      return `<span class="hp-ing${k >= unlocked ? " is-lock" : ""}" title="${esc(nm || "未解放")}">${em}</span>`;
    }).join("");
    const isCheck = issues.length > 0;
    const titleAttr = isCheck ? ` title="要確認: ${esc(issues.map(x => x.text).join(" / "))}"` : "";

    return `<div class="hp-card${isCand ? " is-cand" : " is-off"}${isCheck ? " is-check" : ""}" data-id="${esc(e.id)}" role="button" tabindex="0"${titleAttr}>
      <div class="hp-row1">
        <div class="hp-name-wrap"><span class="hp-nick">${esc(nick)}</span>${sexHtml}</div>
        <span class="hp-lv"><small>Lv:</small>${e.lv}</span>
      </div>
      <div class="hp-bar-hit" data-genki-id="${esc(e.id)}" title="タップでげんき調整・詳細編集">
        <div class="hp-capsule">
          <span class="hp-lbl">HP</span>
          <span class="hp-track"><span class="hp-fill" style="width:${gPct}%;background:${gc}"></span></span>
        </div>
        <div class="hp-row3">
          <div class="hp-ings">${ingHtml}</div>
          <span class="hp-num"><b style="color:${gc}">${g}</b><small>/150</small></span>
        </div>
      </div>
    </div>`;
  }

  function openGenkiSheet(entry) {
    const dlg = $("genkiDlg"), body = $("genkiDlgBody");
    if (!dlg || !body || !entry) return;
    const poke = pokeOf(entry.p);
    const ings = PKO.entryIngs(entry, poke).map(n => PKO.ingEmoji(n)).join(" ");
    const curG = genkiOf(entry);
    const gc = genkiColor(curG);
    const shown = displayName(entry);
    const subPrefix = shown !== entry.p ? `${esc(entry.p)} · ` : "";
    body.innerHTML = `
      <div class="gk-sub">${esc(shown)} <span class="note">${subPrefix}Lv.${entry.lv} · ${ings}</span></div>
      <div class="gk-box">
        <div class="gk-top"><span>現在のげんき（立て直しに反映）</span><b id="gkVal" style="color:${gc}">${curG} / 150</b></div>
        <input type="range" id="gkSlider" min="0" max="150" value="${curG}" class="gk-range">
        <div class="gk-presets">${[0, 50, 80, 100, 150].map(v => `<button type="button" class="btn small" data-gkp="${v}">${v}</button>`).join("")}</div>
      </div>
      <div class="btnrow gk-acts">
        <button type="button" class="btn primary" id="gkEditFull">詳細を編集（スキル・性格など）</button>
      </div>`;
    const sl = $("gkSlider"), vl = $("gkVal");
    const apply = v => {
      v = Math.min(150, Math.max(0, Math.round(Number(v) || 0)));
      entry.genki = v;
      entry.updatedAt = Date.now();
      sl.value = v;
      vl.textContent = `${v} / 150`;
      vl.style.color = genkiColor(v);
      PKO.saveBox();
    };
    sl.addEventListener("input", () => apply(sl.value));
    body.querySelectorAll("[data-gkp]").forEach(b => b.addEventListener("click", () => apply(b.dataset.gkp)));
    $("gkEditFull").addEventListener("click", () => { dlg.close(); PKO.openBoxEdit(entry); });
    dlg.showModal();
  }

  function openSearchSheet() {
    const dlg = $("boxSearchDlg"), body = $("boxSearchDlgBody");
    if (!dlg || !body) return;
    body.innerHTML = `
      <div class="bs-wrap">
        <label class="field"><span>ニックネーム・ポケモン名・食材</span>
          <input type="search" id="bsQuery" value="${esc(filter.q)}" placeholder="例: サーナイト / ハーブ">
        </label>
        <div class="bs-sec">タイプ別</div>
        <div class="bs-types">
          <button type="button" class="bs-tbtn${!filter.type ? " is-on" : ""}" data-bst="">指定なし</button>
          ${TYPE_DEFS.map(t => `<button type="button" class="bs-tbtn${filter.type === t.name ? " is-on" : ""}" data-bst="${esc(t.name)}" style="--tc:${t.color}">${esc(t.name)}</button>`).join("")}
        </div>
        <div class="btnrow" style="margin-top:12px;">
          <button type="button" class="btn primary" id="bsApply" style="flex:1;">この条件で絞り込む</button>
          <button type="button" class="btn" id="bsClear">解除</button>
        </div>
      </div>`;
    body.querySelectorAll("[data-bst]").forEach(b => b.addEventListener("click", () => {
      filter.type = b.dataset.bst;
      filter.q = $("bsQuery").value;
      render();
      openSearchSheet();
    }));
    $("bsApply").addEventListener("click", () => { filter.q = $("bsQuery").value; render(); dlg.close(); });
    $("bsClear").addEventListener("click", () => { filter = { q: "", type: "" }; render(); dlg.close(); });
    dlg.showModal();
  }

  function render() {
    const host = $("boxV2");
    if (!host) return;
    const box = S().box;
    const cand = new Set(PKO.selectCandidates(box, limitOf()).map(x => x.id));
    const items = filteredSorted(cand);
    const advCnt = (filter.q.trim() ? 1 : 0) + (filter.type ? 1 : 0);
    const sortLabel = (SORTS.find(s => s.id === sortBy) || SORTS[0]).label;

    const advBar = advCnt ? `
      <div class="box-adv-bar">
        <span>${[filter.type ? `タイプ: ${esc(filter.type)}` : "", filter.q.trim() ? `検索: ${esc(filter.q.trim())}` : ""].filter(Boolean).join(" ／ ")}</span>
        <button type="button" class="linkbtn" data-act="clearAdv">解除</button>
      </div>` : "";

    const autoMenu = autoMenuOpen ? `
      <div class="pko-automenu">
        <button type="button" class="btn small" data-auto="level">レベル順で自動選出</button>
        <button type="button" class="btn small" data-auto="energy">エナジー順で自動選出</button>
        <button type="button" class="btn small" data-sel="all">表示中を全候補</button>
        <button type="button" class="btn small" data-sel="none">表示中を全除外</button>
      </div>` : "";

    const gridCls = cols === 3 ? "hp-grid is-c3" : cols === 2 ? "hp-grid is-c2" : "hp-grid";
    const colsLabel = cols === 3 ? "3列" : cols === 2 ? "2列" : "列:自動";
    const listHtml = !box.length
      ? `<div class="pko-empty">まだ登録がありません。<br>右上の「編集」からスクショ読取・CSV読取・手動追加で登録してください。</div>`
      : !items.length
        ? `<div class="pko-empty">条件に合うポケモンがいません。</div>`
        : `<div class="${gridCls}">${items.map(cardHtml).join("")}</div>`;

    const pickBanner = selecting ? `
      <div class="box-pick-banner" role="status">
        <b>押して候補を切り替え</b>
        <span>カラー＝候補 / グレー＝除外</span>
      </div>` : "";

    const fabHtml = box.length ? `
      <button type="button" class="box-pick-fab${selecting ? " is-done" : ""}" data-act="togglePick" aria-pressed="${selecting ? "true" : "false"}">
        ${selecting
          ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg><span>完了</span>'
          : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 12l3 3 5-6"/></svg><span>候補を選ぶ</span>'}
      </button>` : "";

    host.className = "pko-box-v3" + (selecting ? " is-selecting" : "");
    host.innerHTML = `
      <div class="box-ctrl-row">
        <div class="box-chips">
          ${CHIP_FILTERS.map(c => `<button type="button" class="box-chip${chipFlt === c.id ? " is-on" : ""}" data-chip="${c.id}">${c.label}</button>`).join("")}
          <button type="button" class="box-chip is-search${advCnt ? " is-on" : ""}" data-act="search" aria-label="タイプ・キーワードで検索">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>${advCnt ? `<span>${advCnt}</span>` : ""}
          </button>
        </div>
        <div class="box-sub-acts">
          <button type="button" class="btn small" data-act="sort">⇅ ${esc(sortLabel)}</button>
          <button type="button" class="btn small" data-act="cols">${colsLabel}</button>
          <button type="button" class="btn small${autoMenuOpen ? " is-on" : ""}" data-act="autoMenu">自動で選び直す ▾</button>
        </div>
      </div>
      ${autoMenu}
      ${pickBanner}
      ${advBar}
      ${listHtml}
      ${fabHtml}`;
  }

  function runAutoSelect(mode) {
    const box = S().box, name = mode === "energy" ? "エナジー順" : "レベル順";
    if (!confirm(`今のチェックはリセットされ、${name}の上から${limitOf()}匹が候補になります。選び直しますか?`)) return;
    let cmp = PKO.compareByLevel;
    if (mode === "energy") {
      const param = PKO.nitoStrengthParam(S().cond, S().recipeLv);
      const score = new Map(box.map(e => [e.id, PKO.nitoDailyEnergy(e, param)]));
      cmp = (a, b) => (score.get(b.id) - score.get(a.id)) || PKO.compareByLevel(a, b);
    }
    const n = PKO.autoSelectCandidates(box, limitOf(), cmp);
    autoMenuOpen = false;
    PKO.saveBox();
    showBoxMsg(`${name}で${n}匹を候補にしました`, "ok");
  }

  function onClick(ev) {
    const gkHit = ev.target.closest("[data-genki-id]");
    if (gkHit && !selecting) {
      ev.stopPropagation();
      const entry = S().box.find(x => x.id === gkHit.dataset.genkiId);
      if (entry) openGenkiSheet(entry);
      return;
    }
    const card = ev.target.closest(".hp-card");
    if (card) {
      const id = card.dataset.id;
      if (selecting) {
        const r = PKO.toggleCandidate(S().box, id, limitOf());
        if (r.refused) { showBoxMsg(`候補は${limitOf()}匹までです。先に他の個体を外してください`, "ng"); return; }
        PKO.saveBox();
      } else {
        const entry = S().box.find(x => x.id === id);
        if (entry) PKO.openBoxEdit(entry);
      }
      return;
    }
    const chip = ev.target.closest("button[data-chip]");
    if (chip) { chipFlt = chip.dataset.chip; render(); return; }
    const autoBtn = ev.target.closest("button[data-auto]");
    if (autoBtn) { runAutoSelect(autoBtn.dataset.auto); return; }
    const selBtn = ev.target.closest("button[data-sel]");
    if (selBtn) {
      const cand = new Set(PKO.selectCandidates(S().box, limitOf()).map(x => x.id));
      const shownIds = filteredSorted(cand).map(x => x.e.id);
      if (selBtn.dataset.sel === "all") {
        const r = PKO.setCandidates(S().box, shownIds, true, limitOf());
        PKO.saveBox();
        if (r.refused) showBoxMsg(`上限(${limitOf()}匹)のため${r.refused}匹は入れませんでした`, "ng");
      } else {
        PKO.setCandidates(S().box, shownIds, false, limitOf());
        PKO.saveBox();
      }
      autoMenuOpen = false;
      return;
    }
    const actBtn = ev.target.closest("button[data-act]");
    if (!actBtn) return;
    const act = actBtn.dataset.act;
    if (act === "search") { openSearchSheet(); return; }
    if (act === "clearAdv") { filter = { q: "", type: "" }; render(); return; }
    if (act === "autoMenu") { autoMenuOpen = !autoMenuOpen; render(); return; }
    if (act === "togglePick") {
      selecting = !selecting;
      if (selecting) {
        pickOrder = [...document.querySelectorAll("#boxV2 .hp-card")].map(el => el.dataset.id);
      } else {
        pickOrder = null;
      }
      render();
      return;
    }
    if (act === "cols") { cols = cols === 0 ? 3 : cols === 3 ? 2 : 0; savePrefs(); render(); return; }
    if (act === "sort") {
      const i = SORTS.findIndex(s => s.id === sortBy);
      sortBy = SORTS[(i + 1) % SORTS.length].id;
      savePrefs(); render(); return;
    }
  }

  PKO.initBoxV2 = function () {
    loadPrefs();
    const host = $("boxV2");
    host.addEventListener("click", onClick);
    PKO.on("box", render);
    PKO.on("boxMarks", render);
    PKO.on("cond", render);
    PKO.on("maskSpecies", render);
    const showTab = PKO.showTab;
    PKO.showTab = function (name) {
      if (name !== "box") { autoMenuOpen = false; selecting = false; pickOrder = null; }
      showTab(name);
      if (name === "box") render();
    };
    render();
  };
})();

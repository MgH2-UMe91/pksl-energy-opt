/* BOX の表示 v2(にとよんツール風)。
 * 見た目と部品は、ポケスリUIカタログ(yumekui-ui。自作の部品集、未公開)の v1 を vendor/yumekui/v1 に写したもの(中身は変えていない)。
 * v2 を選んだときだけ部品を読み込む。BOX のデータは v1 と同じ S().box で、ここでカタログの個体の形と行き来させる。
 *   アプリ { id, label, p, lv, sl, pat, nu, nd, subs, subsRaw, nature, sp, pin, shiny, fav }
 *   カタログ { id(番号), name, nickname, level, shiny, fav, ing[3], sub[5], nature, skillLv, added } + sp・pin(このアプリで足したもの)
 * 名前はカタログ(IVimporter と同じ「キュウコン(アローラ)」)と元ツール(「キュウコン（アローラのすがた）」)で違うので、ここで直す。 */
(function () {
  "use strict";
  const PKO = window.PKO, S = () => PKO.state, $ = id => document.getElementById(id);
  const BASE = "vendor/yumekui/v1/";
  // 読み込み口(yumekui.js)の SETS・ORDER と同じ順。アプリの css/style.css より前に置く(body などの指定をアプリ側で上書きするため)
  const CSS = ["css/base.css", "css/buttons.css", "css/overlay.css", "css/tabs.css", "css/form.css", "css/pokemon.css", "css/box.css"];
  const SORT_KEY = "pkopt_box_sort_v3";   // 並べ替えの既定はレベル順(候補もレベル順に選ぶため)

  let loading = null, view = null, ykByKey = null;
  const appIdOf = new Map(), numOf = new Map();   // カタログの番号 ⇔ アプリの id
  const known = new Map();                        // アプリの id → 最後に見た個体(削除の「元に戻す」で使う)
  let nextNum = 1;
  const num = id => { if (!numOf.has(id)) { numOf.set(id, nextNum); appIdOf.set(nextNum, id); nextNum++; } return numOf.get(id); };


  function loadParts() {
    if (loading) return loading;
    loading = new Promise((ok, ng) => {
      const app = document.querySelector('link[href="css/style.css"]');
      for (const f of CSS) {
        const l = document.createElement("link");
        l.rel = "stylesheet"; l.href = BASE + f;
        document.head.insertBefore(l, app);
      }
      const s = document.createElement("script");
      s.src = BASE + "yumekui.js"; s.dataset.parts = "box"; s.dataset.css = "no";
      s.onload = () => window.yumekuiReady.then(ok, ng);
      s.onerror = () => ng(new Error("yumekui.js"));
      document.head.appendChild(s);
    });
    loading.catch(() => { loading = null; });
    return loading;
  }
  PKO.loadBoxParts = loadParts;   // 読み取り(ocr.js)が、共通データを二重に読まないよう先に呼ぶ

  /* ---------- 名前 ---------- */
  function ykName(p) {
    if (YK.Dex.get(p)) return p;
    if (!ykByKey) {
      ykByKey = new Map();
      for (const x of POKEMON) ykByKey.set(PKO.nameKey(x.name), x.name);
      for (const [yk, eng] of Object.entries(Object.assign({}, PKO.OCR_NAME_MAP || {}, PKO.NAME_ALIASES))) if (YK.Dex.get(yk)) ykByKey.set(PKO.nameKey(eng), yk);
    }
    return ykByKey.get(PKO.nameKey(p)) || p;
  }
  function engineName(n) {
    const p = PKO.findPokemonByName(S().db, (PKO.OCR_NAME_MAP && PKO.OCR_NAME_MAP[n]) || n);
    return p ? p.name : null;
  }

  /* ---------- 形の行き来 ---------- */
  const pokeOf = name => S().db.find(p => p.name === name) || {};
  function toYk(e, i) {
    const poke = pokeOf(e.p);
    const yk = ykName(e.p);
    // 食材はカタログの書き方にそろえる(幻のポケモンは mi の3枠)
    const ykIngs = YK.Dex.ingsOf(yk);
    const ing = PKO.entryIngs(e, poke).map(n => PKO.matchIng(n, ykIngs) || n);
    const sub = e.subs.map((s, k) => {
      const raw = e.subsRaw && e.subsRaw[k];
      if (raw && SUBSKILLS.includes(raw) && PKO.subToShort(raw) === s) return raw;
      const f = s === "その他" ? "" : PKO.subToFormal(s);
      return SUBSKILLS.includes(f) ? f : "";
    });
    return {
      id: num(e.id), name: yk, nickname: e.label === `${e.p} Lv${e.lv}` ? "" : e.label,
      level: e.lv, shiny: !!e.shiny, fav: Array.isArray(e.fav) ? e.fav.slice() : [],
      ing, sub, nature: e.nature || "", skillLv: e.sl, added: i + 1,
      sp: e.sp, pin: e.pin
    };
  }
  const sameYk = (a, b) => JSON.stringify(Object.assign({}, a, { id: 0, added: 0 })) === JSON.stringify(Object.assign({}, b, { id: 0, added: 0 }));
  // カタログの個体 → アプリの個体(base の SP・候補の指定などは引き継ぐ)。返り値 { entry } か { error }
  function fromYk(it, base) {
    const eng = engineName(it.name);
    if (!eng) return { error: `「${it.name}」はポケモンのデータ(にとよんツール)にないため、計算できません。元に戻しました` };
    const poke = pokeOf(eng);
    const same = (a, b) => !!b && PKO.ingKey(a) === PKO.ingKey(b);
    const slot = (ing, i) => same(ing, poke.ingredientA) ? "a" : same(ing, poke.ingredientB) ? "b" : (i === 2 && same(ing, poke.ingredientC)) ? "c" : "a";
    // 幻のポケモン(ミュウ・ダークライなど)は、3枠の食材を mi に入れる(pat は "aaa")
    const mi = PKO.normalizeMi(poke, it.ing || []);
    const nature = PKO.NATURE_EFFECT[it.nature] ? it.nature : null;
    const nn = nature ? PKO.natureToNuNd(nature) : { nu: base ? base.nu : "other", nd: base ? base.nd : "other" };
    const raw = Object.assign({}, base || {}, {
      p: eng, label: it.nickname || "", lv: it.level, sl: it.skillLv,
      pat: mi ? "aaa" : "a" + slot(it.ing[1], 1) + slot(it.ing[2], 2), mi: mi || undefined,
      // ミュウの選んだメインスキル(sk)は詳細画面の選択欄(decorateDetail)で直接変える。ミュウ以外に変えたら消す
      sk: PKO.isVersatilePoke(poke) && base ? base.sk : undefined,
      // 取り込みで合わなかった食材の印は、食材を選び直したら消す
      ingMiss: base && eng === base.p && JSON.stringify(toYk(base, 0).ing) === JSON.stringify(it.ing) ? base.ingMiss : undefined,
      subs: it.sub.map(s => PKO.subToShort(s)), subsRaw: it.sub.map(s => s || ""),
      nature, nu: nn.nu, nd: nn.nd, shiny: !!it.shiny, fav: it.fav || [],
      src: base ? base.src : "manual", updatedAt: Date.now()
    });
    const s = PKO.sanitizeEntry(raw);
    if (!s) return { error: "入力を確かめてください。元に戻しました" };
    if (base) s.id = base.id;
    return { entry: s };
  }
  const ykItems = () => S().box.map((e, i) => { known.set(e.id, e); return toYk(e, i); });

  // カタログで変わった個体を、アプリの BOX に戻す
  function sync(items, why) {
    const before = S().box;
    const out = [];
    let error = "", over = 0;
    for (const it of items) {
      let id = appIdOf.get(it.id), base = id ? known.get(id) : null;
      if (!base) {
        // 複製:同じ中身の個体を元にして、新しい id を付ける
        const src = items.find(o => o !== it && appIdOf.has(o.id) && sameYk(o, it));
        base = src ? known.get(appIdOf.get(src.id)) : null;
        if (!base) continue;
        if (out.length >= PKO.BOX_MAX) { over++; continue; }
        const e = Object.assign({}, base, { id: PKS.newSavedId(), updatedAt: Date.now() });
        e.label = PKS.uniqueLabel(before.concat(out), base.label);
        numOf.set(e.id, it.id); appIdOf.set(it.id, e.id); known.set(e.id, e);
        out.push(e); continue;
      }
      if (sameYk(toYk(base, 0), it)) { out.push(base); continue; }
      const r = fromYk(it, base);
      if (r.error) { error = r.error; out.push(base); continue; }
      r.entry.label = PKS.uniqueLabel(out.concat(before).filter(x => x.id !== base.id), r.entry.label);
      known.set(r.entry.id, r.entry);
      out.push(r.entry);
    }
    S().box = out;
    PKO.saveBox();
    if (error) YK.Toast.show(error);
    else if (over) YK.Toast.show(`BOXは${PKO.BOX_MAX}匹までです(${over}匹は複製できませんでした)`);
  }

  /* ---------- 候補の印(緑の枠)と、選択モード(候補に入れる・入れないの切り替え) ---------- */
  let selecting = false, selBar = null, selBtn = null;
  const limitOf = () => S().cond.candLimit;
  function decorate() {
    if (!view) return;
    // 空のときの案内(取り込み・スクショを読む・右下の「+」)
    const empty = document.querySelector("#boxV2 .yk-empty");
    if (empty && !S().box.length) empty.textContent = "まだ登録がありません。上の「詳細画面を読む」(スクショから)・「インポート」か、右下の「+」(手で追加)から登録してください。";
    const cand = new Set(PKO.selectCandidates(S().box, limitOf()).map(x => x.id));
    $("boxV2").classList.toggle("is-selecting", selecting);
    const only = !!S().checkOnly;
    $("boxV2").classList.toggle("pko-only-check", only);
    document.querySelectorAll("#boxV2 .yk-box-cell").forEach(cell => {
      const e = known.get(appIdOf.get(Number(cell.dataset.id)));
      if (!e) return;
      // 確認が必要な個体は赤い枠(候補の緑の枠より優先)。「要確認」で絞り込んだときは、ほかの個体を隠す
      const issues = PKO.checkIssues(e, pokeOf(e.p));
      cell.classList.toggle("pko-check", issues.length > 0);
      if (issues.length) cell.title = "要確認:" + issues.map(x => x.text).join(" / "); else cell.removeAttribute("title");
      cell.classList.toggle("pko-cand", cand.has(e.id));
      cell.classList.toggle("is-picked", selecting && cand.has(e.id));   // 選択モードでは、チェックの付いた箱が候補
    });
    drawSelBar(cand.size);
  }

  // 選択モードの帯(上に貼りつく):候補の数・全選択・全解除・自動で選び直す(レベル順/エナジー順)・終わる
  function drawSelBar(n) {
    if (!selBar) return;
    selBar.hidden = !selecting;
    if (selBtn) { selBtn.classList.toggle("is-on", selecting); selBtn.querySelector("span").textContent = selecting ? "終わる" : "候補"; }
    if (!selecting) return;
    selBar.querySelector(".pko-selcount").textContent = `候補 ${n} / ${limitOf()}匹`;
  }
  function shownAppIds() {
    const items = ykItems();
    return YK.BoxModel.filter(items, view.filter).map(it => appIdOf.get(it.id)).filter(Boolean);
  }
  function setSelecting(on) {
    selecting = on;
    if (on) YK.Toast.show("箱をタップするたびに、計算の候補に入れる/入れないが切り替わります");
    decorate();
  }
  // 上限を超えて選ぼうとしたときの知らせ(ポップアップ)
  function overLimit(extra) {
    YK.Dialog.open({ title: "候補の上限です", body: `候補は${limitOf()}匹までです。${extra || "この1匹は候補に入れていません。先にほかの箱のチェックを外してください。"}(上限は条件タブの「候補の上限」で変えられます)`, actions: [{ label: "閉じる", value: null, primary: true }] });
  }
  function onSelBar(ev) {
    const b = ev.target.closest("button[data-sel]");
    if (!b) return;
    const box = S().box, k = b.dataset.sel;
    if (k === "end") { setSelecting(false); return; }
    if (k === "all") {
      const r = PKO.setCandidates(box, shownAppIds(), true, limitOf());
      PKO.saveBox();
      if (r.refused) overLimit(`上限に達したため、${r.refused}匹は候補に入れていません(レベルの高い順に入れました)。`);
    } else if (k === "none") { PKO.setCandidates(box, shownAppIds(), false, limitOf()); PKO.saveBox(); }
    else if (k === "auto") {
      YK.Menu.open(b, [{ id: "level", label: "レベル順(レベルの高い順)" }, { id: "energy", label: "エナジー順(1匹ずつの1日の見込み)" }], async id => {
        const name = id === "energy" ? "エナジー順" : "レベル順";
        const ok = await YK.Dialog.confirm({ title: `${name}で選び直しますか?`, message: `今のチェック(手で選んだ分も)は消えて、${name}の上から${limitOf()}匹が候補になります。`, ok: "選び直す" });
        if (!ok) return;
        let cmp = PKO.compareByLevel;
        if (id === "energy") {
          // 1匹ずつの1日の見込みエナジー(にとよんの計算。条件タブの設定で)。同じならレベル順
          const param = PKO.nitoStrengthParam(S().cond, S().recipeLv), score = new Map(box.map(e => [e.id, PKO.nitoDailyEnergy(e, param)]));
          cmp = (a, b2) => (score.get(b2.id) - score.get(a.id)) || PKO.compareByLevel(a, b2);
        }
        const n = PKO.autoSelectCandidates(box, limitOf(), cmp);
        PKO.saveBox();
        YK.Toast.show(`${name}で${n}匹を候補にしました`);
      });
    }
  }
  // 選択モードの間は、箱のタップを候補の切り替えにする(メニュー・長押しの編集は開かない)
  function onCellTap(ev) {
    if (!selecting) return;
    const cell = ev.target.closest(".yk-box-cell");
    if (!cell) return;
    ev.stopPropagation(); ev.preventDefault();
    if (ev.type !== "click") return;
    const id = appIdOf.get(Number(cell.dataset.id));
    const r = PKO.toggleCandidate(S().box, id, limitOf());
    if (r.refused) { overLimit(); return; }
    PKO.saveBox();
  }

  const MENU = [
    { id: "edit", label: "編集", icon: "edit" },
    { id: "more", label: "SP・補正を編集", icon: "info" },
    { id: "delete", label: "削除", icon: "remove", danger: true }
  ];
  function onMenu(mid, it) {
    const e = known.get(appIdOf.get(it.id));
    if (!e) return;
    const cur = S().box.find(x => x.id === e.id);
    if (!cur) return;
    if (mid === "more") PKO.openBoxEdit(cur);
  }

  /* ---------- 詳細画面:確認が必要な項目と、ミュウの選んだメインスキル ----------
   * カタログの詳細画面の部品は変えずに、開いている間だけ、ここで足す。
   *  ・上に「確認してください」の箱(PKO.checkIssues の一覧)を出し、該当する欄(食材・サブスキル・性格・スキルLv)を赤くする。直せば消える
   *  ・ミュウは「スキルLv」の行へ、選んだメインスキルの選択欄を足す。値はアプリの個体の sk に直接入れる(カタログの個体には持たせない。fromYk は base の sk を引き継ぐ) */
  let detailId = null, detailObs = null;
  const ROW_LABEL = { ing: "食材", sub: "サブスキル", nature: "性格", sk: "スキルLv" };
  function changeEntry(appId, fn) {
    const t = S().box.find(x => x.id === appId);
    if (!t) return;
    fn(t);
    t.updatedAt = Date.now();
    PKO.saveBox();
    decorateDetail();
  }
  function decorateDetail() {
    const art = document.querySelector(".yk-detail-sheet .yk-detail");
    if (!art || detailId == null) return;
    const appId = appIdOf.get(detailId);
    const e = S().box.find(x => x.id === appId);
    capSkillLevel(art);
    mewSkillField(art, e, appId);
    issuesBox(art, e, appId);
  }
  // スキルレベルの欄:カタログは8まで選べるが、このアプリ(ゲーム)の上限は7。欄に出す値と、開いたスライダーの上限を7に収める(vendor は書き換えない)
  const SKILL_LV_MAX = 7;
  function capSkillLevel(art) {
    const inp = art.querySelector('input[aria-label="スキルレベル"]');
    if (inp && !inp.dataset.capped) {
      inp.dataset.capped = "1";
      const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
      Object.defineProperty(inp, "value", {
        configurable: true, get() { return d.get.call(this); },
        set(v) { const n = Number(v); d.set.call(this, Number.isFinite(n) && n > SKILL_LV_MAX ? String(SKILL_LV_MAX) : v); }
      });
      if (Number(inp.value) > SKILL_LV_MAX) inp.value = SKILL_LV_MAX;
    }
    document.querySelectorAll('.yk-num-pop input[type=range][max="8"]').forEach(r => { r.max = String(SKILL_LV_MAX); });
  }
  function mewSkillField(art, e, appId) {
    const name = art.querySelector(".yk-detail-skill-name");
    if (!name) return;
    const wrap = name.parentElement;
    let box = wrap.querySelector(".pko-mew-skill");
    if (!e || !PKO.isVersatilePoke(pokeOf(e.p))) { if (box) box.remove(); return; }
    const cur = PKO.versatileOf(e.sk);
    if (box && box.dataset.for === String(appId)) { const sel = box.querySelector("select"); if (sel.value !== cur) sel.value = cur; return; }
    if (box) box.remove();
    box = document.createElement("span");
    box.className = "pko-mew-skill"; box.dataset.for = appId; box.dataset.noSwipe = "";
    box.innerHTML = `<select aria-label="ミュウが選んだメインスキル"><option value="">未選択(ゆびをふるで計算)</option>${PKO.VERSATILE.map(v => `<option value="${PKS.esc(v)}">${PKS.esc(v)}</option>`).join("")}</select>
      <small>選んだスキルで計算します(スクショからは読めません)</small>`;
    const sel = box.querySelector("select");
    sel.value = cur;
    sel.addEventListener("change", () => changeEntry(appId, t => { if (sel.value) t.sk = sel.value; else delete t.sk; }));
    wrap.append(box);
  }
  function issuesBox(art, e, appId) {
    const issues = e ? PKO.checkIssues(e, pokeOf(e.p)) : [];
    const keys = new Set(issues.map(x => x.key));
    art.querySelectorAll(".yk-detail-row").forEach(r => {
      const label = r.querySelector(".yk-detail-label");
      const k = Object.keys(ROW_LABEL).find(k => label && label.textContent === ROW_LABEL[k]);
      r.classList.toggle("pko-row-check", !!k && keys.has(k));
    });
    const sig = appId + "|" + JSON.stringify(issues);
    let box = art.querySelector(".pko-issues");
    if (box && box.dataset.sig === sig) return;
    if (box) box.remove();
    if (!issues.length) return;
    box = document.createElement("div");
    box.className = "pko-issues"; box.dataset.sig = sig; box.dataset.noSwipe = "";
    box.innerHTML = `<b>確認してください</b><ul>${issues.map((x, i) => `<li>${PKS.esc(x.text)}${x.id ? ` <button type="button" class="pko-issue-ok" data-i="${i}">このままでよい</button>` : ""}</li>`).join("")}</ul>`;
    box.addEventListener("click", ev => {
      const b = ev.target.closest(".pko-issue-ok");
      if (!b) return;
      const x = issues[Number(b.dataset.i)];
      changeEntry(appId, t => {
        if (x.id === "miss") delete t.ingMiss;
        else t.chkOk = [...(t.chkOk || []).filter(v => !v.startsWith(x.id.split(":")[0] + ":")), x.id];
      });
    });
    const head = art.querySelector(".yk-detail-head");
    if (head) head.after(box); else art.prepend(box);
  }
  function hookDetail() {
    if (YK.BoxDetail.pkoHooked) return;
    const orig = YK.BoxDetail.open;
    YK.BoxDetail.open = opts => {
      if (opts.mode === "add") return orig(opts);
      detailId = opts.id;
      const r = orig(Object.assign({}, opts, {
        onMove: id => { detailId = id; if (opts.onMove) opts.onMove(id); decorateDetail(); },
        onClose: () => { detailId = null; if (detailObs) { detailObs.disconnect(); detailObs = null; } if (opts.onClose) opts.onClose(); }
      }));
      if (!detailObs) { detailObs = new MutationObserver(decorateDetail); detailObs.observe(document.body, { childList: true, subtree: true }); }
      decorateDetail();
      return r;
    };
    YK.BoxDetail.pkoHooked = true;
  }

  function create() {
    hookDetail();
    // 並べ替えに「SP」を足す(カタログの部品は変えず、このアプリの中だけで足す)
    if (!YK.BoxModel.SORTS.some(x => x.value === "sp")) {
      YK.BoxModel.SORTS.unshift({ value: "sp", label: "SP" });
      const orig = YK.BoxModel.sort;
      YK.BoxModel.sort = (items, cfg = {}) => {
        if (cfg.sort !== "sp") return orig(items, cfg);
        const out = items.slice().sort((a, b) => ((b.sp ?? -1) - (a.sp ?? -1)) || (b.level - a.level) || (a.added - b.added));
        return cfg.desc === false ? out.reverse() : out;
      };
    }
    const host = $("boxV2");
    host.innerHTML = "";
    // 右下の「候補」ボタン(カタログの「選択」の代わり):押すと選択モード。チェックの付いた箱が計算の候補
    selBtn = YK.h("button", { type: "button", class: "yk-pill pko-sel-btn", "aria-label": "候補を選ぶ", html: `${YK.icon("select")}<span>候補</span>` });
    selBtn.addEventListener("click", () => setSelecting(!selecting));
    view = YK.BoxView.create(host, {
      items: ykItems(), tap: "menu", menu: MENU, onMenu, addable: true, selectable: false, sortKey: SORT_KEY, accessory: selBtn,
      onItemsChange: (items, why) => sync(items, why)
    });
    selBar = YK.h("div", { class: "pko-selbar", hidden: true, html:
      `<div class="pko-selrow"><span class="pko-selcount"></span><button type="button" class="yk-icon-btn" data-sel="end" aria-label="選ぶのを終わる">${YK.icon("close")}</button></div>
       <p class="pko-selnote">チェックの付いた箱が、計算の候補です。箱をタップするたびに切り替わります。</p>
       <div class="pko-selrow"><button type="button" class="yk-btn is-outlined" data-sel="all">全選択</button><button type="button" class="yk-btn is-outlined" data-sel="none">全解除</button><button type="button" class="yk-btn is-outlined" data-sel="auto">自動で選び直す…</button></div>` });
    selBar.addEventListener("click", onSelBar);
    host.prepend(selBar);
    for (const t of ["pointerdown", "click", "contextmenu"]) host.addEventListener(t, onCellTap, true);
    // 右下の丸い「+」(カタログの追加ボタン):押すと、このアプリの「手で追加」の画面を開く。
    // カタログの追加の流れ(種族を選ぶ → 詳細シート)は使わない(SP・性格の補正などを入れられないため)。新しい個体を候補に入れるかは PKO.saveBox が決める
    host.addEventListener("click", ev => {
      if (!ev.target.closest(".yk-box-fab")) return;
      ev.stopPropagation(); ev.preventDefault();
      PKO.openBoxEdit(null);
    }, true);
    const fab = host.querySelector(".yk-box-fab");
    if (fab) { fab.setAttribute("aria-label", "手で追加"); fab.title = "手で追加"; }
    new MutationObserver(decorate).observe(host.querySelector(".yk-box-grid"), { childList: true });
    decorate();
  }

  function refresh() {
    if (!view) return;
    view.setItems(ykItems());
    decorate();
  }

  // BOXの表示は v2(にとよん風)だけ。部品は、BOXタブを初めて開いたときに読み込む
  async function show() {
    if (view) { refresh(); return; }
    const msg = $("boxV2Msg");
    msg.textContent = "表示の部品を読み込んでいます…";
    try { await loadParts(); create(); msg.textContent = ""; }
    catch (e) { msg.textContent = "表示の部品を読み込めませんでした。通信できる場所でページを開き直してください"; }
  }

  PKO.initBoxV2 = function () {
    // 以前の「表示 v1/v2」の選択は使わない(v1 を選んでいた人も v2 にする)
    const ui = PKO.load("ui", {}) || {};
    if ("boxView" in ui) { delete ui.boxView; PKO.save("ui", ui); }
    PKO.on("box", refresh);
    PKO.on("boxMarks", decorate);   // 「要確認」で絞る・戻す
    PKO.on("cond", decorate);
    const showTab = PKO.showTab;
    PKO.showTab = function (name) { showTab(name); if (name === "box") show(); };
    if (!$("tab_box").classList.contains("hidden")) show();
  };
})();

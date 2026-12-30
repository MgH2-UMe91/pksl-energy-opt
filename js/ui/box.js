/* BOX画面:数の表示・手での追加/編集・取り込み・書き出し・全部消す(一覧は js/ui/box-v2.js) */
(function () {
  "use strict";
  const PKO = window.PKO, S = () => PKO.state, $ = id => document.getElementById(id), esc = s => PKS.esc(s);

  function candidateIds() {
    return new Set(PKO.selectCandidates(S().box, S().cond.candLimit).map(x => x.id));
  }

  // BOXの数と候補の数(一覧そのものは js/ui/box-v2.js のにとよん風の表示)
  function render() {
    const box = S().box;
    const cand = candidateIds();
    $("boxCount").innerHTML = `<span class="box-stat-pill">${box.length}<small>/${PKO.BOX_MAX}匹</small></span><span class="box-stat-pill is-cand"><i class="cand-dot" aria-hidden="true"></i>候補 ${cand.size}<small>/${S().cond.candLimit}</small></span>`;
    // 確認が必要な個体の数。押すと、その個体だけに絞る(もう一度押すと戻す)。0匹になったら絞り込みも外す
    const db = S().db, n = box.filter(e => PKO.checkIssues(e, db.find(p => p.name === e.p)).length).length;
    if (!n && S().checkOnly) { S().checkOnly = false; PKO.emit("boxMarks"); }
    const b = $("boxCheckBtn");
    b.classList.toggle("hidden", !n);
    b.classList.toggle("is-on", !!S().checkOnly);
    b.setAttribute("aria-pressed", S().checkOnly ? "true" : "false");
    b.textContent = S().checkOnly ? `要確認 ${n}匹だけ表示中 ✕` : `要確認 ${n}匹`;
    b.setAttribute("aria-label", S().checkOnly ? `要確認の${n}匹だけ表示中。押すと全部の表示に戻す` : `要確認 ${n}匹。押すと、その個体だけ表示する`);
  }

  // ---- 追加・編集(SPなし・1画面統合) ----
  function openEdit(entry) {
    const db = S().db;
    const isNew = !entry;
    const e = entry || { p: db[0].name, lv: 30, sl: 3, pat: "aaa", nu: "other", nd: "other", subs: ["その他", "その他", "その他", "その他", "その他"], sp: null, nature: null, subsRaw: null, label: "" };
    const opt = (v, l, sel) => `<option value="${esc(v)}"${v === sel ? " selected" : ""}>${esc(l)}</option>`;
    const natures = Object.keys(PKO.NATURE_EFFECT);
    // サブスキルは、ゲームの正式名で全部選べる(経験値ボーナスなど計算に効かないものも。計算用の略称は保存のときに決める)
    const subCur = i => { const r = e.subsRaw && e.subsRaw[i]; return r || PKO.subToFormal(e.subs[i]); };
    const subOpts = i => {
      const cur = subCur(i), list = PKO.SUB_FORMAL.includes(cur) || !cur ? PKO.SUB_FORMAL : [cur].concat(PKO.SUB_FORMAL);
      return opt("", "なし", cur) + list.map(s => opt(s, s, cur)).join("");
    };
    const isCand = !isNew && candidateIds().has(entry.id);
    const curIssues = !isNew ? PKO.checkIssues(entry, db.find(x => x.name === entry.p) || {}) : [];
    const issuesHtml = curIssues.length
      ? `<div class="pko-issues edit-issues" id="editIssues"><b>確認してください</b><ul>${curIssues.map((x, i) => `<li>${esc(x.text)}${x.id ? ` <button type="button" class="pko-issue-ok" data-issue-i="${i}">このままでよい</button>` : ""}</li>`).join("")}</ul></div>`
      : "";
    $("editForm").innerHTML = `
      <div class="edit-head">
        <div class="edit-head-l">
          <span class="edit-type-ico" id="editTypeIco"></span>
          <h2>${isNew ? "ポケモンを追加" : "ポケモンを編集"}</h2>
          ${!isNew ? `<span class="pko-dbadge ${isCand ? "is-cand" : ""}">${isCand ? "候補" : "候補外"}</span>` : ""}
        </div>
        <button class="btn small" value="cancel">閉じる</button>
      </div>
      <div class="edit-body">
        ${issuesHtml}
        <div class="grid2 edit-compact">
          <label class="field"><span>ポケモン</span><select name="p">${db.map(p => opt(p.name, p.name, e.p)).join("")}</select></label>
          <label class="field"><span>ニックネーム</span><input type="text" name="label" value="${esc(isNew ? "" : e.label)}" maxlength="40" placeholder="空なら種族名+Lv"></label>
          <label class="field"><span>レベル</span><input type="number" name="lv" min="1" max="100" value="${e.lv}" inputmode="numeric"></label>
          <label class="field"><span>スキルLv</span><input type="number" name="sl" min="1" max="${PKO.maxSkillLv(db.find(x => x.name === e.p))}" value="${e.sl}" inputmode="numeric"></label>
          <label class="field"><span>一緒に眠った時間(時間)</span><input type="number" name="sleepH" min="0" step="1" value="${e.sleepH ?? ""}" inputmode="numeric" placeholder="未入力"></label>
          <label class="field"><span>性別</span><select name="sex">${opt("", "不明/なし", e.sex || "")}${opt("m", "♂ オス", e.sex || "")}${opt("f", "♀ メス", e.sex || "")}</select></label>
          <label class="field"><span>現在げんき(0〜150)</span><input type="number" name="genki" min="0" max="150" value="${Number.isFinite(Number(e.genki)) ? e.genki : 100}" inputmode="numeric"></label>
        </div>
        <div id="editIngWrap"></div>
        <div id="editMewSkillWrap"></div>
        <div class="edit-compact">
          <label class="field"><span>せいかく</span><select name="nature">${opt("", "わからない(補正を直接選ぶ)", e.nature || "")}${natures.map(n => opt(n, n, e.nature)).join("")}</select></label>
          <div class="grid2" id="nuNdBox">
            <label class="field"><span>上がる補正</span><select name="nu">${PKS.NATURES_UP.map(([v, l]) => opt(v, l, e.nu)).join("")}</select></label>
            <label class="field"><span>下がる補正</span><select name="nd">${PKS.NATURES_DOWN.map(([v, l]) => opt(v, l, e.nd)).join("")}</select></label>
          </div>
        </div>
        <div class="edit-sec-mini">
          <div class="edit-sec-title">サブスキル</div>
          <div class="edit-subs">
            ${PKS.SUB_LABELS.map((l, i) => `<label class="field"><span>${l}</span><select name="sub${i}">${subOpts(i)}</select></label>`).join("")}
          </div>
        </div>
        <div class="msg" id="editMsg"></div>
      </div>
      <div class="edit-foot">
        ${isNew ? "<span></span>" : '<button class="btn danger small" type="button" id="editDel">削除</button>'}
        <div class="edit-foot-r">
          <button class="btn" value="cancel">やめる</button>
          <button class="btn primary" type="button" id="editSave">保存</button>
        </div>
      </div>`;
    const f = $("editForm");
    const syncSpecies = () => {
      const p = db.find(x => x.name === f.p.value) || {};
      f.sl.max = PKO.maxSkillLv(p);   // スキルLvの上限は種族のメインスキルごと
      // ヘッダーのタイプアイコン
      const ti = $("editTypeIco"), tm = PKO.TYPE_MAP && PKO.TYPE_MAP[p.type];
      if (ti) {
        if (tm) { ti.style.setProperty("--tc", tm.color); ti.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">${tm.svg}</svg>`; }
        else ti.innerHTML = "";
      }
      // 食材(幻のポケモンは3枠個別、それ以外は並びセレクト。絵文字つきで見やすく)
      const iw = $("editIngWrap");
      const shortNm = n => String(n || "").replace(/^とくせん|^あったか|^あじわい|^げきから|^ほっこり|^ピュアな|^ワカクサ|^リラックス|^あまい|^モーモー|^ふとい|^あんみん|^めざまし|^ずっしり|^つやつや|^ひとくち/, "");
      if (p.mewIngredients) {
        const curMi = f.p.value === e.p && Array.isArray(e.mi) ? e.mi : ["", "", ""];
        iw.innerHTML = `<div class="grid3 edit-compact">${[0, 1, 2].map(k => {
          const opts = Object.keys(p.mewIngredients[k] || {});
          return `<label class="field"><span>食材${k + 1}</span><select name="mi${k}">${opt("", "未解放/なし", curMi[k] || "")}${opts.map(n => opt(n, `${PKO.ingEmoji(n)} ${shortNm(n)}`, curMi[k] || "")).join("")}</select></label>`;
        }).join("")}</div>`;
      } else {
        const nm = c => ({ a: p.ingredientA, b: p.ingredientB, c: p.ingredientC }[c] || "");
        const cur = (f.pat && f.pat.value) || e.pat;
        iw.innerHTML = `<label class="field edit-compact-one"><span>食材の並び</span><select name="pat">${PKS.PATTERNS.map(pt => {
          const ns = pt.split("").map(nm);
          const ems = ns.map(n => n ? PKO.ingEmoji(n) : "?").join(" ");
          const txt = ns.map(n => shortNm(n) || "?").join(" / ");
          return opt(pt, `${ems}  (${txt})`, cur);
        }).join("")}</select></label>`;
      }
      // ミュウのメインスキル
      const sw = $("editMewSkillWrap");
      if (PKO.isVersatilePoke(p)) {
        const curSk = f.p.value === e.p ? PKO.versatileOf(e.sk) : "";
        sw.innerHTML = `<label class="field edit-compact-one"><span>メインスキル(ミュウ)</span><select name="sk">${opt("", "未選択(ゆびをふるで計算)", curSk)}${PKO.VERSATILE.map(v => opt(v, v, curSk)).join("")}</select></label>`;
      } else {
        sw.innerHTML = "";
      }
    };
    const syncNature = () => {
      const n = f.nature.value;
      $("nuNdBox").classList.toggle("hidden", !!n);
      if (n) { const r = PKO.natureToNuNd(n); f.nu.value = r.nu; f.nd.value = r.nd; }
    };
    syncSpecies(); syncNature();
    f.p.addEventListener("change", syncSpecies);
    f.nature.addEventListener("change", syncNature);
    const issBox = $("editIssues");
    if (issBox && !isNew) {
      issBox.addEventListener("click", ev => {
        const b = ev.target.closest("[data-issue-i]");
        if (!b) return;
        const x = curIssues[Number(b.dataset.issueI)];
        if (!x || !x.id) return;
        if (x.id === "miss") delete entry.ingMiss;
        else entry.chkOk = [...(entry.chkOk || []).filter(v => !v.startsWith(x.id.split(":")[0] + ":")), x.id];
        entry.updatedAt = Date.now();
        PKO.saveBox();
        openEdit(entry);
      });
    }
    $("editSave").addEventListener("click", () => {
      const p = db.find(x => x.name === f.p.value) || {};
      const subsRaw = [0, 1, 2, 3, 4].map(i => f["sub" + i].value);
      const subs = subsRaw.map(r => PKO.subToShort(r));
      const mi = p.mewIngredients ? PKO.normalizeMi(p, [0, 1, 2].map(k => f["mi" + k] ? f["mi" + k].value : "")) : null;
      const patVal = mi ? "aaa" : (f.pat ? f.pat.value : "aaa");
      const skVal = PKO.isVersatilePoke(p) && f.sk ? (f.sk.value || undefined) : undefined;
      const ingSame = f.p.value === e.p && (mi ? JSON.stringify(e.mi || []) === JSON.stringify(mi) : patVal === e.pat);
      const keepMint = !!(e.mint && f.nature.value && f.nature.value === e.nature);   // 性格を変えたらミントの印は外す
      const raw = Object.assign({}, e, {
        p: f.p.value, label: f.label.value.trim(), lv: f.lv.value, sl: Math.min(PKO.maxSkillLv(p), Number(f.sl.value) || 6), sp: e.sp ?? null,
        sleepH: f.sleepH.value === "" ? undefined : f.sleepH.value,
        sex: f.sex ? f.sex.value : (e.sex || ""),
        genki: f.genki && f.genki.value !== "" ? Number(f.genki.value) : e.genki,
        mi: mi || undefined, sk: skVal,
        ingMiss: ingSame ? e.ingMiss : undefined,
        pat: patVal, nature: f.nature.value || null, nu: keepMint ? "other" : f.nu.value, nd: keepMint ? "other" : f.nd.value, mint: keepMint ? true : undefined, subs, subsRaw,
        src: isNew ? "manual" : e.src, updatedAt: Date.now()
      });
      const s = PKO.sanitizeEntry(raw);
      if (!s) { $("editMsg").textContent = "入力を確かめてください"; return; }
      const box = S().box;
      const others = box.filter(x => x.id !== (entry && entry.id));
      if (others.some(x => PKS.sameContent(x, s))) { $("editMsg").textContent = "同じ内容の個体がすでにあります"; return; }
      if (isNew && box.length >= PKO.BOX_MAX) { $("editMsg").textContent = `BOXは${PKO.BOX_MAX}匹までです`; return; }
      s.label = PKS.uniqueLabel(others, s.label);
      if (isNew) { s.id = PKS.newSavedId(); box.push(s); }
      else { s.id = entry.id; box[box.indexOf(entry)] = s; }
      PKO.saveBox();
      $("editDlg").close();
    });
    if (!isNew) $("editDel").addEventListener("click", () => {
      // おてブカウンターに登録している子(場・控え)は、BOX から削除できない
      if (PKO.otebuLocked && PKO.otebuLocked([entry]).length) { $("editMsg").textContent = OTEBU_LOCK_MSG; $("editMsg").className = "msg ng"; $("editMsg").scrollIntoView({ block: "nearest" }); return; }
      if (!confirm(`「${PKO.formatPokeName(entry)}」を削除します。よろしいですか?`)) return;
      S().box.splice(S().box.indexOf(entry), 1);
      PKO.saveBox();
      $("editDlg").close();
    });
    $("editDlg").showModal();
  }

  const OTEBU_LOCK_MSG = "おてブチームに選ばれているので削除できません";

  // ---- マージ確認ダイアログ(CSV/JSON・OCR 共通) ----
  function confirmMerge(plan) {
    const dlg = $("mergeConfirmDlg"), body = $("mergeConfirmBody"), title = $("mergeConfirmTitle");
    if (!dlg || !body) {
      const ok = confirm(`同じ種族・ニックネームの個体(${plan.merges.length}件)を更新(マージ)しますか？`);
      return Promise.resolve(ok ? { action: "merge" } : { action: "cancel" });
    }
    if (title) title.textContent = `マージしますか？（${plan.merges.length}件）`;
    const addNote = plan.adds && plan.adds.length ? `（ほかに新規追加 ${plan.adds.length}件）` : "";
    body.innerHTML = `
      <p class="note" style="margin:0 0 8px;">同じ種族・ニックネームの既存個体が見つかりました。チェックを入れた個体を上書き更新します${addNote}。</p>
      <div class="merge-list">${plan.merges.map((m, idx) => `
        <label class="merge-item">
          <div class="merge-item-head">
            <input type="checkbox" class="merge-chk" value="${esc(m.existing.id)}" checked>
            <b>${esc(m.existing.label)}</b>
            <span class="note">(${esc(m.existing.p)})</span>
          </div>
          <ul class="merge-diffs">${m.diffs.map(d => d.before
            ? `<li><span class="md-lbl">${esc(d.label)}</span><span class="md-val"><span class="md-old">${esc(d.before)}</span> → <b class="md-new">${esc(d.after)}</b></span></li>`
            : `<li><span class="md-lbl">${esc(d.label)}</span><span class="md-val"><b class="md-new">${esc(d.after)}</b></span></li>`).join("")}</ul>
        </label>`).join("")}</div>
      <div class="merge-acts">
        <button type="button" class="btn primary" id="mergeDoMerge">マージして取り込む</button>
        <button type="button" class="btn" id="mergeDoNew">マージせず新規追加</button>
        <button type="button" class="btn" id="mergeDoCancel">キャンセル</button>
      </div>`;

    return new Promise(resolve => {
      let done = false;
      const finish = res => {
        if (done) return;
        done = true;
        dlg.removeEventListener("close", onClose);
        if (dlg.open) dlg.close();
        resolve(res);
      };
      const onClose = () => finish({ action: "cancel" });
      dlg.addEventListener("close", onClose);
      const topBtn = $("mergeCancelTop");
      if (topBtn) topBtn.onclick = () => finish({ action: "cancel" });
      $("mergeDoCancel").onclick = () => finish({ action: "cancel" });
      $("mergeDoNew").onclick = () => finish({ action: "new" });
      $("mergeDoMerge").onclick = () => {
        const ids = [...body.querySelectorAll(".merge-chk:checked")].map(el => el.value);
        finish({ action: "merge", ids });
      };
      dlg.showModal();
    });
  }
  PKO.confirmMerge = confirmMerge;

  // ---- 取り込み・書き出し ----
  async function doImport(text) {
    const m = $("importMsg");
    const mergeCb = $("importMerge");
    const merge = !!(mergeCb && mergeCb.checked);
    const plan = PKO.planImportText(S().box, text, S().db, { merge });
    if (plan.error) { m.textContent = plan.error; m.className = "msg ng"; return false; }
    let choice = { action: "merge" };
    if (merge && plan.merges.length) {
      choice = await confirmMerge(plan);
      if (choice.action === "cancel") {
        m.textContent = "取り込みをキャンセルしました"; m.className = "msg";
        return false;
      }
    }
    const r = PKO.applyImportPlan(S().box, plan, choice);
    m.textContent = r.message; m.className = "msg " + (r.ok ? "ok" : "ng");
    if (r.added || r.merged) {
      S().box = r.box;
      if (!PKO.saveBox()) { m.textContent += "/※この端末には保存できませんでした"; m.className = "msg ng"; }
    }
    return r.ok;
  }
  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  // 書き出し(BOX画面の「エクスポート」から。結果は書き出しのダイアログに出す)
  function doExport(kind) {
    const box = S().box, m = $("exportMsg"), ta = $("exportText"), dlg = $("exportDlg");
    if (!dlg.open) dlg.showModal();
    if (!box.length) { m.textContent = "書き出すデータがありません(BOXが空です)"; m.className = "msg ng"; ta.value = ""; ta.classList.add("hidden"); return; }
    const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    let text, name, type;
    if (kind === "app") { text = PKO.exportAppJson(box); name = `pksl-energy-opt_box_${ymd}.json`; type = "application/json"; }
    else if (kind === "papa") { text = PKO.exportPapaJson(box); name = `pokesleep_saved_pokemon_${ymd}.json`; type = "application/json"; }
    else { text = "﻿" + PKO.exportCsv(box, S().db); name = `pksl-energy-opt_box_${ymd}.csv`; type = "text/csv"; }
    ta.value = text.replace(/^﻿/, ""); ta.classList.remove("hidden");
    try { download(name, text, type); m.textContent = "書き出しました。保存されないときは、下の文字を全部選んでコピーしてください"; m.className = "msg ok"; }
    catch (e) { m.textContent = "ファイルにできませんでした。下の文字を全部選んでコピーしてください"; m.className = "msg ng"; }
  }

  // CSVをコピー:クリップボードに入れる。できない環境では、下の文字を選んでコピーしてもらう
  async function copyCsv() {
    const box = S().box, m = $("exportMsg"), ta = $("exportText");
    if (!box.length) { m.textContent = "書き出すデータがありません(BOXが空です)"; m.className = "msg ng"; ta.classList.add("hidden"); return; }
    const text = PKO.exportCsv(box, S().db);
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error("no clipboard");
      await navigator.clipboard.writeText(text);
      ta.classList.add("hidden");
      m.textContent = `コピーしました(${box.length}匹のCSV)`; m.className = "msg ok";
    } catch (e) {
      // クリップボードの機能が使えない環境:下の文字を選んで、昔の方法(execCommand)でもう一度試す
      ta.value = text; ta.classList.remove("hidden");
      let ok = false;
      try { ta.focus(); ta.select(); ta.setSelectionRange(0, text.length); ok = document.execCommand && document.execCommand("copy"); } catch (e2) { ok = false; }
      if (ok) { ta.classList.add("hidden"); m.textContent = `コピーしました(${box.length}匹のCSV)`; m.className = "msg ok"; return; }
      m.textContent = "コピーできませんでした。下の文字を全部選んでコピーしてください"; m.className = "msg ng";
    }
  }
  PKO.copyCsv = copyCsv;
  PKO.openBoxEdit = openEdit;   // BOX の表示 v2 からも使う
  PKO.doExport = doExport;      // 書き出しのカードのボタンから使う

  PKO.initBox = function () {
    $("btnImportText").addEventListener("click", async () => { if (await doImport($("importText").value)) $("importText").value = ""; });
    $("importFile").addEventListener("change", ev => {
      const f = ev.target.files && ev.target.files[0];
      if (!f) return;
      if (f.size > 2 * 1024 * 1024) { $("importMsg").textContent = "ファイルが大きすぎます(2MBまで)"; $("importMsg").className = "msg ng"; ev.target.value = ""; return; }
      const rd = new FileReader();
      rd.onload = () => { doImport(String(rd.result)); ev.target.value = ""; };
      rd.onerror = () => { $("importMsg").textContent = "ファイルを読み込めませんでした"; ev.target.value = ""; };
      rd.readAsText(f);
    });
    // 誤マージ防止:取り込みダイアログを閉じるときも毎回チェックをOFFに戻す
    const impDlg = $("importDlg");
    if (impDlg) impDlg.addEventListener("close", () => { const cb = $("importMerge"); if (cb) cb.checked = false; });
    $("clearDlg").addEventListener("close", () => { const m = $("clearMsg"); if (m) { m.textContent = ""; m.className = "msg"; } });
    $("btnClearBox").addEventListener("click", () => {
      if (!S().box.length) { $("clearDlg").close(); return; }
      // おてブチームに選ばれている子がいるときは、全部消す操作そのものを止める。理由の子の名前を出す
      const locked = PKO.otebuLocked ? PKO.otebuLocked(S().box) : [];
      if (locked.length) {
        const names = locked.slice(0, 5).map(e => `「${PKO.formatPokeName(e)}」`).join("");
        const m = $("clearMsg");
        if (m) { m.textContent = `${OTEBU_LOCK_MSG}(${locked.length}匹:${names}${locked.length > 5 ? "ほか" : ""})。おてブカウンターから外してから、もう一度消してください`; m.className = "msg ng"; }
        return;
      }
      if (!confirm(`BOXの${S().box.length}匹を全部消します。元に戻せません。よろしいですか?`)) return;
      S().box = []; PKO.saveBox();
      $("clearDlg").close();
    });
    $("boxCheckBtn").addEventListener("click", () => { S().checkOnly = !S().checkOnly; render(); PKO.emit("boxMarks"); });
    PKO.on("box", render);
    PKO.on("cond", render);
    render();
  };
})();

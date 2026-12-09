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
    $("boxCount").textContent = `${box.length} / ${PKO.BOX_MAX}匹 ・ 候補 ${cand.size}匹(上限 ${S().cond.candLimit})`;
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

  // ---- 追加・編集 ----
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
    $("editForm").innerHTML = `
      <h2 style="margin-top:0;font-size:16px;">${isNew ? "ポケモンを追加" : "ポケモンを編集"}</h2>
      <label class="field"><span>ポケモン</span><select name="p">${db.map(p => opt(p.name, p.name, e.p)).join("")}</select></label>
      <label class="field"><span>ニックネーム(空なら「種族名 Lv」)</span><input type="text" name="label" value="${esc(isNew ? "" : e.label)}" maxlength="40"></label>
      <div class="grid2">
        <label class="field"><span>レベル</span><input type="number" name="lv" min="1" max="100" value="${e.lv}" inputmode="numeric"></label>
        <label class="field"><span>スキルレベル</span><input type="number" name="sl" min="1" max="7" value="${e.sl}" inputmode="numeric"></label>
        <label class="field"><span>SP(わからなければ空)</span><input type="number" name="sp" min="0" value="${e.sp ?? ""}" inputmode="numeric"></label>
        <label class="field"><span>食材の並び</span><select name="pat"></select></label>
      </div>
      <label class="field"><span>せいかく</span><select name="nature">${opt("", "わからない(補正を直接選ぶ)", e.nature || "")}${natures.map(n => opt(n, n, e.nature)).join("")}</select></label>
      <div class="grid2" id="nuNdBox">
        <label class="field"><span>上がる補正</span><select name="nu">${PKS.NATURES_UP.map(([v, l]) => opt(v, l, e.nu)).join("")}</select></label>
        <label class="field"><span>下がる補正</span><select name="nd">${PKS.NATURES_DOWN.map(([v, l]) => opt(v, l, e.nd)).join("")}</select></label>
      </div>
      ${PKS.SUB_LABELS.map((l, i) => `<label class="field"><span>サブスキル ${l}</span><select name="sub${i}">${subOpts(i)}</select></label>`).join("")}
      <div class="msg" id="editMsg"></div>
      <div class="btnrow">
        <button class="btn primary" type="button" id="editSave">保存</button>
        <button class="btn" value="cancel">やめる</button>
        ${isNew ? "" : '<button class="btn danger" type="button" id="editDel">削除</button>'}
      </div>`;
    const f = $("editForm");
    const fillPat = () => {
      const p = db.find(x => x.name === f.p.value) || {};
      const nm = c => ({ a: p.ingredientA, b: p.ingredientB, c: p.ingredientC }[c] || "?");
      const cur = f.pat.value || e.pat;
      f.pat.innerHTML = PKS.PATTERNS.map(pt => opt(pt, pt.split("").map(nm).join(" / "), cur)).join("");
    };
    const syncNature = () => {
      const n = f.nature.value;
      $("nuNdBox").classList.toggle("hidden", !!n);
      if (n) { const r = PKO.natureToNuNd(n); f.nu.value = r.nu; f.nd.value = r.nd; }
    };
    fillPat(); syncNature();
    f.p.addEventListener("change", fillPat);
    f.nature.addEventListener("change", syncNature);
    $("editSave").addEventListener("click", () => {
      const subsRaw = [0, 1, 2, 3, 4].map(i => f["sub" + i].value);
      const subs = subsRaw.map(r => PKO.subToShort(r));
      const raw = Object.assign({}, e, {
        p: f.p.value, label: f.label.value.trim(), lv: f.lv.value, sl: f.sl.value, sp: f.sp.value === "" ? null : f.sp.value,
        // 幻のポケモンの3枠の食材(mi)は、ポケモンを変えたら消す(ここでは選べないので、BOXの詳細画面で選び直す)
        mi: f.p.value === e.p ? e.mi : undefined,
        sk: f.p.value === e.p ? e.sk : undefined,   // ミュウの選んだメインスキルも同じ
        ingMiss: f.p.value === e.p && f.pat.value === e.pat ? e.ingMiss : undefined,   // 取り込みで合わなかった食材の印は、食材の並びを変えたら消す
        pat: f.pat.value, nature: f.nature.value || null, nu: f.nu.value, nd: f.nd.value, subs, subsRaw,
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
      if (!confirm(`「${entry.label}」を削除します。よろしいですか?`)) return;
      S().box.splice(S().box.indexOf(entry), 1);
      PKO.saveBox();
      $("editDlg").close();
    });
    $("editDlg").showModal();
  }

  // ---- 取り込み・書き出し ----
  function doImport(text) {
    const r = PKO.importText(S().box, text, S().db);
    const m = $("importMsg");
    m.textContent = r.message; m.className = "msg " + (r.ok ? "ok" : "ng");
    if (r.added) { S().box = r.box; if (!PKO.saveBox()) { m.textContent += "/※この端末には保存できませんでした"; m.className = "msg ng"; } }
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
    $("btnImportText").addEventListener("click", () => { if (doImport($("importText").value)) $("importText").value = ""; });
    $("importFile").addEventListener("change", ev => {
      const f = ev.target.files && ev.target.files[0];
      if (!f) return;
      if (f.size > 2 * 1024 * 1024) { $("importMsg").textContent = "ファイルが大きすぎます(2MBまで)"; $("importMsg").className = "msg ng"; ev.target.value = ""; return; }
      const rd = new FileReader();
      rd.onload = () => { doImport(String(rd.result)); ev.target.value = ""; };
      rd.onerror = () => { $("importMsg").textContent = "ファイルを読み込めませんでした"; ev.target.value = ""; };
      rd.readAsText(f);
    });
    $("btnClearBox").addEventListener("click", () => {
      if (!S().box.length) { $("clearDlg").close(); return; }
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

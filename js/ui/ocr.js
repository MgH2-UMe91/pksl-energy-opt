/* スクショ(ポケモンの詳細画面)から追加:読み取り → 確認・修正 → BOXへ
 * 読み取りの部品(ocr/ 以下と Tesseract.js)は、初めて使うときに読み込む。画像は端末の外へ送らない。 */
(function () {
  "use strict";
  const PKO = window.PKO, S = () => PKO.state, $ = id => document.getElementById(id), esc = s => PKS.esc(s);
  const OCR_SCRIPTS = ["ocr/data/pokemon.js", "ocr/data/dict.js", "ocr/data/skills.js", "ocr/data/ingcolor.js", "ocr/data/berryfeat.js",
    "ocr/data/evolution.js", "ocr/data/pokeicons.js", "ocr/match.js", "ocr/reader.js", "ocr/ocr-entry.js", "ocr/screens.js"];
  PKO.OCR_SCRIPTS = OCR_SCRIPTS;
  // 通信なしで読み取るために保存するファイル(Tesseract.js は SIMD の有無で core の2つのうち片方を使う)
  PKO.OCR_FILES = OCR_SCRIPTS.concat(["ocr/vendor/tesseract.min.js", "ocr/vendor/worker.min.js",
    "ocr/vendor/core/tesseract-core-simd-lstm.wasm.js", "ocr/vendor/core/tesseract-core-lstm.wasm.js",
    "ocr/vendor/lang/eng.traineddata.gz", "ocr/vendor/lang/jpn.traineddata.gz"]);
  let loading = null, busy = false, nextId = 1;
  const drafts = [];   // { id, url, d, error }

  function loadScripts() {
    loading = loading || (async () => {
      // ポケモン・性格・スキル・アイコンの共通データは、BOXの部品(vendor/yumekui)が同じ名前で宣言している。先にそちらを読み込み、読み込み済みなら読まない(二重宣言のエラーを防ぐ)
      try { if (PKO.loadBoxParts) await PKO.loadBoxParts(); } catch (e) { /* 部品が読めなくても、読み取りの部品は読む */ }
      const shared = { "ocr/data/pokemon.js": () => typeof POKEMON !== "undefined", "ocr/data/dict.js": () => typeof NATURES !== "undefined", "ocr/data/skills.js": () => typeof MAIN_SKILLS !== "undefined", "ocr/data/pokeicons.js": () => typeof POKE_ICONS !== "undefined" };
      for (const src of OCR_SCRIPTS) {
        if (shared[src] && shared[src]()) continue;
        await new Promise((ok, ng) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => ng(new Error(src + " を読み込めませんでした")); document.head.appendChild(s); });
      }
    })();
    loading.catch(() => { loading = null; });
    return loading;
  }
  PKO.loadOcr = loadScripts;

  const opt = (v, l, sel) => `<option value="${esc(v)}"${String(v) === String(sel ?? "") ? " selected" : ""}>${esc(l)}</option>`;
  const crop = src => src ? `<img class="ocr-crop" src="${src}" alt="">` : "";
  const field = (d, key, label, body, cropSrc, hint) =>
    `<label class="field ocr-f ${d.low.has(key) ? "low" : ""}" data-key="${key}"><span>${label}${d.low.has(key) ? " ⚠" : ""}</span>${crop(cropSrc)}${body}${hint ? `<span class="note">${hint}</span>` : ""}</label>`;

  function cardHtml(x) {
    if (x.error) return `<div class="panel ocr-card" data-id="${x.id}"><div class="ocr-grid"><img class="ocr-shot" src="${x.url}" alt="スクショ"><div><p class="msg ng">読み取れませんでした:${esc(x.error)}</p><p class="note">ポケモンの詳細画面(SP・おてつだい時間・メインスキルが写っている画面)のスクショを選んでください。</p><div class="btnrow"><button type="button" class="btn small" data-act="drop">消す</button></div></div></div></div>`;
    const d = x.d, db = S().db;
    const p = db.find(q => q.name === d.p);
    const names = db.map(q => q.name);
    const first = d.pOptions.filter(n => names.includes(n));
    const speciesSel = `<select data-f="p">${d.p ? "" : opt("", "(選んでください)", "")}${first.length ? `<optgroup label="読み取りからの候補">${first.map(n => opt(n, n, d.p)).join("")}</optgroup>` : ""}<optgroup label="すべて">${names.map(n => opt(n, n, d.p)).join("")}</optgroup></select>`;
    const natSel = `<select data-f="nature">${opt("", "わからない(補正を直接選ぶ)", d.nature || "")}${Object.keys(PKO.NATURE_EFFECT).map(n => opt(n, n, d.nature)).join("")}</select>`;
    const nuNd = d.nature ? "" : `<div class="grid2"><select data-f="nu">${PKS.NATURES_UP.map(([v, l]) => opt(v, l, d.nu)).join("")}</select><select data-f="nd">${PKS.NATURES_DOWN.map(([v, l]) => opt(v, l, d.nd)).join("")}</select></div>`;
    const subList = typeof SUBSKILLS !== "undefined" ? SUBSKILLS : [];
    const subSel = i => `<select data-f="sub${i}">${opt("", "(なし)", d.subsRaw[i])}${(subList.includes(d.subsRaw[i]) || !d.subsRaw[i] ? subList : [d.subsRaw[i], ...subList]).map(s => opt(s, s, d.subsRaw[i])).join("")}</select>`;
    const ingName = c => p ? ({ a: p.ingredientA, b: p.ingredientB, c: p.ingredientC }[c] || "?") : c;
    const patSel = `<select data-f="pat">${PKS.PATTERNS.map(pt => opt(pt, pt.split("").map(ingName).join(" / "), d.pat)).join("")}</select>`;
    const ck = d.checks;
    const ckLine = (c, label, read, crp) => `<div class="ocr-check ${c.state}">${crop(crp)}<b>${label}</b> ${read}<br><span class="note">${esc(c.text)}</span></div>`;
    const eff = d.read.extra && d.read.extra.eff;
    const effText = eff && eff.rows.length ? eff.rows.map(r => `${r.dir === "up" ? "▲▲" : "▼▼"} ${esc(r.label || r.text)}`).join("・") : "読めませんでした";
    return `<div class="panel ocr-card" data-id="${x.id}">
      <div class="ocr-grid">
        <div><img class="ocr-shot" src="${x.url}" alt="スクショ" data-act="zoom"><p class="note">画像を押すと大きく表示します</p></div>
        <div>
          ${field(d, "species", "ポケモン", speciesSel, d.crops.card, d.shown && d.shown !== d.p ? `画面の種族:${esc(d.shown)}` : "")}
          ${field(d, "nickname", "ニックネーム(空なら「種族名 Lv」)", `<input type="text" data-f="nickname" value="${esc(d.nickname)}" maxlength="40">`, "")}
          <div class="grid2">
            ${field(d, "lv", "レベル", `<input type="number" data-f="lv" min="1" max="100" value="${esc(d.lv)}" inputmode="numeric">`, "")}
            ${field(d, "sl", "スキルLv", `<input type="number" data-f="sl" min="1" max="8" value="${esc(d.sl)}" inputmode="numeric">`, d.crops.skill ? "" : "")}
          </div>
          ${crop(d.crops.skill)}
          ${field(d, "sp", "SP", `<input type="number" data-f="sp" min="0" value="${esc(d.sp)}" inputmode="numeric">`, d.crops.sp)}
          ${field(d, "nature", "せいかく", natSel + nuNd, d.crops.nature, `右の項目:${effText}`)}
          ${[0, 1, 2, 3, 4].map(i => field(d, "sub" + i, `サブスキル ${PKS.SUB_LABELS[i]}`, subSel(i), d.crops.sub[i])).join("")}
          ${field(d, "pat", "食材", patSel, d.crops.ing, d.ing.filter(Boolean).length ? `読み取り:${d.ing.map(esc).join(" / ")}` : "")}
          ${ckLine(ck.time, "おてつだい時間", d.timeRead != null ? PKO.fmtHelpTime(d.timeRead) : "(読めず)", d.crops.time)}
          ${ckLine(ck.inv, "最大所持数", d.invRead != null ? d.invRead + "個" : "(読めず)", d.crops.inv)}
          ${d.notes.length ? `<ul class="ocr-notes">${d.notes.map(n => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
          <div class="msg" data-msg></div>
          <div class="btnrow"><button type="button" class="btn primary" data-act="add">BOXに入れる</button><button type="button" class="btn" data-act="drop">入れずに消す</button></div>
        </div>
      </div>
    </div>`;
  }

  function render() {
    $("ocrList").innerHTML = drafts.map(cardHtml).join("");
    $("ocrAddAll").classList.toggle("hidden", drafts.filter(x => x.d).length < 2);
  }
  function rerenderCard(x) {
    const el = document.querySelector(`.ocr-card[data-id="${x.id}"]`);
    if (el) el.outerHTML = cardHtml(x);
  }

  async function readFiles(files) {
    if (busy) return;
    busy = true;
    const msg = $("ocrMsg");
    try {
      msg.textContent = "読み取りの準備をしています(初回は数十秒かかります)…"; msg.className = "msg";
      await loadScripts();
      let i = 0;
      for (const f of files) {
        i++;
        msg.textContent = `読み取り中… ${i}/${files.length}`;
        const x = { id: nextId++, url: URL.createObjectURL(f) };
        try {
          const read = await Reader.read(f);
          x.d = PKO.draftFromReading(read, S().db);
        } catch (e) { x.error = e.message; }
        drafts.push(x);
        render();
      }
      msg.textContent = `${files.length}枚を読み取りました。内容を確かめて「BOXに入れる」を押してください(⚠ は自信の低い項目です)`;
      msg.className = "msg ok";
    } catch (e) {
      msg.textContent = e.message; msg.className = "msg ng";
    } finally { busy = false; }
  }

  function onChange(ev) {
    const t = ev.target, card = t.closest(".ocr-card");
    if (!card || !t.dataset.f) return;
    const x = drafts.find(q => q.id === Number(card.dataset.id));
    if (!x || !x.d) return;
    const d = x.d, f = t.dataset.f;
    d.low.delete(f === "p" ? "species" : f === "nu" || f === "nd" ? "nature" : f);
    // 種族を手で選んだら、その種族として照合する(進化前の個体なら照合は合わないが、選んだ人が判断できる)
    if (f === "p") { d.p = t.value; d.shownEngine = t.value; d.speciesGuessed = false; const pf = PKO.patFromIngredients(d.ing, S().db.find(q => q.name === d.p)); d.pat = pf.pat; }
    else if (f === "nature") { d.nature = t.value || null; if (d.nature) { const r = PKO.natureToNuNd(d.nature); d.nu = r.nu; d.nd = r.nd; } }
    else if (/^sub\d$/.test(f)) { const i = Number(f[3]); d.subsRaw[i] = t.value; d.subs[i] = PKO.subToShort(t.value); }
    else if (f === "lv" || f === "sl" || f === "sp") d[f] = t.value === "" ? "" : Number(t.value);
    else d[f] = t.value;
    d.checks = PKO.checkStats(d, S().db);
    // 入力欄の途中で描き直すと打ちにくいので、選択欄と数値の確定時だけ描き直す
    if (t.tagName === "SELECT" || t.type === "number") rerenderCard(x);
  }

  function draftToEntry(x) {
    const el = document.querySelector(`.ocr-card[data-id="${x.id}"] [data-msg]`);
    const say = (t, ok) => { if (el) { el.textContent = t; el.className = "msg " + (ok ? "ok" : "ng"); } };
    if (!x.d.p || !S().db.some(q => q.name === x.d.p)) { say("ポケモンを選んでください"); return null; }
    if (!Number(x.d.lv)) { say("レベルを入れてください"); return null; }
    const e = PKO.entryFromDraft(x.d, S().db);
    if (!e) { say("入力を確かめてください"); return null; }
    return { entry: e, say };
  }

  async function addDrafts(list) {
    const mergeCb = $("ocrMerge");
    const merge = !!(mergeCb && mergeCb.checked);
    const valid = [];
    for (const x of list) {
      const r = draftToEntry(x);
      if (r) valid.push({ x, entry: r.entry, say: r.say });
    }
    if (!valid.length) return false;

    const plan = PKO.planImport(S().box, valid.map(v => v.entry), S().db, { merge });
    let choice = { action: "merge" };
    if (merge && plan.merges.length) {
      choice = await PKO.confirmMerge(plan);
      if (choice.action === "cancel") {
        $("ocrMsg").textContent = "取り込みをキャンセルしました"; $("ocrMsg").className = "msg";
        return false;
      }
    }
    const before = S().box;
    const r = PKO.applyImportPlan(before, plan, choice);
    const outs = PKO.draftOutcomes(before, r, plan, choice, valid.map(v => v.entry));
    if (r.added || r.merged) { S().box = r.box; PKO.saveBox(); }
    for (const [i, v] of valid.entries()) if (outs[i].ok) drop(v.x);   // 入った下書きだけ消す。入らなかった下書きは理由つきで残す
    const kept = valid.filter((v, i) => !outs[i].ok);
    for (const v of kept) {
      const el = document.querySelector(`.ocr-card[data-id="${v.x.id}"] [data-msg]`);
      if (el) { el.textContent = outs[valid.indexOf(v)].reason; el.className = "msg ng"; }
    }
    const went = valid.length - kept.length;
    if (valid.length === 1) {
      const lbl = PKO.formatPokeName(valid[0].entry);   // 隠す設定が ON なら「種族名 Lv.XX」
      if (!went) return false;
      $("ocrMsg").textContent = r.merged ? `「${lbl}」を更新(マージ)しました` : `「${lbl}」をBOXに入れました`;
    } else {
      $("ocrMsg").textContent = r.message + (kept.length ? `(入らなかった${kept.length}件は一覧に残しています)` : "");
    }
    $("ocrMsg").className = "msg " + (went ? "ok" : "ng");
    return went > 0;
  }
  function addDraft(x) { return addDrafts([x]); }
  function drop(x) {
    URL.revokeObjectURL(x.url);
    const idx = drafts.indexOf(x);
    if (idx >= 0) drafts.splice(idx, 1);
    render();
  }

  function onClick(ev) {
    const b = ev.target.closest("[data-act]"), card = ev.target.closest(".ocr-card");
    if (!b || !card) return;
    const x = drafts.find(q => q.id === Number(card.dataset.id));
    if (!x) return;
    if (b.dataset.act === "add") addDraft(x);
    else if (b.dataset.act === "drop") { drop(x); $("ocrMsg").textContent = "読み取り結果を消しました(BOXには入れていません)"; $("ocrMsg").className = "msg"; }
    else if (b.dataset.act === "zoom") { $("ocrZoomImg").src = x.url; $("ocrZoom").showModal(); }
  }

  PKO.initOcr = function () {
    $("ocrFile").addEventListener("change", ev => {
      const files = [...(ev.target.files || [])].filter(f => /^image\//.test(f.type) || /\.(png|jpe?g|heic|webp)$/i.test(f.name));
      ev.target.value = "";
      if (files.length) readFiles(files);
    });
    $("ocrList").addEventListener("change", onChange);
    $("ocrList").addEventListener("click", onClick);
    $("ocrAddAll").addEventListener("click", () => { addDrafts(drafts.filter(q => q.d).slice()); });
    // 誤マージ防止:OCRダイアログを閉じるときも毎回チェックをOFFに戻す
    const ocrDlg = $("ocrDlg");
    if (ocrDlg) ocrDlg.addEventListener("close", () => { const cb = $("ocrMerge"); if (cb) cb.checked = false; });
    $("ocrOffline").addEventListener("click", () => PKO.cacheOcrFiles($("ocrOfflineMsg")));
    PKO.ocrCacheStatus().then(t => { $("ocrOfflineMsg").textContent = t; });
  };
})();

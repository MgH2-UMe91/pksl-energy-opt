/* BOXの取り込み・書き出し(自アプリJSON / パパさんツールJSON / にとよん・IVimporterのCSV)
 * CSVの変換は元ツールの importCsvText(optimizer.js 1647行目)と同じ。
 * 先に engine/calc.js(PKS)と js/defs.js を読み込むこと。 */
(function (root) {
  "use strict";
  const PKO = root.PKO = root.PKO || {};
  const PKS = root.PKS;
  const SRC = ["ocr", "manual", "csv", "json"];
  const CSV_HEADER = ["ニックネーム", "ポケモン", "レベル", "スキルレベル", "食材1", "食材2", "食材3", "メインスキル", "せいかく", "まっしろミント", "Lv10", "Lv25", "Lv50", "Lv70", "Lv80", "一緒に眠った時間", "色違い", "お気に入り", "SP"];

  // sanitizeSaved(元ツール)が落とす項目のうち、計算に要るもの:性格名・ミント・サブスキルの正式名・一緒に眠った時間
  function copyCalcFields(s, raw) {
    s.nature = (typeof raw.nature === "string" && PKO.NATURE_EFFECT[raw.nature]) ? raw.nature : null;
    s.subsRaw = (Array.isArray(raw.subsRaw) && raw.subsRaw.length === 5) ? raw.subsRaw.map(x => String(x ?? "").trim().slice(0, 30)) : null;
    // まっしろミント使用済み(性格名は元のまま残し、計算は補正なし。nu/nd は other)
    if (raw.mint === true) s.mint = true;
    // 一緒に眠った時間(時間)。未入力なら項目を持たない(計算はおやすみリボンなし)
    const h = sleepHoursOf(raw.sleepH);
    if (h !== null) s.sleepH = h;
    return s;
  }
  function sleepHoursOf(v) {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.min(999999, Math.floor(n)) : null;
  }
  // 計算に渡す形(worker と笛の計算):元ツールの項目 + 計算に要る項目。sanitizeSaved だけを通すと、性格やサブスキルの補正が消える
  PKO.calcSaved = function (raw) {
    const s = PKS.sanitizeSaved(raw);
    return s ? copyCalcFields(s, raw) : null;
  };

  // 1匹分を検証する。元の項目は PKS.sanitizeSaved に任せ、追加項目だけここで見る
  PKO.sanitizeEntry = function (raw) {
    const s = PKS.sanitizeSaved(raw);
    if (!s) return null;
    const sp = Number(raw.sp);
    s.sp = (raw.sp !== null && raw.sp !== "" && raw.sp !== undefined && Number.isFinite(sp) && sp >= 0) ? Math.round(sp) : null;
    copyCalcFields(s, raw);
    s.pin = (raw.pin === "in" || raw.pin === "out") ? raw.pin : null;
    // 現在げんき(0〜150。未設定なら null=計算時は既定100扱い)と性別("m"=♂ / "f"=♀ / ""=不明)
    const gk = Number(raw.genki);
    if (raw.genki !== null && raw.genki !== "" && raw.genki !== undefined && Number.isFinite(gk)) s.genki = Math.min(150, Math.max(0, Math.round(gk)));
    if (raw.sex === "m" || raw.sex === "f") s.sex = raw.sex;
    // BOX の表示 v2 で付けられる色違い・お気に入りの色(計算には使わない)
    if (raw.shiny === true) s.shiny = true;
    if (Array.isArray(raw.fav)) { const f = raw.fav.filter(c => typeof c === "string" && /^[a-z]{2,12}$/.test(c)).slice(0, 10); if (f.length) s.fav = f; }
    // 取り込みで、データにない食材だったため1つ目の食材にした枠(3枠。元の食材名。直したら消す)
    if (Array.isArray(raw.ingMiss) && raw.ingMiss.some(Boolean)) s.ingMiss = [0, 1, 2].map(i => String(raw.ingMiss[i] ?? "").trim().slice(0, 20));
    // 確認して「このままでよい」とした項目(PKO.checkIssues の id)
    if (Array.isArray(raw.chkOk)) { const k = raw.chkOk.filter(x => typeof x === "string" && /^[a-z]+(:[\d,]*)?$/.test(x)).slice(0, 5); if (k.length) s.chkOk = k; }
    s.src = SRC.includes(raw.src) ? raw.src : "json";
    const t = Number(raw.updatedAt);
    s.updatedAt = Number.isFinite(t) && t > 0 ? t : Date.now();
    return s;
  };

  // 性格名 → nu/nd(元ツールの変換)
  PKO.natureToNuNd = function (nat) {
    let nu = "other", nd = "other";
    const eff = PKO.NATURE_EFFECT[nat];
    if (eff && eff.length) {
      const up = { s: "speedUp", f: "foodUp", k: "skillUp" }[eff[0]], dn = { s: "speedDown", f: "foodDown", k: "skillDown" }[eff[1]];
      if (up) nu = up;
      if (dn) nd = dn;
    }
    return { nu, nd };
  };
  // nu/nd → 性格名(CSVの書き出し用。同じ補正になる性格のうち最初のもの)
  PKO.nuNdToNature = function (nu, nd) {
    for (const nat of Object.keys(PKO.NATURE_EFFECT)) {
      const r = PKO.natureToNuNd(nat);
      if (r.nu === nu && r.nd === nd) return nat;
    }
    return "まじめ";
  };
  // サブスキルの正式名 → 元ツールの略称
  PKO.subToShort = function (n) {
    n = String(n || "").replace(/\s/g, "");
    if (!n) return "その他";
    if (PKS.SUB_SKILLS.includes(n)) return n;
    return PKO.SUB_NAME_MAP[n] || "その他";
  };
  PKO.subToFormal = function (short) {
    if (short === "その他") return "";
    for (const [k, v] of Object.entries(PKO.SUB_NAME_MAP)) if (v === short) return k;
    return short;
  };

  // ---- CSV ----
  PKO.parseCsv = function (text, delim) {
    text = text.replace(/^﻿/, "");
    const rows = []; let row = [], cur = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cur); cur = ""; }
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cur); cur = ""; rows.push(row); row = []; }
      else cur += ch;
    }
    if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim() !== ""));
  };
  // にとよんツール・IVimporter の名前 → 元ツールの名前(元ツールは全角かっこ「キュウコン（アローラのすがた）」など)
  PKO.NAME_ALIASES = {
    "ピカチュウ(ハロウィン)": "ハロウィンピカチュウ", "ピカチュウ(ホリデー)": "ホリデーピカチュウ",
    "イーブイ(ハロウィン)": "ハロウィンイーブイ", "イーブイ(ホリデー)": "ホリデーイーブイ",
    "キュウコン(アローラ)": "キュウコン（アローラのすがた）", "アローラキュウコン": "キュウコン（アローラのすがた）",
    "ストリンダー(ハイ)": "ストリンダー（ハイなすがた）", "ストリンダー(ロー)": "ストリンダー（ローなすがた）"
  };
  // かっこの全角・半角、空白、「のすがた」「なすがた」の有無を無視して比べる
  const nameKey = s => String(s || "").normalize("NFKC").replace(/\s+/g, "").replace(/[()]/g, "").replace(/[のな]?すがた$/, "");
  function findPokemonByName(db, name) {
    name = String(name || "").trim();
    let p = db.find(x => x.name === name);
    if (p) return p;
    const half = name.normalize("NFKC").replace(/\s+/g, "");
    const alias = PKO.NAME_ALIASES[half];
    if (alias && (p = db.find(x => x.name === alias))) return p;
    const k = nameKey(half);
    return db.find(x => nameKey(x.name) === k) || null;
  }
  PKO.findPokemonByName = findPokemonByName;
  PKO.nameKey = nameKey;

  // 食材の名前:ひらがなとカタカナ・全角と半角・空白の違いを無視して比べる
  // (IVimporter・にとよんは「おいしいシッポ」「ふといながねぎ」、元ツールは「おいしいしっぽ」「ふといナガネギ」)
  const ingKey = s => String(s || "").normalize("NFKC").replace(/\s+/g, "").replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
  PKO.ingKey = ingKey;
  // name を、list の中の同じ食材の書き方にそろえる。なければ ""
  PKO.matchIng = function (name, list) {
    const k = ingKey(name);
    if (!k) return "";
    for (const x of list || []) if (x && ingKey(x) === k) return x;
    return "";
  };
  // 幻のポケモン(ミュウ・ダークライなど)の3枠の食材(mi)を、データの書き方にそろえる。選べない食材の枠は ""。どれもなければ null
  PKO.normalizeMi = function (poke, names) {
    if (!poke || !poke.mewIngredients) return null;
    const mi = [0, 1, 2].map(k => PKO.matchIng(names[k], Object.keys(poke.mewIngredients[k] || {})));
    return mi.some(Boolean) ? mi : null;
  };
  // ミュウ(オールマイティー)が選べるメインスキル12種。にとよんの VersatileCandidates と同じ順・同じ日本語名(にとよんの CSV もこの名前で読み書きする)。
  // 個体の sk に入れる。元ツール(パパさんツール)の名前は「(ランダム)」が付かない(「エナジーチャージS」「ゆめのかけらゲットS」)
  PKO.VERSATILE = ["エナジーチャージS (ランダム)", "エナジーチャージM", "ゆめのかけらゲットS (ランダム)", "食材ゲットS", "げんきチャージS", "げんきエールS", "げんきオールS", "料理チャンスS", "料理パワーアップS", "おてつだいサポートS", "ゆびをふる", "きのみバースト"];
  const skKey = s => String(s || "").normalize("NFKC").replace(/\s+/g, "");
  const RANDOM = "(ランダム)";
  // 選んだスキルの名前 → 12種の名前(空白・全角半角の違いと、元ツールの「(ランダム)」なしも受け付ける)。当てはまらなければ ""
  PKO.versatileOf = function (s) {
    const k = skKey(s);
    if (!k) return "";
    return PKO.VERSATILE.find(v => skKey(v) === k || skKey(v).replace(RANDOM, "") === k) || "";
  };
  // 元ツール用の名前(パパさん用JSON)
  PKO.papaSkillName = s => { const v = PKO.versatileOf(s); return v ? v.replace(/\s*\(ランダム\)$/, "") : s; };
  // メインスキルを個体ごとに選ぶ種族(ミュウ)か
  PKO.isVersatilePoke = poke => !!poke && (poke.nitoSkill === "Versatile" || !!poke.mewSkills);

  // ---- 確認が必要な個体(BOXの一覧で赤い枠、詳細画面で欄を赤くする) ----
  // 返り値 [{ key, text, id? }]。id があるものは、直せないことがあるので「このままでよい」で消せる。key は詳細画面の欄:sk(メインスキル)・ing(食材)・nature(性格)・sub(サブスキル)。何もなければ []
  const ING_OPEN = [1, 30, 60];             // 食材の枠が開くレベル
  const SUB_OPEN = [10, 25, 50, 75, 100];   // サブスキルが開くレベル(ゲームの値。開いていない枠は読み取りで空になることがある)
  PKO.checkIssues = function (e, poke) {
    const out = [];
    if (!e || !poke) return out;
    const lv = Number(e.lv) || 0;
    if (PKO.isVersatilePoke(poke) && !PKO.versatileOf(e.sk)) out.push({ key: "sk", text: "メインスキルが未選択です(「ゆびをふる」で計算しています)" });
    if (poke.mewIngredients) {
      const empty = [0, 1, 2].filter(k => lv >= ING_OPEN[k] && !(e.mi && e.mi[k]));
      // ひらめきの種で開くまで空の枠もある(ゲームの仕様)ので、「このままでよい」で消せる(id を chkOk に入れる。空の枠が変われば、また出る)
      const id = "empty:" + empty.join(",");
      if (empty.length && !(e.chkOk || []).includes(id)) out.push({ key: "ing", id, text: `Lv.${empty.map(k => ING_OPEN[k]).join("・Lv.")}の食材が空です(ひらめきの種で開く前なら、このままでよい)` });
    }
    if (e.ingMiss && e.ingMiss.some(Boolean)) {
      const k = [0, 1, 2].filter(i => e.ingMiss[i]);
      out.push({ key: "ing", id: "miss", text: `取り込んだ食材(${k.map(i => `Lv.${ING_OPEN[i]}「${e.ingMiss[i]}」`).join("・")})がデータになく、1つ目の食材にしました` });
    }
    // 性格:名前がなく、補正も「なし」のまま(CSV・スクショで読めなかった・手で入れていない)。パパさんJSONは性格名を持たないので見ない
    if (!e.nature && e.nu === "other" && e.nd === "other" && e.src !== "json") out.push({ key: "nature", text: "性格が入っていません" });
    // サブスキル:開いている枠が空、または名前が分からない(読み取りの誤りなど)。スキルレベルアップ・睡眠EXPボーナスなど、計算に使わないものは確認しない
    if (Array.isArray(e.subsRaw)) {
      const bad = [];
      e.subsRaw.forEach((r, i) => {
        if (lv < SUB_OPEN[i]) return;
        if (!r) bad.push(`Lv${SUB_OPEN[i]}が空`);
        else if (PKO.isKnownSubSkill && !PKO.isKnownSubSkill(r)) bad.push(`Lv${SUB_OPEN[i]}「${r}」が分からない`);
      });
      if (bad.length) out.push({ key: "sub", text: `サブスキル:${bad.join("、")}` });
    }
    return out;
  };

  // 1匹の3枠の食材名(データの書き方)。幻のポケモンは mi、ほかは pat から
  PKO.entryIngs = function (e, poke) {
    poke = poke || {};
    if (poke.mewIngredients && e.mi && e.mi.some(Boolean)) return [0, 1, 2].map(k => e.mi[k] || "");
    return e.pat.split("").map(c => ({ a: poke.ingredientA, b: poke.ingredientB, c: poke.ingredientC }[c] || ""));
  };

  // まっしろミント使用済み判定(CSVの「まっしろミント」列)
  const MINT_TRUE = new Set(["1", "true", "あり", "有", "○", "◯", "〇", "使用", "使用済", "使用済み", "済", "yes", "on", "mint", "ミント", "✓", "✔"]);
  PKO.isMintUsed = function (v) {
    const s = String(v ?? "").normalize("NFKC").trim().toLowerCase();
    return !!s && MINT_TRUE.has(s);
  };
  const escRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // 自動生成ラベル(「種族名 LvXX」または「種族名 LvXX (2)」等)かどうか
  PKO.isAutoLabel = function (label, species) {
    const l = String(label ?? "").trim();
    if (!l) return true;
    const p = String(species ?? "").trim();
    if (!p) return false;
    return new RegExp(`^${escRe(p)}\\s+Lv\\.?\\d+(?:\\s*\\(\\d+\\))?$`, "i").test(l);
  };
  PKO.hasExplicitNickname = function (entry) {
    return !!entry && !PKO.isAutoLabel(entry.label, entry.p);
  };

  // CSV → 個体の配列(まだBOXには入れない)。返り値 { entries, notes, error }
  PKO.csvToEntries = function (text, db) {
    const first = text.split(/\r?\n/)[0] || "";
    const delim = (first.includes("\t") && !first.includes(",")) ? "\t" : ",";
    const rows = PKO.parseCsv(text, delim);
    if (rows.length < 2) return { entries: [], notes: [], error: "CSVのデータ行が見つかりません" };
    const head = rows[0].map(h => h.trim());
    const col = n => head.indexOf(n);
    if (col("ポケモン") < 0 || col("レベル") < 0) return { entries: [], notes: [], error: "CSVの見出し(ポケモン・レベル)が見つかりません" };
    let ingMiss = 0, lvUpSub = 0, mintCount = 0;
    const unknownNames = [], unknownNature = new Set(), entries = [];
    const now = Date.now();
    rows.slice(1).forEach((row, ri) => {
      const g = n => { const i = col(n); return i >= 0 ? String(row[i] ?? "").trim() : ""; };
      const name = g("ポケモン");
      const poke = name ? findPokemonByName(db, name) : null;
      if (!poke) { if (name) unknownNames.push(name); return; }
      const same = (a, b) => !!b && PKO.ingKey(a) === PKO.ingKey(b);
      const miss = ["", "", ""];
      const pickSlot = (ing, allowC, k) => {
        if (!ing) return "a";
        if (same(ing, poke.ingredientA)) return "a";
        if (same(ing, poke.ingredientB)) return "b";
        if (allowC && same(ing, poke.ingredientC)) return "c";
        ingMiss++; miss[k] = ing; return "a";
      };
      // 幻のポケモン(ミュウ・ダークライなど):1〜3枠目の食材を選ぶ(mi)。データは js/nito-db.js の mewIngredients
      let mi = null;
      if (poke.mewIngredients) {
        const names = ["食材1", "食材2", "食材3"].map(g);
        mi = PKO.normalizeMi(poke, names);
        if (mi) names.forEach((n, k) => { if (n && !mi[k]) { ingMiss++; miss[k] = n; } });
      }
      const pat = mi ? "aaa" : "a" + pickSlot(g("食材2"), false, 1) + pickSlot(g("食材3"), true, 2);
      const nat = g("せいかく");
      if (nat && !PKO.NATURE_EFFECT[nat]) unknownNature.add(nat);
      let { nu, nd } = PKO.natureToNuNd(nat);
      let natureVal = PKO.NATURE_EFFECT[nat] ? nat : null;
      // まっしろミント使用済み:性格名は元のまま残し、補正なし(nu:"other", nd:"other"、mint:true)にする。計算は js/nito-prep.js が mint を見て補正なしにする
      let mint = false;
      if (PKO.isMintUsed(g("まっしろミント"))) {
        mintCount++;
        nu = "other"; nd = "other";
        mint = true;
      }
      const subsRaw = ["Lv10", "Lv25", "Lv50", "Lv70", "Lv80"].map(h => g(h).replace(/\s/g, ""));
      const subs = subsRaw.map(n => {
        if (n.includes("スキルレベルアップ")) lvUpSub++;
        return PKO.subToShort(n);
      });
      const spText = g("SP").replace(/[,，\s]/g, "");
      // スキルLvは、その種族のメインスキルの上限まで
      const sl = Math.min(PKO.maxSkillLv(poke), Number(g("スキルレベル")) || 6);
      const sleepText = g("一緒に眠った時間").replace(/[,，\s]/g, "").normalize("NFKC").match(/^\d+(\.\d+)?/);
      const raw = { p: poke.name, lv: g("レベル"), sl, pat, nu, nd, subs, label: g("ニックネーム"),
        sp: spText === "" ? null : Number(spText), nature: natureVal, subsRaw, src: "csv", updatedAt: now - ri };
      if (mi) raw.mi = mi;
      if (sleepText) raw.sleepH = Number(sleepText[0]);
      if (mint) raw.mint = true;
      if (miss.some(Boolean)) raw.ingMiss = miss;
      // ミュウ:メインスキル列に、選んだスキル(12種)があれば入れる。「オールマイティー」や空欄は未選択のまま
      if (PKO.isVersatilePoke(poke)) { const sk = PKO.versatileOf(g("メインスキル")); if (sk) raw.sk = sk; }
      const e = PKO.sanitizeEntry(raw);
      if (e) entries.push(e);
    });
    const notes = [];
    if (unknownNames.length) notes.push(`ポケモンのデータ(にとよんツール)にないポケモン${unknownNames.length}件は、計算できないためスキップ(${[...new Set(unknownNames)].slice(0, 5).join("、")})`);
    if (ingMiss) notes.push(`食材がデータと合わない${ingMiss}か所は「a」として登録`);
    if (unknownNature.size) notes.push(`不明なせいかく(${[...unknownNature].join("、")})は補正なしで登録`);
    if (mintCount) notes.push(`まっしろミント使用${mintCount}件は性格補正なしで登録`);
    if (lvUpSub) notes.push(`スキルレベルアップ系のサブスキル${lvUpSub}件は計算では「その他」扱い(スキルレベルを確認してください)`);
    return { entries, notes, error: null };
  };

  // JSON → 個体の配列。返り値 { entries, kind, error }
  PKO.jsonToEntries = function (text) {
    let data;
    try { data = JSON.parse(text); } catch (e) { return { entries: [], kind: null, error: "JSONとして読み込めませんでした" }; }
    let arr, kind;
    if (data && data.app === PKO.APP_NAME && Array.isArray(data.box)) { arr = data.box; kind = "app"; }
    else if (Array.isArray(data)) { arr = data; kind = "papa"; }
    else if (data && Array.isArray(data.pokemon)) { arr = data.pokemon; kind = "papa"; }
    else return { entries: [], kind: null, error: "対応していない形式のデータです" };
    const now = Date.now();
    const entries = [];
    let invalid = 0;
    arr.forEach((raw, i) => {
      if (!raw || typeof raw !== "object") { invalid++; return; }
      const r = kind === "app" ? raw : Object.assign({}, raw, { sp: null, nature: null, subsRaw: null, pin: null, src: "json", updatedAt: now - i });
      const e = PKO.sanitizeEntry(r);
      if (e) entries.push(e); else invalid++;
    });
    return { entries, kind, invalid, error: null };
  };

  // ---- 同種族・同ニックネームのマージ ----
  const NU_SHORT = { other: "なし", speedUp: "おてスピ↑", foodUp: "食材↑", skillUp: "スキル↑" };
  const ND_SHORT = { other: "なし", speedDown: "おてスピ↓", foodDown: "食材↓", skillDown: "スキル↓" };
  function fmtNature(e) {
    const corr = e.mint ? "補正なし・ミント" : (e.nu === "other" && e.nd === "other") ? "補正なし" : `${NU_SHORT[e.nu] || e.nu}/${ND_SHORT[e.nd] || e.nd}`;
    return e.nature ? `${e.nature}(${corr})` : corr;
  }
  function subDisp(e, i) {
    const r = e.subsRaw && e.subsRaw[i];
    if (r) return r;
    const s = e.subs && e.subs[i];
    return (!s || s === "その他") ? "なし" : PKO.subToFormal(s);
  }

  // 既存個体 existing に、取り込み個体 incoming の更新対象項目を反映した個体と差分一覧を返す
  PKO.mergeEntry = function (existing, incoming, db) {
    const poke = Array.isArray(db) ? (db.find(p => p.name === existing.p) || null) : null;
    const isMythIng = !!(poke && poke.mewIngredients);
    const isVersatile = PKO.isVersatilePoke(poke);

    // サブスキル:取り込み側に subsRaw があれば反映、なければ(パパさんJSON等)変わらない枠の正式名は残す
    const nextSubs = incoming.subs.slice();
    let nextSubsRaw = null;
    if (Array.isArray(incoming.subsRaw)) {
      nextSubsRaw = incoming.subsRaw.slice();
    } else if (Array.isArray(existing.subsRaw)) {
      nextSubsRaw = [0, 1, 2, 3, 4].map(i => nextSubs[i] === existing.subs[i] ? existing.subsRaw[i] : PKO.subToFormal(nextSubs[i]));
    }

    // せいかく・補正:取り込み側に性格名があれば反映。なければ(パパさんJSON等)補正が同じなら既存の性格名を維持
    let nextNature = incoming.nature || null;
    const nextNu = incoming.nu, nextNd = incoming.nd;
    // ミント:CSV は列のとおり。パパさんJSON等は、補正が同じなら既存のミントの印を維持
    let nextMint = !!incoming.mint;
    if (incoming.src === "json" && nextNu === existing.nu && nextNd === existing.nd) nextMint = !!existing.mint;
    if (!nextNature && incoming.src === "json" && nextNu === existing.nu && nextNd === existing.nd) {
      nextNature = existing.nature || null;
    }

    // SP:取り込み側に値がある場合のみ更新
    const nextSp = incoming.sp != null ? incoming.sp : existing.sp;

    // 幻のポケモン:食材(mi)・メインスキル(sk)が変わっていれば反映
    const prevMi = Array.isArray(existing.mi) ? existing.mi.slice() : null;
    let nextMi = prevMi;
    let miChanged = false;
    if (isMythIng && Array.isArray(incoming.mi) && incoming.mi.some(Boolean)) {
      nextMi = incoming.mi.slice();
      miChanged = JSON.stringify(prevMi || ["", "", ""]) !== JSON.stringify(nextMi);
    }
    const prevSk = existing.sk || "";
    let nextSk = prevSk;
    if (isVersatile && incoming.sk) {
      nextSk = incoming.sk;
    }

    // 変更項目に応じて ingMiss / chkOk をリセット・再評価
    let nextIngMiss = existing.ingMiss ? existing.ingMiss.slice() : undefined;
    if (miChanged) {
      nextIngMiss = (incoming.ingMiss && incoming.ingMiss.some(Boolean)) ? incoming.ingMiss.slice() : undefined;
    }
    const lvChanged = incoming.lv !== existing.lv;
    let nextChkOk = Array.isArray(existing.chkOk) ? existing.chkOk.slice() : undefined;
    if (nextChkOk && (lvChanged || miChanged)) {
      nextChkOk = nextChkOk.filter(x => !x.startsWith("empty:"));
      if (!nextChkOk.length) nextChkOk = undefined;
    }

    const raw = {
      // 既存個体から引き継ぐ項目: id・pin は必ず引き継ぎ、genki・sex・shiny・fav は取り込み側に指定がなければ引き継ぐ
      id: existing.id,
      label: existing.label,
      p: existing.p,
      pat: existing.pat,
      pin: existing.pin,
      genki: incoming.genki != null ? incoming.genki : existing.genki,
      sex: incoming.sex || existing.sex,
      sleepH: incoming.sleepH != null ? incoming.sleepH : existing.sleepH,   // 取り込み側が空欄なら、今の値を残す
      shiny: incoming.shiny === true ? true : existing.shiny,
      fav: Array.isArray(incoming.fav) && incoming.fav.length ? incoming.fav.slice() : (Array.isArray(existing.fav) ? existing.fav.slice() : undefined),
      // 更新する項目
      lv: incoming.lv,
      sl: incoming.sl,
      subs: nextSubs,
      subsRaw: nextSubsRaw,
      nature: nextNature,
      mint: nextMint || undefined,
      nu: nextNu,
      nd: nextNd,
      sp: nextSp,
      mi: nextMi || undefined,
      sk: nextSk || undefined,
      ingMiss: nextIngMiss,
      chkOk: nextChkOk,
      src: incoming.src || existing.src,
      updatedAt: Date.now()
    };
    const entry = PKO.sanitizeEntry(raw);

    // 変更差分を作成
    const diffs = [];
    if (existing.lv !== entry.lv) diffs.push({ field: "lv", label: "レベル", before: `Lv.${existing.lv}`, after: `Lv.${entry.lv}` });
    if (existing.sl !== entry.sl) diffs.push({ field: "sl", label: "スキルLv", before: `Lv.${existing.sl}`, after: `Lv.${entry.sl}` });
    if (existing.nu !== entry.nu || existing.nd !== entry.nd || (existing.nature || "") !== (entry.nature || "") || !!existing.mint !== !!entry.mint) {
      diffs.push({ field: "nature", label: "せいかく", before: fmtNature(existing), after: fmtNature(entry) });
    }
    const subChanges = [];
    for (let i = 0; i < 5; i++) {
      const b = subDisp(existing, i), a = subDisp(entry, i);
      if (b !== a) subChanges.push(`${PKS.SUB_LABELS[i]}: ${b} → ${a}`);
    }
    if (subChanges.length) diffs.push({ field: "subs", label: "サブスキル", before: "", after: subChanges.join(" / ") });
    if (existing.sp !== entry.sp && entry.sp != null) {
      diffs.push({ field: "sp", label: "SP", before: existing.sp != null ? String(existing.sp) : "未設定", after: String(entry.sp) });
    }
    if (existing.sleepH !== entry.sleepH && entry.sleepH != null) {
      diffs.push({ field: "sleepH", label: "一緒に眠った時間", before: existing.sleepH != null ? `${existing.sleepH}時間` : "未入力", after: `${entry.sleepH}時間` });
    }
    if (isMythIng && miChanged) {
      const fmtMi = m => (m && m.some(Boolean)) ? [0, 1, 2].map(k => m[k] || "空").join(" / ") : "未設定";
      diffs.push({ field: "mi", label: "食材", before: fmtMi(prevMi), after: fmtMi(entry.mi) });
    }
    if (isVersatile && prevSk !== (entry.sk || "")) {
      diffs.push({ field: "sk", label: "メインスキル", before: prevSk || "未選択", after: entry.sk || "未選択" });
    }
    return { entry, diffs };
  };

  // 取り込み計画を作成(まだBOXは変更しない)。opts: { merge:boolean, kind?, invalid?, notes? }
  PKO.planImport = function (box, entries, db, opts) {
    opts = opts || {};
    const merge = !!opts.merge;
    const resolved = [];
    let unknown = 0;
    for (const raw of entries || []) {
      const e = Object.assign({}, raw, { subs: raw.subs.slice(), subsRaw: raw.subsRaw ? raw.subsRaw.slice() : null });
      if (raw.mi) e.mi = raw.mi.slice();
      if (raw.ingMiss) e.ingMiss = raw.ingMiss.slice();
      if (db && db.length && !db.some(p => p.name === e.p)) {
        const f = PKO.findPokemonByName(db, e.p);   // 「ガーディ(ヒスイ)」のように、かっこや空白の書き方だけ違う名前は、データの名前に直す
        if (!f) { unknown++; continue; }
        e.p = f.name;
      }
      resolved.push(e);
    }

    // 同一バッチ内で同種族・同ニックネームが重複している場合は曖昧なのでマージ対象外にする
    const batchCount = new Map();
    if (merge) {
      for (const e of resolved) {
        if (!PKO.hasExplicitNickname(e)) continue;
        const k = e.p + "\0" + e.label;
        batchCount.set(k, (batchCount.get(k) || 0) + 1);
      }
    }

    const adds = [], merges = [], multi = [];   // multi = 同じ取り込みに同じ種族・同じニックネームが2件以上あり、マージせず新しく入れる個体
    let dup = 0;
    const plannedAdds = [];
    const sleepUsed = new Set();   // 眠った時間だけを更新する相手に、同じ個体を2回使わない
    // この取り込みで、ニックネームで更新先が決まっている個体は、眠った時間だけの更新の相手にしない(別の個体の時間で上書きしないため)
    if (merge) for (const e of resolved) {
      if (!PKO.hasExplicitNickname(e) || batchCount.get(e.p + "\0" + e.label) !== 1) continue;
      const m = box.filter(x => x.p === e.p && x.label === e.label);
      if (m.length === 1) sleepUsed.add(m[0]);
    }
    // sameContent が比べない所(ニックネーム・性格名・サブスキルの正式名)が食い違う子は、別の個体とみなす
    const clash = (x, e) => (PKO.hasExplicitNickname(x) && PKO.hasExplicitNickname(e) && x.label !== e.label)
      || !!(x.nature && e.nature && x.nature !== e.nature)
      || [0, 1, 2, 3, 4].some(i => { const a = x.subsRaw && x.subsRaw[i], b = e.subsRaw && e.subsRaw[i]; return !!(a && b && a !== b); });
    for (const e of resolved) {
      if (merge && PKO.hasExplicitNickname(e) && batchCount.get(e.p + "\0" + e.label) === 1) {
        const matches = box.filter(x => x.p === e.p && x.label === e.label);
        if (matches.length === 1) {
          const m = PKO.mergeEntry(matches[0], e, db);
          if (!m.diffs.length) { dup++; continue; }
          merges.push({ existing: matches[0], incoming: e, merged: m.entry, diffs: m.diffs });
          continue;
        }
      }
      // 同じ内容(眠った時間は比べない)の個体がBOXにあり、眠った時間だけが違うときは、捨てずに更新の候補にする。相手が1匹に決まらないときは、同じニックネームのものだけ
      if (merge && e.sleepH != null) {
        const same = box.filter(x => !sleepUsed.has(x) && PKS.sameContent(x, e) && !clash(x, e));
        const named = same.filter(x => x.label === e.label);
        const target = named.length === 1 ? named[0] : same.length === 1 ? same[0] : null;
        if (target && target.sleepH !== e.sleepH) {
          const m = PKO.mergeEntry(target, e, db);
          if (m.diffs.length) { sleepUsed.add(target); merges.push({ existing: target, incoming: e, merged: m.entry, diffs: m.diffs }); continue; }
        }
        if (target) sleepUsed.add(target);
      }
      if (box.some(x => PKS.sameContent(x, e)) || plannedAdds.some(x => PKS.sameContent(x, e))) { dup++; continue; }
      plannedAdds.push(e);
      adds.push(e);
      if (merge && PKO.hasExplicitNickname(e) && batchCount.get(e.p + "\0" + e.label) > 1) multi.push(e);
    }
    return {
      adds, merges, multi, dup, unknown,
      invalid: opts.invalid || 0,
      notes: (opts.notes || []).slice(),
      kind: opts.kind || null,
      error: null
    };
  };

  // 画面から取り込んだ下書きごとの結果(OCR の「まとめてBOXに入れる」用)。入らなかった下書きに理由を付ける
  // before = 取り込み前のBOX、r = applyImportPlan の結果、entries = 下書きから作った個体(planImport に渡したもの)
  PKO.draftOutcomes = function (before, r, plan, choice, entries) {
    const fresh = r.box.filter(b => !before.includes(b));
    const merging = !(choice && choice.action === "new");
    return entries.map(e => {
      if (fresh.some(b => PKS.sameContent(b, e) || (b.p === e.p && b.label === e.label))) return { ok: true, reason: "" };
      if (before.some(b => PKS.sameContent(b, e))) return { ok: false, reason: "同じ内容の個体がすでにBOXにあります" };
      if (merging && (plan.merges || []).some(m => m.incoming.p === e.p && m.incoming.label === e.label)) return { ok: false, reason: "更新を見送りました" };
      if (r.over) return { ok: false, reason: `BOXは${PKO.BOX_MAX}匹までなので入りませんでした` };
      return { ok: false, reason: "同じ内容の個体が、ほかの下書きにあります" };
    });
  };

  PKO.planImportText = function (box, text, db, opts) {
    text = String(text || "").trim();
    const isJson = /^[\[{]/.test(text);
    const r = isJson ? PKO.jsonToEntries(text) : PKO.csvToEntries(text, db);
    if (r.error) return { adds: [], merges: [], dup: 0, unknown: 0, invalid: 0, notes: [], kind: null, error: r.error };
    return PKO.planImport(box, r.entries, db, { merge: !!(opts && opts.merge), kind: r.kind, invalid: r.invalid, notes: r.notes });
  };

  // 取り込み計画を適用する。box は書き換えずに新しい配列を返す
  // choice: { action: "merge" | "new", ids?: Set<string> | string[] }
  PKO.applyImportPlan = function (box, plan, choice) {
    if (plan.error) return { box, added: 0, merged: 0, message: plan.error, ok: false };
    choice = choice || { action: "merge" };
    const out = box.slice();
    let added = 0, merged = 0, dup = plan.dup || 0, over = 0, skipped = 0;
    const multiAdded = [];
    const toAdd = (plan.adds || []).slice();

    if (choice.action === "new") {
      for (const m of plan.merges || []) toAdd.push(m.incoming);
    } else {
      const idSet = choice.ids ? new Set(choice.ids) : null;
      for (const m of plan.merges || []) {
        if (idSet && !idSet.has(m.existing.id)) { skipped++; continue; }
        const idx = out.findIndex(x => x.id === m.existing.id);
        if (idx >= 0) { out[idx] = m.merged; merged++; }
      }
    }

    for (const raw of toAdd) {
      const e = Object.assign({}, raw, { subs: raw.subs.slice(), subsRaw: raw.subsRaw ? raw.subsRaw.slice() : null });
      if (raw.mi) e.mi = raw.mi.slice();
      if (raw.ingMiss) e.ingMiss = raw.ingMiss.slice();
      if (out.some(x => PKS.sameContent(x, e))) { dup++; continue; }
      if (out.length >= PKO.BOX_MAX) { over++; continue; }
      if (out.some(x => x.id === e.id)) e.id = PKS.newSavedId();
      if (plan.kind !== "app") e.id = PKS.newSavedId();
      e.label = PKS.uniqueLabel(out, e.label);
      out.push(e);
      added++;
      if (plan.multi && plan.multi.includes(raw)) multiAdded.push({ p: e.p, label: raw.label });   // 名前は(2)をつける前のもの
    }

    const parts = [];
    if (merged) parts.push(`${merged}件を更新`);
    if (added || !merged) parts.push(`${added}件を追加`);
    if (skipped) parts.push(`更新を見送った${skipped}件はスキップ`);
    if (dup) parts.push(`同じ内容${dup}件はスキップ`);
    if (plan.unknown) parts.push(`ポケモンのデータ(にとよんツール)にないポケモン${plan.unknown}件は、計算できないためスキップ`);
    if (plan.invalid) parts.push(`不正なデータ${plan.invalid}件はスキップ`);
    if (over) parts.push(`上限(${PKO.BOX_MAX}匹)を超えた${over}件はスキップ`);
    if (multiAdded.length) {
      // 名前が決められないので、マージせず新しい個体として入れたことを知らせる。隠す設定が ON のときはニックネームを出さない
      const masked = PKO.isMaskSpecies && PKO.isMaskSpecies();
      const names = [...new Set(multiAdded.map(e => masked ? e.p : `${e.p}「${e.label}」`))];
      parts.push(`同じ取り込みに同じ種族・同じニックネームの個体が複数あったので、マージせず新しい個体として入れました(${multiAdded.length}件:${names.slice(0, 3).join("、")}${names.length > 3 ? "ほか" : ""})`);
    }
    for (const n of plan.notes || []) parts.push(n);
    return { box: out, added, merged, dup, over, skipped, multiAdded: multiAdded.length, message: parts.join("/"), ok: (added + merged) > 0 };
  };

  // 取り込み:テキストの形式を見分けて、BOXに足す。box は書き換えずに新しい配列を返す
  PKO.importText = function (box, text, db, opts) {
    const plan = PKO.planImportText(box, text, db, opts);
    if (plan.error) return { box, added: 0, merged: 0, message: plan.error, ok: false };
    return PKO.applyImportPlan(box, plan, { action: "merge" });
  };

  // ---- 書き出し ----
  PKO.exportAppJson = function (box) {
    return JSON.stringify({ app: PKO.APP_NAME, version: 1, engine: PKO.ENGINE_VERSION, exportedAt: new Date().toISOString(), box }, null, 2);
  };
  // パパさんツール用:追加項目を消して、SP上位200匹に絞る
  PKO.toPapaEntry = function (e) {
    const o = { id: e.id, label: e.label, p: e.p, lv: e.lv, pat: e.pat, nu: e.nu, nd: e.nd, subs: e.subs.slice(), sl: e.sl };
    if (e.sk) o.sk = PKO.papaSkillName(e.sk);
    if (e.mi) o.mi = e.mi.slice();
    return o;
  };
  PKO.exportPapaJson = function (box) {
    const list = box.slice().sort(PKO.compareBySp).slice(0, PKO.PAPA_MAX).map(PKO.toPapaEntry);
    return JSON.stringify({ app: "pokesleep-ingredient-simulator", version: 1, exportedAt: new Date().toISOString(), pokemon: list }, null, 2);
  };
  // CSV(IVimporter と同じ見出し+末尾にSP)
  PKO.exportCsv = function (box, db) {
    const q = v => { const s = String(v ?? ""); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const lines = [CSV_HEADER.join(",")];
    for (const e of box) {
      const poke = db.find(p => p.name === e.p) || {};
      const ings = PKO.entryIngs(e, poke);
      const subs = e.subs.map((s, i) => (e.subsRaw && PKO.subToShort(e.subsRaw[i]) === s && e.subsRaw[i]) ? e.subsRaw[i] : PKO.subToFormal(s));
      // 性格が「わからない」(未選択で補正なし)の個体は空欄で書き出す。取り込み直しても「わからない」のまま(要確認の印も残る)
      // ミントを使った子は、元の性格名と、ミント列の印(1)で書き出す。取り込み直しても同じになる
      const nat = e.mint ? (e.nature || "") : (!e.nature && e.nu === "other" && e.nd === "other") ? "" : (e.nature && (() => { const r = PKO.natureToNuNd(e.nature); return r.nu === e.nu && r.nd === e.nd; })()) ? e.nature : PKO.nuNdToNature(e.nu, e.nd);
      lines.push([e.label, e.p, e.lv, e.sl, ...ings, PKO.isVersatilePoke(poke) ? PKO.versatileOf(e.sk) : (poke.skillType || ""), nat, e.mint ? "1" : "", ...subs, e.sleepH ?? "", "", "", e.sp ?? ""].map(q).join(","));
    }
    return lines.join("\r\n") + "\r\n";
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

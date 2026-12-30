/* 詳細画面の読み取り結果(Reader.analyze)を、BOXの1匹の下書きにする。
 * 照合のしかたは IVimporter の app.js(applyReading / guessSpecies / applyIngredients)と同じ。
 * そのうえで、engine のポケモン名(pokemon_data.json)に直し、食材の並び(pat)・SP・性格の▲▲/▼▼・
 * おてつだい時間と最大所持数の照合を足す。
 * 先に ocr/data/*.js・ocr/match.js・engine/calc.js・js/defs.js・js/convert.js を読み込むこと。 */
(function (root) {
  "use strict";
  const PKO = root.PKO = root.PKO || {};

  // IVimporter の種族名 → engine(元ツール)の名前
  const NAME_MAP = {
    "ピカチュウ(ハロウィン)": "ハロウィンピカチュウ", "ピカチュウ(ホリデー)": "ホリデーピカチュウ",
    "イーブイ(ハロウィン)": "ハロウィンイーブイ", "イーブイ(ホリデー)": "ホリデーイーブイ",
    "キュウコン(アローラ)": "キュウコン（アローラのすがた）",
    "ガーディ(ヒスイ)": "ガーディ (ヒスイ)", "ウインディ(ヒスイ)": "ウインディ (ヒスイ)", "リオル(ホリデー)": "リオル (ホリデー)",
    "パンプジン(こだましゅ)": "パンプジン（こだましゅ）", "パンプジン(ちゅうだましゅ)": "パンプジン（ちゅうだましゅ）",
    "パンプジン(おおだましゅ)": "パンプジン（おおだましゅ）", "パンプジン(ギガだましゅ)": "パンプジン（ギガだましゅ）",
    "ストリンダー(ハイ)": "ストリンダー（ハイなすがた）", "ストリンダー(ロー)": "ストリンダー（ローなすがた）"
  };
  PKO.OCR_NAME_MAP = NAME_MAP;
  const toEngineName = (name, db) => {
    if (!name) return null;
    const n = NAME_MAP[name] || name;
    return db.some(p => p.name === n) ? n : null;
  };
  // engine にない種族(進化前など)は、進化の行き先のうち engine にあるものを候補にする
  PKO.engineOptions = function (species, db) {
    const direct = toEngineName(species, db);
    if (direct) return { list: [direct], evolved: false };
    if (!species || typeof Match === "undefined") return { list: [], evolved: false };
    const list = [...new Set(Match.descendants(species).map(n => toEngineName(n, db)).filter(Boolean))];
    const fin = Match.finals(species).map(n => toEngineName(n, db)).filter(Boolean);
    list.sort((a, b) => (fin.includes(b) ? 1 : 0) - (fin.includes(a) ? 1 : 0));
    return { list, evolved: list.length > 0 };
  };

  // 食材の名前の並び → pat(aab など)
  PKO.patFromIngredients = function (ing, p) {
    if (!p || !ing || !ing[0]) return { pat: "aab", ok: false };
    // 読み取りの辞書は「おいしいシッポ」「ふといながねぎ」、データは「おいしいしっぽ」「ふといナガネギ」なので、かなの違いを無視して比べる
    const eq = (a, b) => !!b && PKO.ingKey(a) === PKO.ingKey(b);
    const s2 = eq(ing[1], p.ingredientA) ? "a" : eq(ing[1], p.ingredientB) ? "b" : null;
    const s3 = eq(ing[2], p.ingredientA) ? "a" : eq(ing[2], p.ingredientB) ? "b" : eq(ing[2], p.ingredientC) ? "c" : null;
    if (!eq(ing[0], p.ingredientA) || !s2 || !s3) return { pat: "a" + (s2 || "a") + (s3 || "b"), ok: false };
    return { pat: "a" + s2 + s3, ok: true };
  };

  // ▲▲/▼▼ の項目 → nu/nd
  PKO.nuNdFromEffects = function (upCode, downCode) {
    return {
      nu: { s: "speedUp", f: "foodUp", k: "skillUp" }[upCode] || "other",
      nd: { s: "speedDown", f: "foodDown", k: "skillDown" }[downCode] || "other"
    };
  };
  // 性格名 → [上がる項目, 下がる項目](s/e/f/k/x)
  const effectsOf = nat => PKO.NATURE_EFFECT[nat] || null;

  // おてつだい時間(秒)と最大所持数の見込み。詳細画面に出る値と同じ式(手元のスクショで確認:ジバコイル Lv60 で 2542秒)。データはにとよんツールのもの(js/nito-db.js)
  PKO.expectedStats = function (draft, db) {
    const p = db.find(x => x.name === draft.shownEngine);
    if (!p || !p.helpTime) return null;
    const lv = Number(draft.lv);
    if (!Number.isFinite(lv) || lv < 1) return null;
    const subs = draft.subs || [];
    const act = subs.filter((_, i) => lv >= PKS.SUB_UNLOCK[i]);
    const cnt = s => act.filter(x => x === s).length;
    let tf = 1;
    if (draft.nu === "speedUp") tf *= 0.9;
    if (draft.nd === "speedDown") tf *= 1.075;
    const speed = Math.min(0.35, cnt("おてスピM") * 0.14 + cnt("おてスピS") * 0.07);
    // にとよんツールの式(PokemonIv.frequencyWithHelpingBonus):元の時間 × (レベル × 性格 × (1−おてスピ) を小数4桁で切り捨て)
    const time = Math.floor(p.helpTime * (Math.trunc(((501 - lv) / 500) * tf * (1 - speed) * 10000) / 10000));
    const inv = p.maxInventory != null ? p.maxInventory + cnt("最大所持数アップS") * 6 + cnt("最大所持数アップM") * 12 + cnt("最大所持数アップL") * 18 : null;
    return { time, inv };
  };
  const fmtTime = s => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = s % 60; return (h ? h + "時間" : "") + m + "分" + ss + "秒"; };
  PKO.fmtHelpTime = fmtTime;

  // 読み取った時間・所持数と、見込みとの照合。返り値 { time:{state,text}, inv:{state,text} }
  // state: ok / warn / none。所持数は、一緒に眠った時間のリボンや進化で増えるので、見込み以上・+15個までは ok
  PKO.checkStats = function (draft, db) {
    const e = PKO.expectedStats(draft, db);
    const out = { time: { state: "none", text: "" }, inv: { state: "none", text: "" } };
    if (!e) {
      const why = draft.shownEngine ? "" : "(写っている種族が計算のデータにないため)";
      out.time.text = out.inv.text = "見込みを出せません" + why;
      return out;
    }
    // 種族を名前ではなく推定で決めたとき(ニックネームの個体)は、進化前の個体かもしれない。合わなくても警告にしない
    const guessed = !!draft.speciesGuessed, as = guessed ? `(${draft.shownEngine}として)` : "";
    if (draft.timeRead != null) {
      const d = draft.timeRead - e.time, r = Math.abs(d) / e.time;
      if (Math.abs(d) <= 2) out.time = { state: "ok", text: `見込み${as} ${fmtTime(e.time)} と一致` };
      else if (guessed) out.time = { state: "none", text: `見込み${as} ${fmtTime(e.time)} と合いません。進化前の個体なら、この照合は使えません` };
      else out.time = { state: "warn", text: `見込み ${fmtTime(e.time)} と ${d > 0 ? "+" : ""}${d}秒ずれています(${(r * 100).toFixed(1)}%)。レベル・性格・おてつだいスピードの読み間違いか、リボンなどの補正かもしれません` };
    } else out.time.text = `見込み${as} ${fmtTime(e.time)}(画面の値は読めませんでした)`;
    if (draft.invRead != null && e.inv != null) {
      const d = draft.invRead - e.inv;
      if (d >= 0 && d <= 15) out.inv = { state: "ok", text: d === 0 ? `見込み${as} ${e.inv}個と一致` : `見込み${as} ${e.inv}個 +${d}(リボンや進化の分とみられます)` };
      else if (guessed) out.inv = { state: "none", text: `見込み${as} ${e.inv}個と合いません。進化前の個体なら、この照合は使えません` };
      else out.inv = { state: "warn", text: `見込み ${e.inv}個 と ${d > 0 ? "+" : ""}${d}個ずれています。最大所持数アップやレベルの読み間違いかもしれません` };
    } else if (e.inv != null) out.inv.text = `見込み${as} ${e.inv}個(画面の値は読めませんでした)`;
    return out;
  };

  // 読み取り結果 → 下書き
  PKO.draftFromReading = function (read, db) {
    const low = new Set(), notes = [...(read.warnings || [])];
    const d = { low, notes, crops: read.crops || {}, read };

    // 種族・ニックネーム(IVimporter の applyReading と同じ)
    const sp = Match.species(read.name);
    let species = sp.species, candidates = sp.candidates || [];
    d.nickname = sp.nickname || "";
    if (sp.confidence === "low") low.add("species");
    if (!species && !candidates.length) {
      const g = Match.guessSpecies(read.skillName, read.clues, {});
      if (g.kind === "single") { species = g.species; low.add("species"); d.speciesGuessed = true; notes.push(`名前が種族名ではないため、メインスキルと食材から「${g.species}」と推定しました`); }
      else if (g.kind === "choose") { candidates = g.options; low.add("species"); d.speciesGuessed = true; notes.push(`メインスキルと食材から、種族の候補を${g.options.length}種に絞りました。選んでください`); }
    }
    if (!species && candidates.length) species = candidates[0];
    d.shown = species || "";                       // 画面に写っている種族(IVimporter の名前)
    d.speciesCandidates = candidates;

    // engine の名前(進化前は進化後を候補にする)
    const eo = PKO.engineOptions(species, db);
    d.shownEngine = toEngineName(species, db);
    d.p = eo.list[0] || "";
    d.pOptions = eo.list;
    if (eo.evolved) { low.add("species"); notes.push(`「${species}」は計算のデータにないため、進化後の「${d.p}」として登録します(違うときは選び直してください)`); }
    if (!d.p) { low.add("species"); notes.push("種族を決められませんでした。選んでください"); }

    d.lv = read.level ?? "";
    if (read.level == null) low.add("lv");
    d.sl = read.skillLevel ?? "";
    if (read.skillLevel == null) low.add("sl");
    // 上限は種族のメインスキルごと(6〜8)。超える値は上限として扱う
    const slMax = PKO.maxSkillLv(db.find(x => x.name === d.p));
    if (d.p && read.skillLevel > slMax) notes.push(`スキルレベル${read.skillLevel}は、この種族の上限の${slMax}として扱われます`);

    // サブスキル(正式名 → 略称)
    d.subsRaw = read.sub.map((t, i) => {
      const m = Match.subskill(t, read.subColor[i]);
      if (m.confidence !== "high") low.add("sub" + i);
      return m.value || "";
    });
    d.subs = d.subsRaw.map(PKO.subToShort);

    // 性格。名前が読めなければ ▲▲/▼▼ の項目名から決める
    const eff = read.extra && read.extra.eff;
    const nm = Match.nature(read.nature);
    d.nature = PKO.NATURE_EFFECT[nm.value] ? nm.value : null;
    if (d.nature) {
      const r = PKO.natureToNuNd(d.nature);
      d.nu = r.nu; d.nd = r.nd;
      if (nm.confidence !== "high") low.add("nature");
      // ▲▲/▼▼ と食い違っていないか
      const ex = effectsOf(d.nature);
      if (eff && ex && ex.length && ((eff.up && eff.up.code && eff.up.code !== ex[0]) || (eff.down && eff.down.code && eff.down.code !== ex[1]))) {
        low.add("nature");
        notes.push(`性格「${d.nature}」と、右の▲▲/▼▼(${eff.up ? eff.up.label : "?"} / ${eff.down ? eff.down.label : "?"})が合いません`);
      }
    } else {
      low.add("nature");
      if (eff && (eff.up || eff.down)) {
        const r = PKO.nuNdFromEffects(eff.up && eff.up.code, eff.down && eff.down.code);
        d.nu = r.nu; d.nd = r.nd;
        notes.push(`性格の名前を読めなかったため、▲▲/▼▼(${eff.up ? eff.up.label : "なし"} / ${eff.down ? eff.down.label : "なし"})から補正を決めました`);
      } else { d.nu = "other"; d.nd = "other"; notes.push("性格を読めませんでした。選んでください"); }
    }

    // 食材(種族が決まってから。IVimporter の applyIngredients と同じ)
    const ingr = species ? Match.ingredients(species, read.clues) : { ing: ["", "", ""], low: [] };
    d.ing = ingr.ing;
    const pdb = db.find(x => x.name === d.p);
    const pf = PKO.patFromIngredients(ingr.ing, pdb);
    d.pat = pf.pat;
    if (ingr.low.length || !pf.ok) low.add("pat");

    // SP
    const spr = read.extra && read.extra.sp;
    d.sp = spr ? (spr.value ?? spr.guess ?? "") : "";
    if (!spr || spr.value == null) low.add("sp");

    // おてつだい時間・最大所持数
    const t = read.extra && read.extra.time, iv = read.extra && read.extra.inv;
    d.timeRead = t ? t.value : null;
    d.invRead = iv ? iv.value : null;
    d.checks = PKO.checkStats(d, db);
    return d;
  };

  // 下書き → BOXの1匹
  PKO.entryFromDraft = function (d, db) {
    const slMax = PKO.maxSkillLv((db || []).find(x => x.name === d.p));
    return PKO.sanitizeEntry({
      p: d.p, label: d.nickname || "", lv: d.lv, sl: Math.min(slMax, Number(d.sl) || 1), pat: d.pat, nu: d.nu, nd: d.nd,
      subs: d.subs, subsRaw: d.subsRaw, nature: d.nature, sp: d.sp === "" ? null : d.sp, src: "ocr", pin: null, updatedAt: Date.now()
    });
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

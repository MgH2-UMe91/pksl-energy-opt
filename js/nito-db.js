/* ポケモンのデータを、にとよんツール(nito/nito-calc.js の NITO.pokemons)から作る。
 * 形は元ツール(パパさんツール)の engine/pokemon_data.json と同じ項目にして、engine と画面のどちらもそのまま使えるようにする。
 *  ・名前:元ツールにもいるポケモンは元ツールの名前(BOXの保存データ・書き出しと合わせるため)。いないポケモン(ラッキー・ダークライ・進化前など)は、にとよんの日本語名
 *  ・食材の名前:元ツールの名前(料理のレシピと合わせるため。「ふといながねぎ」→「ふといナガネギ」など、かなの違いだけ)
 *  ・数値(おてつだい時間・食材確率・スキル確率・食材の個数・最大所持数・タイプ・とくい・メインスキル):にとよんの値
 *  ・ミュウの食材とスキルの選び方(mewIngredients・mewSkills)は、元ツールのものを残す
 * nito: にとよんの英語名、nitoSkill: にとよんのスキル名(計算は js/nito-prep.js がこれで行う)。
 * 画面と Worker の両方で使う(document を使わない)。 */
(function (root) {
  "use strict";
  const PKO = root.PKO = root.PKO || {};
  const SPEC = { Ingredients: "食材", Berries: "きのみ", Skills: "スキル", All: "オール" };
  const kata = s => String(s || "").normalize("NFKC").replace(/\s+/g, "").replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));

  let ingNameMap = null;
  // にとよんの食材(英語) → 元ツールの食材名
  PKO.nitoIngName = function (en) {
    const N = root.NITO;
    const ja = (N.ja.ingredients[en] || en);
    if (!ingNameMap) {
      ingNameMap = new Map();
      const list = (root.ENERGY_INGREDIENTS || []);
      for (const x of list) ingNameMap.set(kata(x), x);
    }
    return ingNameMap.get(kata(ja)) || ja;
  };
  // 元ツールの食材名 → にとよんの食材(英語)
  PKO.nitoIngEn = function (jp) {
    const N = root.NITO;
    for (const [en, ja] of Object.entries(N.ja.ingredients)) if (kata(ja) === kata(jp)) return en;
    return null;
  };

  // その種族のメインスキルの最大レベル(6〜8)。rec は buildNitoDb の1件。ミュウ(オールマイティー)は8(選んだスキルの上限は、計算のときに当てる)
  PKO.maxSkillLv = function (rec) {
    return rec && rec.nitoSkill ? root.NITO.getMaxSkillLevel(rec.nitoSkill) : 8;
  };

  // papaDb: engine/pokemon_data.json、energy: engine/energy_data.json
  PKO.buildNitoDb = function (papaDb, energy) {
    const N = root.NITO;
    root.ENERGY_INGREDIENTS = energy.ingredients.map(x => x.jp);
    ingNameMap = null;
    const keyOf = s => PKO.nameKey(String(s).normalize("NFKC").replace(/\s+/g, ""));
    const aliasKey = ja => { const h = String(ja).normalize("NFKC").replace(/\s+/g, ""); return keyOf(PKO.NAME_ALIASES[h] || h); };
    const papaByKey = new Map(papaDb.map(p => [keyOf(p.name), p]));
    const out = [], seen = new Set();
    for (const p of N.pokemons) {
      if (!p.name || p.name.startsWith("unknown")) continue;
      if (!(p.frequency > 0)) continue;   // GO Plus+ のピカチュウ(Low Key)など、おてつだい時間が0のポケモンは入れない(週合計が NaN になる。T-036)
      const ja = N.ja.pokemons[p.name] || p.name;
      const papa = papaByKey.get(aliasKey(ja));
      const name = papa ? papa.name : ja;
      if (seen.has(name)) continue;   // ピカチュウ(ハロウィン)が2つあるなど、同じ日本語名は最初のものだけ
      seen.add(name);
      const skillJa = N.ja.skills[p.skill] || p.skill;
      const rec = {
        name, no: p.id, nito: p.name, nitoSkill: p.skill,
        helpTime: p.frequency, ingredientFindRate: p.ingRate, skillRate: p.skillRate,
        // スキル名:元ツールと同じスキルなら元ツールの書き方(空白の有無だけの違い)、違えばにとよんの名前
        skillType: papa && kata(papa.skillType) === kata(skillJa) ? papa.skillType : skillJa,
        type: N.ja.types[p.type] || p.type, category: SPEC[p.specialty] || p.specialty,
        maxInventory: p.carryLimit + 5 * Math.max(0, p.evolutionCount),
        berryCount: (p.specialty === "Berries" || p.specialty === "All") ? 2 : 1,
        fullyEvolved: !!p.isFullyEvolved,
        // 伝説・幻(にとよんの getPokemonRarity:レベル25までの経験値の種類で、1080=伝説、1320=幻)。編成のルールに使う(js/team-rule.js)
        rarity: N.getPokemonRarity(p)
      };
      if (p.ing1) {
        rec.ingredientA = PKO.nitoIngName(p.ing1.name); rec["1a"] = p.ing1.c1 || 0; rec["2a"] = p.ing1.c2 || 0; rec["3a"] = p.ing1.c3 || 0;
        if (p.ing2) { rec.ingredientB = PKO.nitoIngName(p.ing2.name); rec["2b"] = p.ing2.c2 || 0; rec["3b"] = p.ing2.c3 || 0; }
        if (p.ing3) { rec.ingredientC = PKO.nitoIngName(p.ing3.name); rec["3c"] = p.ing3.c3 || 0; }
      }
      if (p.skill && p.skill.startsWith("Ingredient Draw S")) {
        try { rec.skillIngredients = N.getIngredientDrawIngredients(p).map(PKO.nitoIngName); } catch (e) { /* 食材の決まっていないポケモン */ }
      }
      if (p.mythIng && !(papa && papa.mewIngredients)) {
        // 幻のポケモン(ダークライなど):1〜3枠目で選べる食材と個数(元ツールのミュウと同じ形。BOXの mi で選ぶ)
        rec.mewIngredients = ["c1", "c2", "c3"].map(c => {
          const o = {};
          for (const x of p.mythIng) if (x[c] > 0) o[PKO.nitoIngName(x.name)] = x[c];
          return o;
        });
      }
      if (papa && (papa.mewIngredients || papa.mewSkills)) {
        rec.mewIngredients = papa.mewIngredients; rec.mewSkills = papa.mewSkills;
        if (!rec.ingredientA) { for (const k of ["ingredientA", "ingredientB", "ingredientC", "1a", "2a", "2b", "3a", "3b", "3c"]) if (papa[k] != null) rec[k] = papa[k]; }
      }
      out.push(rec);
    }
    return out;
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

// パパさんツール(engine/、v6.10)と にとよんツール(nito/nito-calc.js)の「1匹の計算」と「データ」を突き合わせる。
//   node tools/nito/compare.js  → tools/nito/diff-report.json と、画面に要約
// 計算は変えない。読むだけ。
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..", "..");
const ctx = { console, setTimeout };
ctx.globalThis = ctx;
vm.createContext(ctx);
const run = (f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
for (const f of ["nito/nito-calc.js", "engine/calc.js", "engine/optimizer-core.js", "js/defs.js", "js/settings.js", "js/convert.js"]) run(f);
ctx.__p = JSON.parse(fs.readFileSync(path.join(ROOT, "engine/pokemon_data.json"), "utf8"));
ctx.__e = JSON.parse(fs.readFileSync(path.join(ROOT, "engine/energy_data.json"), "utf8"));
vm.runInContext("pokemonDB = __p; ENERGY = __e; buildEnergyIndexes(); globalThis.__E = ENERGY; globalThis.__ING = ING_NAMES; globalThis.__REC = RECIPES;", ctx);
const N = ctx.NITO, PKO = ctx.PKO, PKS = ctx.PKS, E = ctx.__E;
const papaDb = ctx.__p;

const out = { data: [], missingInNito: [], onlyInNito: [], formula: {}, skills: [], tables: {} };

// ---------- 名前の対応 ----------
const jaOf = (en) => N.ja.pokemons[en] || en;
const keyOf = (s) => PKO.nameKey(String(s).normalize("NFKC").replace(/\s+/g, ""));
const aliasKey = (ja) => { const h = ja.normalize("NFKC").replace(/\s+/g, ""); const a = PKO.NAME_ALIASES[h]; return keyOf(a || h); };
const nitoByKey = new Map();
for (const p of N.pokemons) { const k = aliasKey(jaOf(p.name)); if (!nitoByKey.has(k)) nitoByKey.set(k, p); }
const SPEC = { Ingredients: "食材", Berries: "きのみ", Skills: "スキル", All: "オール" };
const ingJa = (en) => N.ja.ingredients[en] || en;

// ---------- A. データ ----------
const matched = [];
for (const pp of papaDb) {
  const np = nitoByKey.get(keyOf(pp.name)) || nitoByKey.get(aliasKey(pp.name));
  if (!np) { out.missingInNito.push(pp.name); continue; }
  matched.push([pp, np]);
  const d = [];
  const cmp = (k, a, b) => { if (String(a) !== String(b)) d.push({ k, papa: a, nito: b }); };
  cmp("おてつだい時間(秒)", pp.helpTime, np.frequency);
  cmp("食材確率(%)", pp.ingredientFindRate, np.ingRate);
  cmp("スキル確率(%)", pp.skillRate, np.skillRate);
  cmp("タイプ", pp.type, N.ja.types[np.type]);
  cmp("とくい", pp.category, SPEC[np.specialty]);
  cmp("メインスキル", pp.skillType, N.ja.skills[np.skill] || np.skill);
  if (!np.mythIng) {
    cmp("食材A", pp.ingredientA, ingJa(np.ing1.name));
    cmp("食材B", pp.ingredientB, np.ing2 ? ingJa(np.ing2.name) : undefined);
    cmp("食材C", pp.ingredientC, np.ing3 ? ingJa(np.ing3.name) : undefined);
    cmp("1a", pp["1a"], np.ing1.c1); cmp("2a", pp["2a"], np.ing1.c2); cmp("3a", pp["3a"], np.ing1.c3);
    cmp("2b", pp["2b"], np.ing2 && np.ing2.c2); cmp("3b", pp["3b"], np.ing2 && np.ing2.c3); cmp("3c", pp["3c"], np.ing3 && np.ing3.c3);
  }
  cmp("最大所持数(進化回数ぶん+5込み)", pp.maxInventory, np.carryLimit + 5 * Math.max(0, np.evolutionCount));
  const bc = (np.specialty === "Berries" || np.specialty === "All") ? 2 : 1;
  cmp("きのみの数", pp.berryCount ?? (pp.category === "きのみ" ? 2 : 1), bc);
  if (d.length) out.data.push({ name: pp.name, nito: np.name, diffs: d });
}
const matchedNito = new Set(matched.map(([, n]) => n.name));
const papaKeys = new Set(papaDb.map(p => keyOf(p.name)));
for (const p of N.pokemons) if (!matchedNito.has(p.name)) out.onlyInNito.push(`${jaOf(p.name)}(${p.name})${p.isFullyEvolved ? "" : " 進化前"}`);

// ---------- B. 1匹の計算式(データの差を除くため、にとよんのデータをパパさんの形にして両方の式に入れる) ----------
const natJaToEn = {}; for (const [en, ja] of Object.entries(N.ja.natures)) natJaToEn[ja] = en;
const subShortToEn = { "おてスピM": "Helping Speed M", "おてスピS": "Helping Speed S", "おてぼ": "Helping Bonus", "食材確率M": "Ingredient Finder M", "食材確率S": "Ingredient Finder S", "スキル確率M": "Skill Trigger M", "スキル確率S": "Skill Trigger S", "最大所持数アップS": "Inventory Up S", "最大所持数アップM": "Inventory Up M", "最大所持数アップL": "Inventory Up L", "きのみの数S": "Berry Finding S" };
function papaShape(np) {
  const o = { name: jaOf(np.name), helpTime: np.frequency, ingredientFindRate: np.ingRate, skillRate: np.skillRate, category: SPEC[np.specialty], type: N.ja.types[np.type] };
  if (!np.mythIng) {
    o.ingredientA = ingJa(np.ing1.name); o["1a"] = np.ing1.c1; o["2a"] = np.ing1.c2; o["3a"] = np.ing1.c3;
    if (np.ing2) { o.ingredientB = ingJa(np.ing2.name); o["2b"] = np.ing2.c2; o["3b"] = np.ing2.c3; }
    if (np.ing3) { o.ingredientC = ingJa(np.ing3.name); o["3c"] = np.ing3.c3; }
  }
  o.maxInventory = np.carryLimit + 5 * Math.max(0, np.evolutionCount);
  return o;
}
const CONFIGS = [
  { lv: 30, nat: "てれや", subs: [], pat: "aab" },
  { lv: 50, nat: "さみしがり", subs: ["おてスピM", "スキル確率S", "食材確率M"], pat: "abb" },
  { lv: 60, nat: "ひかえめ", subs: ["スキル確率M", "おてスピS", "最大所持数アップL", "きのみの数S"], pat: "abc" },
  { lv: 65, nat: "おだやか", subs: ["スキル確率M", "スキル確率S", "食材確率S", "最大所持数アップM", "おてぼ"], pat: "aaa" },
  { lv: 55, nat: "なまいき", subs: ["食材確率S", "おてスピS", "スキル確率S"], pat: "aba" },
  { lv: 40, nat: "ずぶとい", subs: ["きのみの数S", "スキル確率M"], pat: "aab" },
  { lv: 75, nat: "しんちょう", subs: ["スキル確率S", "おてスピM", "食材確率M", "最大所持数アップS", "スキル確率M"], pat: "abc" }
];
const f = {};
const note = (k, papa, nito, who) => {
  const rel = Math.abs(papa - nito) / Math.max(1e-12, Math.abs(nito));
  const x = f[k] = f[k] || { n: 0, diff: 0, maxRel: 0, ex: null };
  x.n++;
  if (rel > 1e-9) { x.diff++; if (rel > x.maxRel) { x.maxRel = rel; x.ex = { who, papa, nito }; } }
};
const trunc4 = v => Math.trunc(v * 10000) / 10000;
for (const [, np] of matched) {
  if (np.mythIng || np.name.startsWith("Toxtricity")) continue;   // ストリンダーは、にとよんが姿ごとに選べる性格を決めているので外す
  for (const c of CONFIGS) {
    const pat = (c.pat.includes("c") && !np.ing3) ? c.pat.replace("c", "a") : c.pat;
    const subs = c.subs.concat(Array(5).fill("その他")).slice(0, 5);
    const nn = PKO.natureToNuNd(c.nat);
    const pp = papaShape(np);
    const st = PKS.pokemonStats(pp, { lv: c.lv, subs, pat, nu: nn.nu, nd: nn.nd }, {});
    const SL = N.SubSkillList, SS = N.SubSkill;
    const lvKeys = ["lv10", "lv25", "lv50", "lv70", "lv80"], sp = {};
    subs.forEach((s, i) => { if (subShortToEn[s]) sp[lvKeys[i]] = new SS(subShortToEn[s]); });
    const iv = new N.PokemonIv({ pokemonName: np.name, level: c.lv, skillLevel: 1, ingredient: pat.toUpperCase(), subSkills: new SL(sp), nature: new N.Nature(natJaToEn[c.nat]) });
    const who = `${pp.name} Lv${c.lv} ${c.nat} ${c.subs.join("・")}`;
    // お手伝い時間(おてスピ・げんき前)。にとよんは (レベル×性格×(1−おてスピ)) を小数4桁で切り捨て
    const nitoFreq0 = iv.frequencyWithHelpingBonus(0);
    const papaFreq0 = st.baseTime * (1 - Math.min(0.35, st.ownSpeed));
    note("おてつだい時間(おてスピ込み・げんき前)", papaFreq0, nitoFreq0, who);
    note("食材確率", st.fr, iv.ingredientRate, who);
    note("スキル確率(天井なし)", st.skillRate, iv.skillRate, who);
    note("スキル確率(にとよんの天井込みとの比較)", st.skillRate, iv.calculateSkillRateWithPityProc(iv.skillRate), who);
    // 違いの原因の確かめ:パパさんの式に「小数4桁の切り捨て」「性格のスキル補正 1.2/0.8」だけを足すと、にとよんと同じになるか
    const lvF = 1 - (c.lv - 1) * 0.002, natF = nn.nu === "speedUp" ? 0.9 : nn.nd === "speedDown" ? 1.075 : 1;
    note("[確認] お手伝い時間 = パパ+切り捨て", pp.helpTime * trunc4(lvF * natF * (1 - Math.min(0.35, st.ownSpeed))), nitoFreq0, who);
    const ingSub = 0.36 * st.cnt("食材確率M") + 0.18 * st.cnt("食材確率S"), skSub = 0.36 * st.cnt("スキル確率M") + 0.18 * st.cnt("スキル確率S");
    const ingNat = nn.nu === "foodUp" ? 1.2 : nn.nd === "foodDown" ? 0.8 : 1, skNat = nn.nu === "skillUp" ? 1.2 : nn.nd === "skillDown" ? 0.8 : 1;
    note("[確認] 食材確率 = パパ+切り捨て", trunc4(pp.ingredientFindRate / 100 * ingNat * (1 + ingSub)), iv.ingredientRate, who);
    note("[確認] スキル確率 = パパ+性格1.2/0.8+切り捨て", trunc4(pp.skillRate / 100 * skNat * (1 + skSub)), iv.skillRate, who);
    note("きのみの数", st.bp, iv.berryCount, who);
    note("最大所持数", st.maxInv, Math.ceil(iv.carryLimit), who);
    note("最大所持数(キャンプ)", PKS.pokemonStats(pp, { lv: c.lv, subs, pat, nu: nn.nu, nd: nn.nd }, { camp: true, campInv: E.pot.ticketInventoryMult, campSpeed: E.pot.ticketSpeedMult }).maxInv, Math.ceil(iv.carryLimit * 1.2), who);
    const slots = [iv.ingredient1, iv.ingredient2, iv.ingredient3].slice(0, c.lv < 30 ? 1 : c.lv < 60 ? 2 : 3);
    note("食材1回あたりの個数(平均)", st.avgIng, slots.reduce((a, s) => a + s.count, 0) / slots.length, who);
    for (const field of [0, 35, 57]) for (const fav of [1, 2, 2.4]) {
      const pE = ctx.berryEnergyEach ? vm.runInContext(`berryEnergyEach(${berryBaseOf_(pp.type)}, ${c.lv}, ${field / 100}, ${fav})`, ctx) : 0;
      note(`きのみ1個のエナジー(${fav === 1 ? "好物以外" : fav === 2 ? "好物" : "EX 2.4倍"})`, pE, N.getBerryStrength(np.type, c.lv, field, fav), `${who} FB${field}%`);
    }
  }
}
function berryBaseOf_(typeJa) { const t = E.berry.types.find(x => x.jp === typeJa); return t ? t.base : 0; }
out.formula = f;

// ---------- C. スキルの値 ----------
const SE = E.skillEnergy, G = E.genki.skills, PW = E.pot.skills, BB = SE.berryBurst;
const sk = (name, papaArr, nitoName, fn) => {
  const max = N.getMaxSkillLevel(nitoName);
  const nito = Array.from({ length: max }, (_, i) => fn ? fn(i + 1) : N.getSkillValue(nitoName, i + 1));
  const p = (papaArr || []).slice(0, max);
  const same = p.length === nito.length && p.every((v, i) => Math.abs(v - nito[i]) < 1e-9);
  out.skills.push({ name, nitoName, same, papa: p, nito });
};
sk("エナジーチャージS", SE.charge_S, "Charge Strength S");
sk("エナジーチャージM", SE.charge_M, "Charge Strength M");
sk("エナジーチャージS(ランダム)平均", SE.charge_S_random_min.map((v, i) => (v + SE.charge_S_random_max[i]) / 2), "Charge Strength S (Random)");
sk("げんきチャージS", G.charge.values, "Charge Energy S");
sk("げんきオールS", G.all.values, "Energy for Everyone S");
sk("げんきエールS", G.cheer.values, "Energizing Cheer S");
sk("料理チャンスS(%)", E.cookingChance.valuesPercent, "Tasty Chance S");
sk("料理パワーアップS", PW.powerup.values, "Cooking Power-Up S");
sk("マイナス(料理パワーアップS)", PW.minus.values, "Cooking Power-Up S (Minus)");
sk("マイナスのげんき回復", PW.minus.heal, "Cooking Power-Up S (Minus)", l => N.getSkillSubValue("Cooking Power-Up S (Minus)", l));
sk("食材ゲットS", SE.ingGet.values, "Ingredient Magnet S");
sk("プラス(食材ゲットS)", SE.ingGet.plusBase, "Ingredient Magnet S (Plus)");
sk("プラスの追加食材(ミルク以外)", SE.ingGet.plusExtra, "Ingredient Magnet S (Plus)", l => N.getSkillSubValue("Ingredient Magnet S (Plus)", l, "coffee"));
sk("プレゼント(食材ゲットS)", SE.ingGet.giftValues, "Ingredient Magnet S (Present)");
sk("おてつだいサポートS", SE.helpSupport && SE.helpSupport.values, "Extra Helpful S");
sk("ビルドアップ 食材", SE.cookAssist && SE.cookAssist.ing, "Cooking Assist S (Bulk Up)");
sk("ビルドアップ 大成功%", SE.cookAssist && SE.cookAssist.greatPercent, "Cooking Assist S (Bulk Up)", l => N.getSkillSubValue("Cooking Assist S (Bulk Up)", l));
sk("きのみバースト 自分", BB.own, "Berry Burst");
sk("きのみバースト 仲間", BB.others, "Berry Burst", l => N.getSkillSubValue("Berry Burst", l));
if (BB.disguise) { sk("ばけのかわ 自分", BB.disguise.own, "Berry Burst (Disguise)"); sk("ばけのかわ 仲間", BB.disguise.others, "Berry Burst (Disguise)", l => N.getSkillSubValue("Berry Burst (Disguise)", l)); }
if (G.healingPulse) { sk("いやしのはどう 回復", G.healingPulse.heal, "Energizing Cheer S (Heal Pulse)"); sk("いやしのはどう おてつだい回数", G.healingPulse.helps, "Energizing Cheer S (Heal Pulse)", l => N.getSkillSubValue("Energizing Cheer S (Heal Pulse)", l)); }
if (SE.helpBoost) for (let s = 1; s <= 5; s++) sk(`おてつだいブースト 同タイプ${s}種`, SE.helpBoost.table.map(r => r[s - 1]), "Helper Boost", l => N.getSkillValue("Helper Boost", l, s));
if (SE.stockpile) {
  const D = SE.stockpile;
  const papaExp = D.table.map(tbl => { let norm = 0, ev = 0; for (let k = 0; k <= D.forceAt; k++) { const w = Math.pow(1 - D.releaseProb, k); norm += w; ev += w * (k < D.forceAt ? D.releaseProb : 1) * tbl[k]; } return ev / norm; });
  sk("たくわえる(1回あたりの期待エナジー)", papaExp, "Charge Strength S (Stockpile)");
}
out.skillMeta = { papaUnsupported: SE.unsupported, papaSkillNote: E.genki.skillNote };

// ---------- D. 表 ----------
const recNito = Object.keys(N.recipeLevelBonus).map(Number).sort((a, b) => a - b).map(k => N.recipeLevelBonus[k]);
out.tables.recipeLevelBonus = { papaLen: E.recipeLevelBonusPercent.length, nitoLen: recNito.length, firstDiff: E.recipeLevelBonusPercent.findIndex((v, i) => v !== recNito[i]), papa: E.recipeLevelBonusPercent, nito: recNito };
const ingDiff = [];
for (const ing of E.ingredients) {
  const en = Object.keys(N.ja.ingredients).find(k => N.ja.ingredients[k] === ing.jp);
  const nv = en ? N.ingredientStrength[en] : undefined;
  if (nv !== ing.base) ingDiff.push({ ing: ing.jp, papa: ing.base, nito: nv, en });
}
out.tables.ingredientStrength = ingDiff;
const nitoIngJa = new Set(Object.entries(N.ja.ingredients).filter(([en]) => N.ingredientStrength[en] !== undefined && !en.startsWith("unknown")).map(([, ja]) => ja));
out.tables.ingredientsOnlyNito = [...nitoIngJa].filter(j => !E.ingredients.some(x => x.jp === j));
const berryDiff = [];
for (const t of E.berry.types) {
  const en = Object.keys(N.ja.types).find(k => N.ja.types[k] === t.jp);
  if (N.berryBaseStrength[en] !== t.base) berryDiff.push({ type: t.jp, papa: t.base, nito: N.berryBaseStrength[en] });
}
out.tables.berryBase = berryDiff;
out.tables.genki = { papa: E.genki.speedMultiplier, nito: [150, 81, 80, 61, 60, 41, 40, 1, 0].map(e => [e, N.getFrequencyRateByEnergy(e)]) };
out.tables.ex = {
  papa: E.exFields,
  nito: { ggexMain: N.ggexMainBerrySpeedBonus, ggexNonFav: N.ggexNonFavoriteBerrySpeedPenalty, cbexMain: N.cbexMainBerrySpeedBonus, cbexNonFav: N.cbexNonFavoriteBerrySpeedPenalty, cbexCarry: N.cbexCarryLimitAdd, favBerry: N.expertFavoriteBerryBonus, ing: N.expertFavoriteIngredientBonus, ingAdd: N.expertFavoriteIngredientAdditionalBonus, skill: N.expertFavoriteSkillTriggerBonus, mainSkillLv: N.expertMainSkillLevelBonus }
};
out.tables.camp = { papa: { speed: E.pot.ticketSpeedMult, inv: E.pot.ticketInventoryMult }, nito: "おてつだい時間 ÷1.2、最大所持数 ×1.2(切り上げ)" };

fs.writeFileSync(path.join(__dirname, "diff-report.json"), JSON.stringify(out, null, 1));
// 要約
console.log("A. データ: 対応がついた", matched.length, "/ パパさん", papaDb.length, "匹。違いがある", out.data.length, "匹");
const byKey = {}; for (const x of out.data) for (const d of x.diffs) (byKey[d.k] = byKey[d.k] || []).push(`${x.name}: ${d.papa} → ${d.nito}`);
for (const [k, v] of Object.entries(byKey)) console.log("  ", k, v.length, "件:", v.slice(0, 6).join(" / "));
console.log("  パパさんにあってにとよんで見つからない:", out.missingInNito.join("、") || "なし");
console.log("  にとよんだけにいる:", out.onlyInNito.length, "匹(進化前を含む)");
console.log("B. 1匹の計算式(同じデータを入れたとき):");
for (const [k, x] of Object.entries(f)) console.log("  ", k, `${x.diff}/${x.n} 件で違う`, x.diff ? `最大 ${(x.maxRel * 100).toFixed(3)}% 例 ${x.ex.who}: パパ ${x.ex.papa} / にとよん ${x.ex.nito}` : "");
console.log("C. スキルの値:");
for (const s of out.skills) console.log("  ", s.same ? "同じ" : "違う", s.name, s.same ? "" : `パパ ${JSON.stringify(s.papa)} / にとよん ${JSON.stringify(s.nito)}`);
console.log("D. 表:");
console.log("  料理レベルボーナス: パパ", out.tables.recipeLevelBonus.papaLen, "段 / にとよん", out.tables.recipeLevelBonus.nitoLen, "段、最初の違い", out.tables.recipeLevelBonus.firstDiff);
console.log("  食材の基本エナジー 違い:", JSON.stringify(ingDiff), " にとよんだけの食材:", out.tables.ingredientsOnlyNito.join("、"));
console.log("  きのみの基本エナジー 違い:", JSON.stringify(berryDiff));
console.log("  げんき倍率 にとよん:", JSON.stringify(out.tables.genki.nito));
console.log("  EX:", JSON.stringify(out.tables.ex.nito));

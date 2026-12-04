/* =====================================================================
 * optimizer-core.js — 自動生成。手で書き換えないこと(tools/extract-core.js で作り直す)
 * 元:engine/optimizer.js(v6.10) 豆腐メンタルパパさん「エナジー最適化ツール」
 *     https://simulator.tofumentalpapa.com/optimizer.html
 * 生成:2026-11-30T12:53:52.152Z
 * 先に engine/calc.js(PKS)を読み込むこと。
 * 外から入れる値:pokemonDB(pokemon_data.json の配列)、ENERGY(energy_data.json)、campTicket
 *   → ENERGY を入れたら buildEnergyIndexes() を呼ぶ
 * ===================================================================== */
const TEAM_SIZE = 5;

const LANG = "jp";

let ENERGY = null;

let ING_NAMES = [], ING_BASE = [], ING_BY_LANG = {}, ING_BY_JP = {}, KN = 0, TYPE_NAMES = [];

let RECIPES = [];

let MULT_TABLE = [];

/* energy_data.json が古い場合の保険（新しいJSONならそちらの値を優先） */
const DEFAULT_RECIPE_LV_EXTRA = [177,183,190,197,203,209,215,221,227,234,239,243,248,252,258];

const DEFAULT_BB = {
  disguise: {
    names: { jp: ["ミミッキュ"], en: ["Mimikyu"] },
    own: [8, 10, 15, 17, 19, 21], others: [1, 2, 2, 3, 4, 5],
    greatRate: 0.18, greatMult: 3
  },
  meteor: {
    jp: "りゅうせいぐん", en: "Draco Meteor",
    typeName: { jp: "ドラゴン", en: "Dragon" }, latiasName: { jp: "ラティアス", en: "Latias" },
    own: [[12,14,18,18,20],[21,24,29,30,33],[29,29,35,37,41],[38,39,42,45,49],[43,44,48,49,53],[48,50,55,55,58]],
    others: [[1,1,1,2,2],[1,1,1,2,2],[1,2,2,3,3],[1,2,3,4,4],[2,3,4,5,5],[3,4,4,5,5]],
    latias: [2, 4, 6, 8, 9, 10]
  },
  lunar: {
    jp: "みかづきのいのり", en: "Lunar Blessing",
    typeName: { jp: "エスパー", en: "Psychic" },
    heal: [3, 4, 5, 7, 9, 11],
    own: [[5,7,9,12,14],[9,12,15,16,19],[13,17,18,20,24],[17,19,25,28,29],[21,24,27,28,30],[25,29,30,31,32]],
    others: [[1,1,1,1,2],[1,1,1,2,3],[1,1,2,3,4],[1,2,2,3,5],[1,2,3,5,7],[1,2,4,6,9]]
  }
};

const DEFAULT_INGGET = {   // 食材ゲットS：ランダムな食材を獲得（リサーチノートに記録済みの食材から）
  jp: "食材ゲットS", en: "Ingredient Magnet S",
  values: [6, 8, 11, 14, 17, 21, 24],
  // 派生スキル（スキル名は同じ「食材ゲットS」なので、ポケモン名で見分ける）
  plusNames: { jp: ["プラスル", "ストリンダー（ハイなすがた）"], en: [] },   // プラス：ほかのプラス/マイナス持ちがいると、自分のLv1食材が追加
  plusBase: [5, 7, 9, 11, 13, 16, 18], plusExtra: [6, 7, 8, 9, 10, 11, 12],
  giftNames: { jp: ["デリバード"], en: [] },                                    // プレゼント（アメの追加効果はエナジーに無関係なので無視）
  giftValues: [4, 6, 8, 10, 12, 15, 16]
};

const DEFAULT_COOKASSIST = {   // ビルドアップ（料理アシストS・ヘラクロス）：ランダムな食材＋料理の大成功率アップ（大成功まで持続）
  jp: "ビルドアップ", en: "Cooking Assist S",
  ing: [6, 8, 11, 14, 17, 21, 24], greatPercent: [1, 2, 2, 3, 3, 4, 5]
};

const DEFAULT_STOCKPILE = {   // たくわえる（エナジーチャージS・フワライド）：行=スキルLv1〜7、列=たくわえた数0〜10の「はきだす」エナジー（wiki）
  jp: "たくわえる", en: "Stockpile Charge",
  table: [
    [600, 1020, 1500, 2040, 2640, 3300, 4020, 4920, 6480, 8880, 12120],
    [853, 1450, 2132, 2900, 3753, 4691, 5715, 6995, 9213, 12625, 17231],
    [1177, 2001, 2943, 4002, 5179, 6474, 7886, 9652, 12712, 17420, 23776],
    [1625, 2763, 4063, 5526, 7151, 8939, 10889, 13327, 17552, 24052, 32827],
    [2243, 3813, 5607, 7626, 9869, 12336, 15028, 18393, 24225, 33197, 45309],
    [3099, 5268, 7747, 10536, 13635, 17044, 20763, 25412, 33469, 45865, 62600],
    [4502, 7653, 11255, 15307, 19809, 24761, 30163, 36916, 48621, 66629, 90940]
  ],
  releaseProb: 0.25,   // 発動のたびに「はきだす」が選ばれる確率
  forceAt: 9           // たくわえた数がこの値のとき、次の発動は必ず「はきだす」
};

const DEFAULT_HELPBOOST = {   // おてつだいブースト（でんき／ほのお／みず）：チーム全員のおてつだいを即完了。行=スキルLv1〜6、列=チームの同タイプの異なる種類数1〜5での完了回数
  prefix: "おてつだいブースト",
  table: [
    [2, 2, 3, 4, 6],
    [3, 3, 4, 5, 7],
    [3, 3, 5, 6, 8],
    [4, 4, 6, 7, 9],
    [4, 5, 7, 8, 10],
    [5, 6, 8, 9, 11]
  ]
};

const DEFAULT_HELPSUPPORT = {  // おてつだいサポートS：チームのランダムな1匹のおてつだいをN回すぐに完了
  jp: "おてつだいサポートS", en: "Helper Boost S",
  values: [6, 7, 8, 9, 10, 11, 12]
};

const DEFAULT_HEALPULSE = {   // いやしのはどう（ラティアス）：ランダムな2匹のげんき回復＋おてつだい即完了
  jp: "いやしのはどう", en: "Healing Pulse",
  heal: [6, 8, 10, 13, 17, 22],
  helps: [1, 2, 2, 3, 4, 4],
  helpsLatios: [2, 3, 4, 5, 6, 7],
  latiosName: { jp: "ラティオス", en: "Latios" }
};

function ensureEnergyDefaults() {
  const t = ENERGY.recipeLevelBonusPercent;
  if (Array.isArray(t) && t.length < 70) {
    // Lv55(+171%)まで入っている古いJSONに、Lv56〜70を補う
    while (t.length < 55) t.push(t[t.length - 1]);
    for (const v of DEFAULT_RECIPE_LV_EXTRA) t.push(v);
  }
  const BB = ENERGY.skillEnergy.berryBurst;
  for (const k of ["disguise", "meteor", "lunar"]) if (!BB[k]) BB[k] = DEFAULT_BB[k];
  ENERGY.skillEnergy.ingGet = Object.assign({}, DEFAULT_INGGET, ENERGY.skillEnergy.ingGet || {});
  if (!ENERGY.skillEnergy.cookAssist) ENERGY.skillEnergy.cookAssist = DEFAULT_COOKASSIST;
  if (!ENERGY.skillEnergy.stockpile) ENERGY.skillEnergy.stockpile = DEFAULT_STOCKPILE;
  if (!ENERGY.skillEnergy.helpBoost) ENERGY.skillEnergy.helpBoost = DEFAULT_HELPBOOST;
  if (!ENERGY.skillEnergy.helpSupport) ENERGY.skillEnergy.helpSupport = DEFAULT_HELPSUPPORT;
  if (!ENERGY.genki.skills.healingPulse) ENERGY.genki.skills.healingPulse = DEFAULT_HEALPULSE;
}

function buildEnergyIndexes() {
  ensureEnergyDefaults();
  const ings = ENERGY.ingredients;
  KN = ings.length;
  ING_NAMES = ings.map(x => x[LANG]);
  ING_BASE = ings.map(x => x.base);
  ING_BY_LANG = {}; ING_BY_JP = {};
  ings.forEach((x, i) => { ING_BY_LANG[x[LANG]] = i; ING_BY_JP[x.jp] = i; });
  TYPE_NAMES = ENERGY.berry.types.map(t => t[LANG]);
  RECIPES = [];
  for (const [jp, r] of Object.entries(ENERGY.recipes)) {
    if (!r.ingredients) continue;
    const need = new Float64Array(KN);
    for (const [name, cnt] of Object.entries(r.ingredients)) {
      const idx = ING_BY_JP[name];
      if (idx !== undefined) need[idx] = cnt;
    }
    const label = LANG === "jp" ? jp : ((r.en && r.en[0]) || jp);
    RECIPES.push({ jp, label, genre: r.genre, lv0: r.lv0, count: r.count, need, estimated: !!r.estimated });
  }
  MULT_TABLE = ENERGY.genki.speedMultiplier.slice().sort((a, b) => b.min - a.min);
  buildSteps();
}

// げんき→お手伝い時間の倍率
function genkiMult(e) {
  for (const row of MULT_TABLE) if (e >= row.min) return row.mult;
  return 1.0;
}

/* ---------- 時間刻み ---------- */
const SIM_BLOCKS = [{ len: 7.75, sleep: false }, { len: 7.75, sleep: false }, { len: 8.5, sleep: true }];

const MEAL_T = [1, 7, 13];

let STEP_LIST = [];

function buildSteps() {
  STEP_LIST = [];
  for (let d = 0; d < 7; d++) {
    let t0 = 0;
    SIM_BLOCKS.forEach((b, bi) => {
      const n = Math.ceil(b.len / 0.5), dt = b.len / n;
      for (let s = 0; s < n; s++) {
        const start = t0 + s * dt, mid = start + dt / 2;
        let meal;
        if (mid < MEAL_T[0]) meal = 3 * d;
        else if (mid < MEAL_T[1]) meal = 3 * d + 1;
        else if (mid < MEAL_T[2]) meal = 3 * d + 2;
        else meal = d < 6 ? 3 * (d + 1) : -1;
        let cookK = -1;
        for (let k = 0; k < MEAL_T.length; k++) if (MEAL_T[k] >= start - 1e-9 && MEAL_T[k] < start + dt - 1e-9) cookK = k;
        STEP_LIST.push({ d, bi, dt, sleep: b.sleep, meal, cookK, first: s === 0 });
      }
      t0 += b.len;
    });
  }
}

/* ---------- バフの対象判定（イベント・EX共通）---------- */
// target: "all" / "spec:きのみ|食材|スキル"（オールのポケモンは3種すべての対象）/ "type:タイプ名"
function targetMatch(pokemon, target) {
  if (!target || target === "all") return true;
  if (target.startsWith("spec:")) {
    const k = target.slice(5);
    return pokemon.category === k || pokemon.category === "オール" || pokemon.category === "All";
  }
  if (target.startsWith("type:")) return pokemon.type === target.slice(5);
  return false;
}

// 1体に適用されるバフをまとめる
function modsFor(pokemon, set) {
  const m = { ingPlus: 0, invPlus: 0, skillRate: 1, ingSel: 1, extra: [], timeMult: 1, lvPlus: 0, favMult: 1, isFav: false, isMain: false };
  for (const e of set.effects) {
    if (!targetMatch(pokemon, e.target)) continue;
    if (e.kind === "ingPlus") m.ingPlus += e.value;
    else if (e.kind === "invPlus") m.invPlus += e.value;
    else if (e.kind === "skillRate") m.skillRate *= e.value;
    else if (e.kind === "ingSel") m.ingSel *= e.value;
    else if (e.kind === "skillLv") m.lvPlus += Math.round(e.value);
    else if (e.kind === "extraDrop") { const idx = ING_BY_LANG[e.ing]; if (idx !== undefined) m.extra.push([idx, e.value]); }
  }
  const ex = set.ex;
  if (ex && ex.mode !== "normal") {
    const P = ENERGY.exFields[ex.mode];
    const t = pokemon.type;
    m.isMain = t === ex.main;
    m.isFav = m.isMain || t === ex.sub1 || t === ex.sub2;
    if (m.isMain) { m.timeMult *= (1 - P.mainTimeCut); m.lvPlus += P.mainSkillLv; m.invPlus += P.mainInv; }
    if (!m.isFav) m.timeMult *= (1 + P.nonFavTimePenalty);
    if (m.isFav) {
      m.favMult = 2;
      const B = ENERGY.exFields.buffs;
      if (ex.buff === "berry") m.favMult = B.berry.favBerryEnergyMult;
      else if (ex.buff === "ing") m.ingPlus += (pokemon.category === "食材" ? B.ing.ingPlusSpecialist : B.ing.ingPlus);
      else if (ex.buff === "skill") m.skillRate *= B.skill.skillRateMult;
    }
  } else {
    m.isFav = set.favs.includes(pokemon.type);
    m.favMult = m.isFav ? 2 : 1;
  }
  return m;
}

/* ---------- 候補ポケモンの下準備 ---------- */
function berryEnergyEach(base, level, field, favMult) {
  const lvE = Math.max(base + (level - 1), Math.round(base * Math.pow(1.025, level - 1)));
  const e = Math.ceil(lvE * (1 + field));
  return favMult === 2 ? e * 2 : (favMult === 1 ? e : Math.round(e * favMult));
}

function berryBaseOf(type) {
  const f = ENERGY.berry.types.find(x => x[LANG] === type);
  return f ? f.base : 0;
}

/* ---------- スキルの種類を判定（エナジー計算に含められるスキルだけ値を返す）---------- */
function detectSkillKind(p) {
  const G = ENERGY.genki.skills, SE = ENERGY.skillEnergy, PW = ENERGY.pot.skills, BB = SE.berryBurst;
  const t = p.skillType;
  if (t && t.includes("スキルコピー")) return "copy";                            // バリヤード（ものまね）・メタモン（へんしん）
  if (p.skillIngredients && p.skillIngredients.length > 0 && p.skillIngCount > 0) return "ingsel";
  const HP = G.healingPulse, IG = SE.ingGet;
  if (HP && t === HP[LANG]) return "heal2";                                     // ラティアス
  if (IG && t === IG[LANG]) {                                                   // 食材ゲットS（標準／プラス／プレゼント）
    if (IG.plusNames[LANG].includes(p.name)) return "plus";
    if (IG.giftNames[LANG].includes(p.name)) return "gift";
    return "ingGet";
  }
  if (SE.cookAssist && t === SE.cookAssist[LANG]) return "assist";              // ヘラクロス
  if (SE.helpBoost && t.startsWith(SE.helpBoost.prefix)) return "boost";        // ライコウ・エンテイ・スイクン
  if (SE.stockpile && t === SE.stockpile[LANG]) return "stock";                 // フワライド
  if (SE.helpSupport && t === SE.helpSupport[LANG]) return "helpSup";           // ウインディ・エルレイドなど
  if (t === G.charge[LANG]) return "charge";
  if (BB.lunar && t === BB.lunar[LANG]) return "lunar";                         // クレセリア（げんきオール＋きのみバースト）
  if (t === G.all[LANG] || (G.all.aliases && G.all.aliases[LANG].includes(t))) return "all";
  if (BB.meteor && t === BB.meteor[LANG]) return "meteor";                      // ラティオス
  if (BB.disguise && BB.disguise.names[LANG].includes(p.name)) return "bbDisguise";   // ミミッキュ
  if (t === BB[LANG]) return "bb";                                              // ジュカイン・ウォーグル・ゴウカザル
  if (t === G.cheer[LANG]) return "cheer";
  if (t === ENERGY.cookingChance[LANG]) return "cc";
  if (t === PW.powerup[LANG]) return "pot";
  if (t === SE.names[LANG].S) return "eS";
  if (t === SE.names[LANG].M) return "eM";
  if (t === SE.names[LANG].S_random) return "eSR";
  return null;
}

/* ---------- スキルのレベル別の効果（コピーでは、コピー役のレベルで他のポケモンのスキルを使うため、全レベル分を用意する）---------- */
function skillParams(pokemon, kind0, L, m) {
  const G = ENERGY.genki.skills, SE = ENERGY.skillEnergy, PW = ENERGY.pot.skills, BB = SE.berryBurst;
  const t = pokemon.skillType;
  const lv6 = Math.min(6, L), lv7 = L;
  const minus = PW.minus.names[LANG].includes(pokemon.name);
  const P = { kind: kind0, val: 0, ingSel: null, heal2: 0, bbOwn: 0, bbOther: 0, bbGreat: 1, grp: null, approx: false, helps: 0, helpsL: 0, latiosName: null, extra: 0, firstIng: -1, great: 0, boostType: "", boostRow: null };
  switch (kind0) {
    case "ingsel": {
      P.ingSel = [];
      const per = pokemon.skillIngCount * m.ingSel / pokemon.skillIngredients.length;
      for (const nm of pokemon.skillIngredients) { const idx = ING_BY_LANG[nm]; if (idx !== undefined) P.ingSel.push([idx, per]); }
      break;
    }
    case "ingGet": P.val = SE.ingGet.values[lv7 - 1]; break;
    case "gift": P.val = SE.ingGet.giftValues[lv7 - 1]; break;
    case "plus": {
      P.val = SE.ingGet.plusBase[lv7 - 1]; P.extra = SE.ingGet.plusExtra[lv7 - 1];
      const fi = ING_BY_LANG[pokemon.ingredientA]; P.firstIng = fi === undefined ? -1 : fi;
      break;
    }
    case "assist": P.val = SE.cookAssist.ing[lv7 - 1]; P.great = SE.cookAssist.greatPercent[lv7 - 1] / 100; break;
    case "helpSup": P.val = SE.helpSupport.values[lv7 - 1]; break;
    case "boost": {   // おてつだいブースト：スキル名の（タイプ）で、チームの同タイプの異なる種類数を数える
      const m2 = t.match(/[(（]([^)）]+)[)）]/);
      P.boostType = m2 ? m2[1] : "";
      P.boostRow = SE.helpBoost.table[lv6 - 1];
      break;
    }
    case "stock": {   // たくわえる：「たくわえる」「はきだす」が確率で選ばれる。たくわえた数(0〜10)の定常分布で、1回あたりの期待エナジーを求める
      const D = SE.stockpile, tbl = D.table[lv7 - 1], rP = D.releaseProb, fA = D.forceAt, sP = 1 - rP;
      let norm = 0, ev = 0;
      for (let k = 0; k <= fA; k++) { const w = Math.pow(sP, k); norm += w; ev += w * (k < fA ? rP : 1) * tbl[k]; }
      P.val = ev / norm;
      P.kind = "eS";   // 以降は、エナジーチャージSと同じ扱い（フィールドボーナスがかかる）
      break;
    }
    case "heal2": {
      const H = G.healingPulse;
      P.val = H.heal[lv6 - 1]; P.helps = H.helps[lv6 - 1]; P.helpsL = H.helpsLatios[lv6 - 1]; P.latiosName = H.latiosName[LANG];
      break;
    }
    case "charge": P.val = G.charge.values[lv6 - 1]; break;
    case "all": P.val = G.all.values[lv6 - 1]; P.approx = t !== G.all[LANG]; break;
    case "lunar": {   // クレセリア：チーム全員のげんき回復＋きのみバースト（エスパータイプの種類数で増える）
      const D = BB.lunar;
      P.val = D.heal[lv6 - 1];
      P.grp = { type: D.typeName[LANG], own: D.own[lv6 - 1], others: D.others[lv6 - 1], latias: 0, latiasName: null };
      P.kind = "bbGroup"; break;
    }
    case "meteor": {  // ラティオス：ドラゴンタイプの種類数・ラティアスの編成で増える
      const D = BB.meteor;
      P.grp = { type: D.typeName[LANG], own: D.own[lv6 - 1], others: D.others[lv6 - 1], latias: D.latias[lv6 - 1], latiasName: D.latiasName[LANG] };
      P.kind = "bbGroup"; break;
    }
    case "bbDisguise": {  // ミミッキュ：大成功(3倍)が18%で起きる前提の期待値
      const D = BB.disguise;
      P.bbOwn = D.own[lv6 - 1]; P.bbOther = D.others[lv6 - 1];
      P.bbGreat = 1 + D.greatRate * (D.greatMult - 1);
      P.kind = "bb"; break;
    }
    case "bb": P.bbOwn = BB.own[lv6 - 1]; P.bbOther = BB.others[lv6 - 1]; break;
    case "cheer": P.val = G.cheer.values[lv6 - 1]; break;
    case "cc": P.val = ENERGY.cookingChance.valuesPercent[lv6 - 1] / 100; break;
    case "pot":
      P.val = (minus ? PW.minus.values : PW.powerup.values)[lv7 - 1];
      if (minus) P.heal2 = PW.minus.heal[lv7 - 1];
      break;
    case "eS": P.val = SE.charge_S[lv7 - 1]; break;
    case "eM": P.val = SE.charge_M[lv7 - 1]; break;
    case "eSR": P.val = (SE.charge_S_random_min[lv7 - 1] + SE.charge_S_random_max[lv7 - 1]) / 2; break;
  }
  return P;
}

function prepCandidate(saved, set) {
  let pokemon = pokemonDB.find(p => p.name === saved.p);
  if (!pokemon) return null;
  ({ pokemon, saved } = PKS.resolvePokemon(pokemon, saved));   // ミュウ：選んだ食材・メインスキルに差し替える
  const m = modsFor(pokemon, set);
  // 追加で拾う食材（1回のお手伝いごと）
  const extraList = m.extra.slice();
  const extraTotal = extraList.reduce((a, x) => a + x[1], 0);
  // 基本性能（お手伝い時間・食材確率・スキル確率・食材スロット・最大所持数・きのみの数）は、食材シミュレーターと共通の計算
  const st = PKS.pokemonStats(pokemon, saved, {
    camp: campTicket, campSpeed: ENERGY.pot.ticketSpeedMult, campInv: ENERGY.pot.ticketInventoryMult,
    timeMult: m.timeMult, ingPlus: m.ingPlus, invPlus: m.invPlus, skillRateMult: m.skillRate, extraPerHelp: extraTotal
  });
  const level = saved.lv, cnt = st.cnt;
  const base0 = st.baseTime, fr = st.fr, skillRate = st.skillRate, bp = st.bp, helpsUntilFull = st.helpsUntilFull;
  const ingList = st.ingList.map(([n, c]) => [ING_BY_LANG[n], c]).filter(x => x[0] !== undefined);

  // スキル（コピー役以外は、レベル1〜7それぞれの効果を用意しておく）
  const PW = ENERGY.pot.skills;
  const Lraw = Math.min(7, Math.max(1, Math.round(Number(saved.sl)) || 6));
  const L = Math.max(1, Math.min(7, Lraw + m.lvPlus));
  const t = pokemon.skillType;
  const kind0 = detectSkillKind(pokemon);
  let skTab = null, P0;
  if (kind0 && kind0 !== "copy") {
    skTab = [null];
    for (let l = 1; l <= 7; l++) skTab.push(skillParams(pokemon, kind0, l, m));
    P0 = skTab[L];
  } else {
    P0 = { kind: kind0, val: 0, ingSel: null, heal2: 0, bbOwn: 0, bbOther: 0, bbGreat: 1, grp: null, approx: false, helps: 0, helpsL: 0, latiosName: null, extra: 0, firstIng: -1, great: 0, boostType: "", boostRow: null };
  }
  const { kind, val, ingSel, heal2, bbOwn, bbOther, bbGreat, grp, approx, helps, helpsL, latiosName, extra, firstIng, great, boostType, boostRow } = P0;
  const capNight = (pokemon.category === "スキル") ? 2 : 1;

  const bBase = berryBaseOf(pokemon.type);
  const perBerry = bBase > 0 ? berryEnergyEach(bBase, level, set.field, m.favMult) : 0;
  return {
    name: pokemon.name, label: saved.label, pokemon, level,
    base0, ownSpeed: cnt("おてスピM") * 0.14 + cnt("おてスピS") * 0.07, otebo: cnt("おてぼ") * 0.05,
    fr, bp, ingList, extraList, helpsUntilFull, skillRate, kind, val, heal2, bbOwn, bbOther, bbGreat, grp, approx, helps, helpsL, latiosName, extra, firstIng, great, boostType, boostRow, ingSel, skTab, capNight, perBerry,
    category: pokemon.category, skillType: t, sl: Lraw, slEff: L,
    dataMissing: pokemon.ingredientFindRate == null || pokemon.skillRate == null,
    plusMinus: PW.plusMinusGroup[LANG].includes(pokemon.name), isFav: m.isFav, isMain: m.isMain
  };
}

/* ---------- スキル効果の適用（直接の発動と、コピーの両方で使う）---------- */
// P=スキルの効果、trig=発動回数（コピーでは確率で按分済み）、i=発動したポケモン（コピーではコピー役）
function applySkill(P, trig, i, T, C, st, set, X) {
  const c = C[i];
  switch (P.kind) {
    case "charge": X.add[i] += trig * P.val; break;
    case "all": for (let r = 0; r < T.length; r++) X.add[T[r]] += trig * P.val; break;
    case "cheer": if (T.length > 1) for (let r = 0; r < T.length; r++) if (T[r] !== i) X.add[T[r]] += trig * P.val / (T.length - 1); break;
    case "gift":     // プレゼント（デリバード）：ランダムな食材N個（全食材に均等配分）
      for (let k = 0; k < KN; k++) X.supply[k] += trig * P.val / KN;
      break;
    case "plus":     // プラス：ランダムな食材＋（ほかのプラス/マイナス持ちがチームにいれば）自分のLv1食材を追加
      for (let k = 0; k < KN; k++) X.supply[k] += trig * P.val / KN;
      if (X.hasPM > 1 && P.firstIng >= 0) X.supply[P.firstIng] += trig * P.extra;
      break;
    case "assist":   // ビルドアップ（料理アシストS）：ランダムな食材＋料理の大成功率アップ
      for (let k = 0; k < KN; k++) X.supply[k] += trig * P.val / KN;
      if (st.meal >= 0) X.acc[st.meal] += trig * P.great;
      break;
    case "boost": {  // おてつだいブースト：チーム全員（自分を含む）のおてつだいを即完了。回数はチームの同タイプの異なる種類数で増える
      const seen = new Set();
      for (let r = 0; r < T.length; r++) { const o = C[T[r]]; if (o.pokemon.type === P.boostType) seen.add(o.name); }
      const nH = P.boostRow[Math.min(5, Math.max(1, seen.size)) - 1];
      for (let r = 0; r < T.length; r++) X.extraH[T[r]] += trig * nH;
      break;
    }
    case "helpSup":  // おてつだいサポートS：チームのランダムな1匹（自分を含む）のおてつだいをN回すぐに完了
      for (let r = 0; r < T.length; r++) X.extraH[T[r]] += trig * P.val / T.length;
      break;
    case "ingGet":   // 食材ゲットS：ランダムな食材N個。全食材に均等に配分する近似
      for (let k = 0; k < KN; k++) X.supply[k] += trig * P.val / KN;
      break;
    case "heal2": {  // いやしのはどう：ランダムな2匹（自分以外）のげんき回復＋おてつだい即完了
      const others = T.length - 1;
      if (others <= 0) break;
      const share = Math.min(2, others) / others;
      let hasLatios = false;
      for (let r = 0; r < T.length; r++) if (C[T[r]].name === P.latiosName) hasLatios = true;
      const nH = hasLatios ? P.helpsL : P.helps;
      for (let r = 0; r < T.length; r++) {
        const j = T[r];
        if (j === i) continue;
        X.add[j] += trig * P.val * share;
        X.extraH[j] += trig * nH * share;
      }
      break;
    }
    case "cc": if (st.meal >= 0) X.acc[st.meal] += trig * P.val; break;
    case "pot":
      if (st.meal >= 0) X.accPot[st.meal] += trig * P.val;
      if (P.heal2 > 0 && c.plusMinus && X.hasPM > 1 && T.length > 1)
        for (let r = 0; r < T.length; r++) if (T[r] !== i) X.add[T[r]] += trig * P.heal2 / (T.length - 1);
      break;
    case "bb": {   // きのみバースト：自分のきのみ＋チームの他のポケモンのきのみ（ミミッキュはbbGreat=大成功込みの期待倍率）
      let g = P.bbOwn * c.perBerry;
      for (let r = 0; r < T.length; r++) if (T[r] !== i) g += P.bbOther * C[T[r]].perBerry;
      X.berryE += trig * P.bbGreat * g;
      break;
    }
    case "bbGroup": {   // りゅうせいぐん（ラティオス）・みかづきのいのり（クレセリア）
      const G2 = P.grp, seen = new Set();
      let hasLatias = false;
      for (let r = 0; r < T.length; r++) {
        const o = C[T[r]];
        if (o.pokemon.type === G2.type) seen.add(o.name);
        if (G2.latiasName && o.name === G2.latiasName) hasLatias = true;
      }
      const nTypes = Math.min(5, Math.max(1, seen.size));
      let g = (G2.own[nTypes - 1] + (hasLatias ? G2.latias : 0)) * c.perBerry;
      for (let r = 0; r < T.length; r++) if (T[r] !== i) g += G2.others[nTypes - 1] * C[T[r]].perBerry;
      X.berryE += trig * g;
      if (P.val > 0) for (let r = 0; r < T.length; r++) X.add[T[r]] += trig * P.val;   // クレセリアのげんき回復（全員）
      break;
    }
    case "eS": case "eM": case "eSR": X.skillE += trig * P.val * (1 + set.field); break;
    case "ingsel": for (let z = 0; z < P.ingSel.length; z++) X.supply[P.ingSel[z][0]] += trig * P.ingSel[z][1]; break;
  }
}

/* ---------- 1週間のシミュレーション ---------- */
function simulate(sched, C, set, track) {
  const n = C.length;
  const e = new Float64Array(n).fill(set.e0);
  const acc = new Float64Array(21), accPot = new Float64Array(21);
  const supply = new Float64Array(KN);
  const onHours = new Float64Array(n), eSum = new Float64Array(n), helpsTot = new Float64Array(n);
  const nightHelps = new Float64Array(n), nightTrig = new Float64Array(n);
  const add = new Float64Array(n);
  let berryE = set.carryBoostE || 0;   // 三犬おてつだいブーストの持ち越し（月曜に加算）
  const extraH = new Float64Array(n);
  const by = track ? Array.from({ length: n }, () => new Float64Array(KN)) : null;   // 個体ごとの食材獲得量（結果の集計表用）
  const snap = track ? new Float64Array(KN) : null;
  const stepSnap = new Float64Array(KN), supBy = new Float64Array(22 * KN);   // 食事ごとに、その食事の前に集まった食材
  const X = { berryE: 0, skillE: 0, add, acc, accPot, supply, hasPM: 0, extraH };
  acc[0] += set.carryCC || 0;                      // 月曜朝の大成功率アップの持ち越し
  const dayE = new Float64Array(7); let lastD = 0, lastE = 0;   // 曜日ごとのきのみ・スキルのエナジー
  for (const st of STEP_LIST) {
    stepSnap.set(supply);
    { const cur = berryE + X.berryE + X.skillE; dayE[lastD] += cur - lastE; lastE = cur; lastD = st.d; }
    const T = sched[st.d * 3 + st.bi];
    if (st.first) {
      if (st.bi === 0 && st.d > 0) {
        const prev = sched[(st.d - 1) * 3 + 2];
        for (let q = 0; q < prev.length; q++) if (e[prev[q]] < 100) e[prev[q]] = 100;
      }
      if (st.sleep) { nightHelps.fill(0); nightTrig.fill(0); }
    }
    let tb = 0, hasPM = 0;
    for (let q = 0; q < T.length; q++) { tb += C[T[q]].otebo; if (C[T[q]].plusMinus) hasPM++; }
    X.hasPM = hasPM;
    for (let q = 0; q < T.length; q++) add[T[q]] = 0;
    if (st.cookK >= 0 && set.cookHeal > 0) for (let q = 0; q < T.length; q++) add[T[q]] += set.cookHeal;
    for (let q = 0; q < T.length; q++) {
      const i = T[q], c = C[i];
      if (track) snap.set(supply);
      const bonus = Math.min(c.ownSpeed + tb, 0.35);
      const interval = c.base0 * (1 - bonus) * genkiMult(e[i]);
      const helps = st.dt * 3600 / interval;
      helpsTot[i] += helps; onHours[i] += st.dt; eSum[i] += e[i] * st.dt;
      let ingHelps = helps;
      if (!sleepTap && st.sleep && c.helpsUntilFull < Infinity) {
        ingHelps = Math.max(0, Math.min(helps, c.helpsUntilFull - nightHelps[i]));
        nightHelps[i] += helps;
      }
      berryE += (ingHelps * (1 - c.fr) * c.bp + (helps - ingHelps) * c.bp) * c.perBerry;
      if (ingHelps > 0) {
        const f = ingHelps * c.fr;
        for (let z = 0; z < c.ingList.length; z++) supply[c.ingList[z][0]] += f * c.ingList[z][1];
        for (let z = 0; z < c.extraList.length; z++) supply[c.extraList[z][0]] += ingHelps * c.extraList[z][1];
      }
      if (c.kind) {
        let trig = ingHelps * c.skillRate;   // 睡眠中にタップなしで所持数が満タンになった後は、スキルも発動しない（食材シミュレーターと同じ扱い）
        if (!sleepTap && st.sleep) {
          const room = Math.max(0, c.capNight - nightTrig[i]);
          trig = Math.min(trig, room); nightTrig[i] += trig;
        }
        if (c.kind === "copy") {
          // バリヤード・メタモン：チームの他のポケモンからランダムに1体のスキルをコピー（期待値）。
          // 効果はコピー役自身のスキルレベルで計算。計算に含まれないスキルやコピー系の仲間は効果なし
          if (T.length > 1) {
            const w = trig / (T.length - 1);
            for (let r = 0; r < T.length; r++) {
              const j = T[r];
              if (j === i) continue;
              const tab = C[j].skTab;
              if (tab) applySkill(tab[c.slEff], w, i, T, C, st, set, X);
            }
          }
        } else applySkill(c, trig, i, T, C, st, set, X);
      }
      if (track && st.meal >= 0) for (let k = 0; k < KN; k++) by[i][k] += supply[k] - snap[k];
    }
    // いやしのはどうで即完了したおてつだい（きのみ・食材のみ。そこでのスキル発動は数えない）
    for (let q = 0; q < T.length; q++) {
      const i = T[q], x = extraH[i];
      if (x <= 0) continue;
      const c = C[i];
      if (track) snap.set(supply);
      berryE += x * (1 - c.fr) * c.bp * c.perBerry;
      const f = x * c.fr;
      for (let z = 0; z < c.ingList.length; z++) supply[c.ingList[z][0]] += f * c.ingList[z][1];
      for (let z = 0; z < c.extraList.length; z++) supply[c.extraList[z][0]] += x * c.extraList[z][1];
      extraH[i] = 0;
      if (track && st.meal >= 0) for (let k = 0; k < KN; k++) by[i][k] += supply[k] - snap[k];
    }
    for (let q = 0; q < T.length; q++) {
      const i = T[q];
      e[i] = Math.min(150, Math.max(0, e[i] - 6 * st.dt + add[i]));
    }
    // 最後の食事（日曜の夜）のあとに集めた食材は、料理に使えないので数えない
    if (st.meal < 0) { for (let k = 0; k < KN; k++) supply[k] = stepSnap[k]; }
    else { const o = st.meal * KN; for (let k = 0; k < KN; k++) supBy[o + k] += supply[k] - stepSnap[k]; }
  }
  dayE[lastD] += berryE + X.berryE + X.skillE - lastE;
  return { dayE, berryE: berryE + X.berryE, skillE: X.skillE, supply, acc, accPot, onHours, eSum, helpsTot, by, supBy };
}

/* ---------- 料理チャンス＋大成功（21食）---------- */
// 返り値: mu=期待倍率, p=大成功の期待確率
function expectedGreatSuccess(acc) {
  const G = ENERGY.greatSuccess, cap = ENERGY.cookingChance.capPercent / 100, step = 0.005;
  const S = Math.round(cap / step) + 1;
  let P = new Float64Array(S); P[0] = 1;
  const mu = new Float64Array(21), pe = new Float64Array(21);
  for (let m = 0; m < 21; m++) {
    const sunday = Math.floor(m / 3) === 6;
    const shift = acc[m] / step;
    if (shift > 1e-12) {
      const Q = new Float64Array(S), lo = Math.floor(shift), fr = shift - lo;
      for (let s = 0; s < S; s++) {
        if (P[s] === 0) continue;
        Q[Math.min(S - 1, s + lo)] += P[s] * (1 - fr);
        Q[Math.min(S - 1, s + lo + 1)] += P[s] * fr;
      }
      P = Q;
    }
    const p0 = sunday ? G.sundayRate : G.baseRate, mult = sunday ? G.sundayMultiplier : G.multiplier;
    const R = new Float64Array(S);
    let ev = 0, succ = 0;
    for (let s = 0; s < S; s++) {
      if (P[s] === 0) continue;
      const p = Math.min(1, p0 + s * step);
      ev += P[s] * (1 + p * (mult - 1)); succ += P[s] * p; R[s] = P[s] * (1 - p);
    }
    R[0] += succ; mu[m] = ev; pe[m] = succ; P = R;
  }
  return { mu, p: pe };
}

// 各食事のなべ容量 = Round[ ((基本容量 × 日曜2倍) + 料理パワーアップ) × キャンプチケット1.5倍 ]
function mealCapacities(accPot, set) {
  const P = ENERGY.pot;
  const base = (set.pot + set.potAdd) * set.potMult;
  const tk = campTicket ? P.ticketMult : 1;
  const caps = new Float64Array(21);
  for (let m = 0; m < 21; m++) {
    const sun = Math.floor(m / 3) === 6;
    caps[m] = Math.round((base * (sun ? P.weekendMult : 1) + accPot[m] + (m === 0 ? (set.carryPot || 0) : 0)) * tk);   // 鍋拡張の持ち越しは月曜1食目だけ
  }
  return caps;
}

/* ---------- 単体の線形計画法（二段階シンプレックス法）---------- */
function lpMaximize(A, b, c) {
  const EPS = 1e-9;
  const m = b.length, n = c.length;
  const D = Array.from({length: m + 2}, () => new Float64Array(n + 2));
  const B = new Array(m), N = new Array(n + 1);
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) D[i][j] = A[i][j];
  for (let i = 0; i < m; i++) { B[i] = n + i; D[i][n] = -1; D[i][n + 1] = b[i]; }
  for (let j = 0; j < n; j++) { N[j] = j; D[m][j] = -c[j]; }
  N[n] = -1; D[m + 1][n] = 1;
  function pivot(r, s) {
    const inv = 1 / D[r][s];
    for (let i = 0; i < m + 2; i++) if (i !== r) {
      const f = D[i][s] * inv;
      if (f !== 0) for (let j = 0; j < n + 2; j++) if (j !== s) D[i][j] -= D[r][j] * f;
    }
    for (let j = 0; j < n + 2; j++) if (j !== s) D[r][j] *= inv;
    for (let i = 0; i < m + 2; i++) if (i !== r) D[i][s] *= -inv;
    D[r][s] = inv;
    const t = B[r]; B[r] = N[s]; N[s] = t;
  }
  function simplex(phase) {
    const x = phase === 1 ? m + 1 : m;
    for (let iter = 0; iter < 20000; iter++) {
      let s = -1;
      for (let j = 0; j <= n; j++) {
        if (phase === 2 && N[j] === -1) continue;
        if (s === -1 || D[x][j] < D[x][s] || (D[x][j] === D[x][s] && N[j] < N[s])) s = j;
      }
      if (s === -1 || D[x][s] > -EPS) return true;
      let r = -1;
      for (let i = 0; i < m; i++) {
        if (D[i][s] < EPS) continue;
        if (r === -1) { r = i; continue; }
        const q = D[i][n + 1] / D[i][s], p = D[r][n + 1] / D[r][s];
        if (q < p || (q === p && B[i] < B[r])) r = i;
      }
      if (r === -1) return false;
      pivot(r, s);
    }
    return false;
  }
  let r = 0;
  for (let i = 1; i < m; i++) if (D[i][n + 1] < D[r][n + 1]) r = i;
  if (m > 0 && D[r][n + 1] < -EPS) {
    pivot(r, n);
    if (!simplex(1) || D[m + 1][n + 1] < -EPS) return { status: "infeasible" };
    for (let i = 0; i < m; i++) if (B[i] === -1) {
      let s = -1;
      for (let j = 0; j <= n; j++) if (s === -1 || D[i][j] < D[i][s] || (D[i][j] === D[i][s] && N[j] < N[s])) s = j;
      pivot(i, s);
    }
  }
  if (!simplex(2)) return { status: "unbounded" };
  const x = new Array(n).fill(0);
  for (let i = 0; i < m; i++) if (B[i] < n) x[B[i]] = D[i][n + 1];
  return { status: "optimal", value: D[m][n + 1], x };
}

/* ---------- 食事のグループ分け ---------- */
// 月〜土の18食は大成功率の低い順に6食ずつ3グループ、日曜の3食は別グループ（なべ容量2倍・大成功3倍）
function buildMealClasses(gs, caps) {
  const avg = (arr, idx) => idx.reduce((a, i) => a + arr[i], 0) / idx.length;
  const weekday = []; for (let m = 0; m < 18; m++) weekday.push(m);
  weekday.sort((a, b) => gs.mu[a] - gs.mu[b]);
  const groups = [weekday.slice(0, 6), weekday.slice(6, 12), weekday.slice(12, 18), [18, 19, 20]];
  return groups.map(g => ({ meals: g, n: g.length, mu: avg(gs.mu, g), p: avg(gs.p, g), cap: Math.floor(avg(caps, g) + 1e-9), sunday: g[0] >= 18 }));
}

/* ---------- 料理の選択（21食をエナジー最大に）---------- */
function solveDishes(supply, classes, set, R) {
  const Cn = classes.length, SC = 1000;
  const lvOf = r => {   // レシピごとのレベルボーナス（個別設定がなければ一律のレベル）
    const lv = clampLv(set.recipeLvMap && set.recipeLvMap[r.jp] != null ? set.recipeLvMap[r.jp] : set.recipeLv);
    return ENERGY.recipeLevelBonusPercent[lv - 1] / 100;
  };
  const boostK = new Float64Array(KN).fill(1);      // イベント：特定食材のエナジー倍率
  for (const b of (set.ingBoost || [])) { const bi = ING_BY_LANG[b.ing]; if (bi !== undefined) boostK[bi] *= b.m; }
  const Edish = R.map(r => {
    let bm = 1; for (let k = 0; k < KN; k++) if (r.need[k] > 0 && boostK[k] !== 1) bm *= boostK[k];
    return (r.lv0 + Math.round(r.lv0 * lvOf(r))) * bm;     // その食材を含む料理は、料理のエナジーに倍率
  });
  const xv = [];   // なべ容量に収まるレシピだけが、そのグループで作れる
  for (let c = 0; c < Cn; c++) for (let j = 0; j < R.length; j++) if (R[j].count <= classes[c].cap) xv.push([j, c]);
  const nx = xv.length, nu = KN * Cn, nv = nx + nu + KN;
  const mulC = classes.map(k => (1 + set.field) * set.dishMul * k.mu);
  const cc = new Array(nv).fill(0);
  for (let q = 0; q < nx; q++) cc[q] = Edish[xv[q][0]] * mulC[xv[q][1]] / SC;
  for (let k = 0; k < KN; k++) for (let c = 0; c < Cn; c++) cc[nx + k * Cn + c] = ING_BASE[k] * boostK[k] * mulC[c] / SC;
  const A = [], b = [];
  const row = () => new Array(nv).fill(0);
  for (let c = 0; c < Cn; c++) { const r = row(); for (let q = 0; q < nx; q++) if (xv[q][1] === c) r[q] = 1; A.push(r); b.push(classes[c].n); }
  for (let k = 0; k < KN; k++) {
    const r = row();
    for (let q = 0; q < nx; q++) r[q] = R[xv[q][0]].need[k];
    for (let c = 0; c < Cn; c++) r[nx + k * Cn + c] = 1;
    r[nx + nu + k] = -1;
    A.push(r); b.push(supply[k]);
  }
  for (let c = 0; c < Cn; c++) {      // 追加食材は、なべの余り枠まで
    const r = row();
    for (let k = 0; k < KN; k++) r[nx + k * Cn + c] = 1;
    for (let q = 0; q < nx; q++) if (xv[q][1] === c) r[q] = -(classes[c].cap - R[xv[q][0]].count);
    A.push(r); b.push(0);
  }
  { const r = row(); for (let k = 0; k < KN; k++) r[nx + nu + k] = 1; A.push(r); b.push(set.stockN); }
  if (set.stockMode === "recipe") {   // 備蓄は、作る料理のレシピで実際に使う食材だけ（量も、その料理で使う分まで）。すきま食材には使えない
    for (let k = 0; k < KN; k++) {
      const r = row();
      for (let q = 0; q < nx; q++) r[q] = -R[xv[q][0]].need[k];
      r[nx + nu + k] = 1;
      A.push(r); b.push(0);
    }
  }
  const res = lpMaximize(A, b, cc);
  if (res.status !== "optimal") return { value: 0, status: res.status, classes };
  const x = res.x;
  let recipeVal = 0, extraVal = 0;
  const xs = [];
  for (let q = 0; q < nx; q++) { const [j, c] = xv[q]; if (x[q] > 1e-9) { xs.push({ j, c, v: x[q] }); recipeVal += x[q] * Edish[j] * mulC[c]; } }
  const extra = new Array(KN).fill(0), stock = new Array(KN).fill(0);
  for (let k = 0; k < KN; k++) {
    for (let c = 0; c < Cn; c++) { extra[k] += x[nx + k * Cn + c]; extraVal += x[nx + k * Cn + c] * ING_BASE[k] * boostK[k] * mulC[c]; }
    stock[k] = x[nx + nu + k];
  }
  return { value: res.value * SC, status: "optimal", xs, extra, stock, classes, recipeVal, extraVal, R, Edish };
}

/* ---------- 料理の整数化（集める食材＋備蓄 ≧ 使用必須 を必ず成り立たせる）---------- */
// 料理を固定して、すきま食材と備蓄だけを解き直す
function solveExtrasFixed(counts, supply, classes, set, R, boostK) {
  const Cn = classes.length, SC = 1000;
  const need = new Float64Array(KN), slots = new Array(Cn).fill(0);
  for (let c = 0; c < Cn; c++) for (const [j, n] of counts[c]) {
    for (let k = 0; k < KN; k++) need[k] += n * R[j].need[k];
    slots[c] += n * (classes[c].cap - R[j].count);
  }
  const mulC = classes.map(k => (1 + set.field) * set.dishMul * k.mu);
  const nu = KN * Cn, nv = nu + KN;
  const A = [], b = [], row = () => new Array(nv).fill(0);
  for (let c = 0; c < Cn; c++) { const r = row(); for (let k = 0; k < KN; k++) r[k * Cn + c] = 1; A.push(r); b.push(slots[c]); }
  for (let k = 0; k < KN; k++) {
    const r = row(); for (let c = 0; c < Cn; c++) r[k * Cn + c] = 1; r[nu + k] = -1;
    A.push(r); b.push(supply[k] - need[k]);
  }
  { const r = row(); for (let k = 0; k < KN; k++) r[nu + k] = 1; A.push(r); b.push(set.stockN); }
  if (set.stockMode === "recipe") for (let k = 0; k < KN; k++) { const r = row(); r[nu + k] = 1; A.push(r); b.push(need[k]); }
  const cc = new Array(nv).fill(0);
  for (let k = 0; k < KN; k++) for (let c = 0; c < Cn; c++) cc[k * Cn + c] = ING_BASE[k] * boostK[k] * mulC[c] / SC;
  return { res: lpMaximize(A, b, cc), mulC, nu, SC };
}

// 食材が足りないとき、「失うエナジー÷減る不足数」が最小になる料理の差し替えを選ぶ
function pickSwap(counts, supply, classes, R, Edish, mulC) {
  const Cn = counts.length, need = new Float64Array(KN);
  for (let c = 0; c < Cn; c++) for (const [j, n] of counts[c]) for (let k = 0; k < KN; k++) need[k] += n * R[j].need[k];
  let T0 = 0; for (let k = 0; k < KN; k++) T0 += Math.max(0, need[k] - supply[k]);
  let best = null;
  for (let c = 0; c < Cn; c++) for (const j of counts[c].keys()) {
    for (let j2 = 0; j2 < R.length; j2++) {
      if (j2 === j || R[j2].count > classes[c].cap) continue;
      let T1 = 0;
      for (let k = 0; k < KN; k++) T1 += Math.max(0, need[k] - R[j].need[k] + R[j2].need[k] - supply[k]);
      const red = T0 - T1;
      if (red <= 1e-9) continue;
      const score = (Edish[j] - Edish[j2]) * mulC[c] / red;
      if (!best || score < best.score) best = { c, from: j, to: j2, score };
    }
  }
  return best;
}

function finalizeDishes(dish, supply, set) {
  if (dish.status !== "optimal") return dish;
  const { classes, R, Edish, xs } = dish, Cn = classes.length;
  const boostK = new Float64Array(KN).fill(1);
  for (const b of (set.ingBoost || [])) { const bi = ING_BY_LANG[b.ing]; if (bi !== undefined) boostK[bi] *= b.m; }
  const counts = classes.map(() => new Map());
  for (let c = 0; c < Cn; c++) {   // ① 整数に丸める
    const list = xs.filter(x => x.c === c), ints = roundToSum(list.map(x => x.v));
    list.forEach((x, q) => { if (ints[q] > 0) counts[c].set(x.j, (counts[c].get(x.j) || 0) + ints[q]); });
  }
  let fx = solveExtrasFixed(counts, supply, classes, set, R, boostK);
  for (let it = 0; it < 100 && fx.res.status !== "optimal"; it++) {   // ③ 足りなければ、料理を差し替える
    const sw = pickSwap(counts, supply, classes, R, Edish, fx.mulC);
    if (!sw) break;
    const m = counts[sw.c], n = m.get(sw.from);
    if (n <= 1) m.delete(sw.from); else m.set(sw.from, n - 1);
    m.set(sw.to, (m.get(sw.to) || 0) + 1);
    fx = solveExtrasFixed(counts, supply, classes, set, R, boostK);
  }
  if (fx.res.status !== "optimal") return Object.assign({}, dish, { integer: false });
  const x = fx.res.x, mulC = fx.mulC;
  const extra = new Array(KN).fill(0), stock = new Array(KN).fill(0);
  let extraVal = 0, recipeVal = 0;
  for (let k = 0; k < KN; k++) {
    for (let c = 0; c < Cn; c++) { const v = x[k * Cn + c]; extra[k] += v; extraVal += v * ING_BASE[k] * boostK[k] * mulC[c]; }
    stock[k] = x[fx.nu + k];
  }
  const xs2 = [];
  for (let c = 0; c < Cn; c++) for (const [j, n] of counts[c]) { xs2.push({ j, c, v: n }); recipeVal += n * Edish[j] * mulC[c]; }
  return Object.assign({}, dish, { xs: xs2, extra, stock, recipeVal, extraVal, value: recipeVal + extraVal, integer: true });
}

// どの食事に、どの料理を作るか：大成功の期待値が高い食事に、エナジーの高い料理を回す
function assignMeals(dish, gs) {
  const meals = new Array(21).fill(null);
  dish.classes.forEach((k, c) => {
    const slots = k.meals.slice().sort((a, b) => (gs.mu[b] - gs.mu[a]) || (a - b));
    const list = [];
    dish.xs.filter(x => x.c === c).sort((a, b) => dish.Edish[b.j] - dish.Edish[a.j])
      .forEach(x => { for (let q = 0; q < Math.round(x.v); q++) list.push(x.j); });
    slots.forEach((m, i) => { meals[m] = i < list.length ? list[i] : null; });
  });
  return meals;
}

/* ---------- 食材が集まる時間を考えた献立（その食事の時点までに集まった食材＋備蓄だけで作る）---------- */
// 食事は1日3回（起床後1・7・13時間）。月曜の朝から数えて、食事 m = 0〜20。
// 各食事の前に集まった食材（simulate の supBy）を足していき、「ここまでに使った食材 ≦ 備蓄＋ここまでに集まった食材」を全食事で守る
function recipeEnergy(R, set) {
  const lvOf = r => {
    const lv = clampLv(set.recipeLvMap && set.recipeLvMap[r.jp] != null ? set.recipeLvMap[r.jp] : set.recipeLv);
    return ENERGY.recipeLevelBonusPercent[lv - 1] / 100;
  };
  const boostK = new Float64Array(KN).fill(1);
  for (const b of (set.ingBoost || [])) { const bi = ING_BY_LANG[b.ing]; if (bi !== undefined) boostK[bi] *= b.m; }
  const Edish = R.map(r => {
    let bm = 1; for (let k = 0; k < KN; k++) if (r.need[k] > 0 && boostK[k] !== 1) bm *= boostK[k];
    return (r.lv0 + Math.round(r.lv0 * lvOf(r))) * bm;
  });
  return { Edish, boostK };
}

function buildTimeline(sim, gs, caps, set, R) {
  const { Edish, boostK } = recipeEnergy(R, set);
  const mul = new Float64Array(21), cap = new Float64Array(21), cumSup = new Float64Array(21 * KN);
  let maxMul = 0;
  for (let m = 0; m < 21; m++) {
    mul[m] = (1 + set.field) * set.dishMul * gs.mu[m]; cap[m] = caps[m]; if (mul[m] > maxMul) maxMul = mul[m];
    for (let k = 0; k < KN; k++) cumSup[m * KN + k] = (m ? cumSup[(m - 1) * KN + k] : 0) + sim.supBy[m * KN + k] + (m === 0 && set.stockVec ? set.stockVec[k] : 0);
  }
  const unit = new Float64Array(KN);
  for (let k = 0; k < KN; k++) unit[k] = ING_BASE[k] * boostK[k];
  const order = Array.from({ length: KN }, (_, k) => k).sort((a, b) => unit[b] - unit[a]);
  const mulOrder = Array.from({ length: 21 }, (_, m) => m).sort((a, b) => mul[b] - mul[a]);
  const cand = [];
  for (let m = 0; m < 21; m++) {
    const l = [-1];
    for (let j = 0; j < R.length; j++) if (R[j].count <= cap[m]) l.push(j);
    cand.push(l);
  }
  return { R, Edish, boostK, mul, cap, cumSup, unit, order, mulOrder, cand, stockN: set.stockN, stockMode: set.stockMode, pen: 1500 * Math.max(1, maxMul) };
}

// P[m] = 食事mで作る料理（-1=作らない）。返り値 S = 必要な備蓄の数（これが備蓄の総数以下なら、時間的に矛盾のない献立）
function tlEval(P, T, detail) {
  const cum = new Float64Array(KN), def = new Float64Array(KN), needCum = new Float64Array(21 * KN);
  let energy = 0;
  for (let m = 0; m < 21; m++) {
    const j = P[m], o = m * KN;
    if (j >= 0) { const nd = T.R[j].need; for (let k = 0; k < KN; k++) cum[k] += nd[k]; energy += T.Edish[j] * T.mul[m]; }
    for (let k = 0; k < KN; k++) { needCum[o + k] = cum[k]; const d = cum[k] - T.cumSup[o + k]; if (d > def[k]) def[k] = d; }
  }
  let S = 0; for (let k = 0; k < KN; k++) S += def[k];
  if (S > T.stockN + 1e-7) return { total: energy, energy, extraVal: 0, S };
  // 余った食材は、なべの余り枠に「すきま食材」として入れる（あとの食事の材料を食べてしまわない範囲で）
  const free = new Float64Array(21 * KN);
  for (let k = 0; k < KN; k++) {
    let mn = Infinity;
    for (let m = 20; m >= 0; m--) { const a = def[k] + T.cumSup[m * KN + k] - needCum[m * KN + k]; if (a < mn) mn = a; free[m * KN + k] = mn; }
  }
  const used = new Float64Array(KN), slotsLeft = new Float64Array(21);
  const ex = detail ? new Float64Array(21 * KN) : null;
  let extraVal = 0;
  for (let m = 0; m < 21; m++) {
    const j = P[m]; let slots = j >= 0 ? T.cap[m] - T.R[j].count : 0;
    if (slots > 0) for (const k of T.order) {
      if (slots <= 1e-9) break;
      const f = free[m * KN + k] - used[k];
      if (f <= 1e-9) continue;
      const t = Math.min(slots, f);
      used[k] += t; slots -= t; extraVal += t * T.unit[k] * T.mul[m];
      if (ex) ex[m * KN + k] += t;
    }
    slotsLeft[m] = Math.max(0, slots);
  }
  const stockVec = detail ? Array.from(def) : null;
  let spare = T.stockN - S;   // 使い道のない備蓄の枠は、すきま食材に回す
  if (spare > 1e-9) {
    for (const k of T.order) {
      let capk = T.stockMode === "recipe" ? Math.max(0, cum[k] - def[k]) : Infinity;
      for (const m of T.mulOrder) {
        if (spare <= 1e-9 || capk <= 1e-9) break;
        if (slotsLeft[m] <= 1e-9) continue;
        const t = Math.min(spare, capk, slotsLeft[m]);
        spare -= t; capk -= t; slotsLeft[m] -= t; extraVal += t * T.unit[k] * T.mul[m];
        if (detail) { ex[m * KN + k] += t; stockVec[k] += t; }
      }
      if (spare <= 1e-9) break;
    }
  }
  const out = { total: energy + extraVal, energy, extraVal, S };
  if (detail) {
    out.ex = ex; out.stockVec = stockVec; out.needTot = cum;
    out.mealE = Array.from({ length: 21 }, (_, m) => {   // 食事ごとのエナジー（レシピ＋すきま食材）
      let e = P[m] >= 0 ? T.Edish[P[m]] * T.mul[m] : 0;
      for (let k = 0; k < KN; k++) e += ex[m * KN + k] * T.unit[k] * T.mul[m];
      return e;
    });
  }
  return out;
}

function planTimeline(T, P0, iters) {
  const PEN = 1e7;
  const objHard = P => { const r = tlEval(P, T); return r.total - PEN * Math.max(0, r.S - T.stockN - 1e-7); };
  const capOk = (j, m) => j < 0 || T.R[j].count <= T.cap[m];
  const climb = (P, f) => {   // 1食だけ変える・2食を入れ替える、のうち一番よくなる変更を、よくならなくなるまで繰り返す
    let cur = f(P);
    for (let pass = 0; pass < 80; pass++) {
      let bestV = cur, mv = null;
      for (let m = 0; m < 21; m++) {
        const old = P[m];
        for (const j of T.cand[m]) {
          if (j === old) continue;
          P[m] = j; const v = f(P);
          if (v > bestV + 1e-6) { bestV = v; mv = { m, j }; }
        }
        P[m] = old;
      }
      for (let a = 0; a < 21; a++) for (let b = a + 1; b < 21; b++) {
        const ja = P[a], jb = P[b];
        if (ja === jb || !capOk(jb, a) || !capOk(ja, b)) continue;
        P[a] = jb; P[b] = ja; const v = f(P); P[a] = ja; P[b] = jb;
        if (v > bestV + 1e-6) { bestV = v; mv = { a, b }; }
      }
      if (!mv) break;
      if (mv.a !== undefined) { const x = P[mv.a]; P[mv.a] = P[mv.b]; P[mv.b] = x; } else P[mv.m] = mv.j;
      cur = bestV;
    }
    return cur;
  };
  let P = P0.slice();
  climb(P, objHard);                       // まず、時間的に矛盾のない献立にする
  let bestP = P.slice(), bestV = objHard(P);
  const rnd = makeRng(20261128);
  let cur = P.slice(), curV = bestV;
  const scale = Math.max(1, bestV);
  for (let it = 0; it < iters; it++) {     // 焼きなまし：食材の足りなさを軽い罰にして、よい献立を探す
    const temp = scale * 0.01 * Math.pow(0.01, it / iters);
    const cand = cur.slice();
    if (rnd() < 0.7) { const m = Math.floor(rnd() * 21), l = T.cand[m]; cand[m] = l[Math.floor(rnd() * l.length)]; }
    else {
      const a = Math.floor(rnd() * 21), b = Math.floor(rnd() * 21);
      if (a === b || cand[a] === cand[b] || !capOk(cand[b], a) || !capOk(cand[a], b)) continue;
      const x = cand[a]; cand[a] = cand[b]; cand[b] = x;
    }
    const r = tlEval(cand, T);
    const v = r.total - T.pen * Math.max(0, r.S - T.stockN - 1e-7);
    if (v >= curV || rnd() < Math.exp((v - curV) / temp)) {
      cur = cand; curV = v;
      if (r.S <= T.stockN + 1e-7 && v > bestV) { bestV = v; bestP = cand.slice(); }
    }
  }
  climb(bestP, objHard);
  return bestP;
}

function timelinePlan(sched, C, set, R, ev0, iters) {
  const sim = simulate(sched, C, set, true);
  const gs = ev0.gs, caps = ev0.caps;
  const T = buildTimeline(sim, gs, caps, set, R);
  const P0 = new Array(21).fill(-1);
  const fin = finalizeDishes(ev0.dish, withStock(ev0.sim.supply, set), set);   // 出発点：時間を考えない最適解
  if (fin.status === "optimal" && fin.integer) {
    const mi = assignMeals(fin, gs);
    for (let m = 0; m < 21; m++) if (mi[m] != null && R[mi[m]].count <= caps[m]) P0[m] = mi[m];
  }
  let P = planTimeline(T, P0, iters);
  let det = tlEval(P, T, true);
  if (!det.ex) { P = new Array(21).fill(-1); det = tlEval(P, T, true); }
  const extra = new Array(KN).fill(0);
  for (let m = 0; m < 21; m++) for (let k = 0; k < KN; k++) extra[k] += det.ex[m * KN + k];
  const dish = { status: "optimal", integer: true, timeline: true, P, R, Edish: T.Edish, gs, caps, extra, stock: set.stockVec ? set.stockVec.slice() : det.stockVec, mealE: det.mealE,
                 recipeVal: det.energy, extraVal: det.extraVal, value: det.total };
  return { sim, dish };
}

function evaluatePlan(sched, C, set, R) {
  const sim = simulate(sched, C, set);
  const gs = expectedGreatSuccess(sim.acc);
  const caps = mealCapacities(sim.accPot, set);
  const classes = buildMealClasses(gs, caps);
  const dish = solveDishes(withStock(sim.supply, set), classes, set, R);
  return { total: sim.berryE + sim.skillE + dish.value, sim, gs, caps, dish };
}

/* ---------- 編成の探索（焼きなまし法）---------- */
function makeRng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function proposeMove(sched, n, size, rnd, weekOnly) {
  const s2 = sched.map(a => a.slice());
  const mode = weekOnly ? 2 : (rnd() < 0.55 ? 0 : rnd() < 0.55 ? 1 : 2);
  if (mode === 0) {
    const b = Math.floor(rnd() * 21), pos = Math.floor(rnd() * size);
    const pool = []; for (let i = 0; i < n; i++) if (!s2[b].includes(i)) pool.push(i);
    if (!pool.length) return null;
    s2[b][pos] = pool[Math.floor(rnd() * pool.length)];
    return s2;
  }
  const blocks = [];
  if (mode === 1) { const d = Math.floor(rnd() * 7); blocks.push(3 * d, 3 * d + 1, 3 * d + 2); }
  else for (let b = 0; b < 21; b++) blocks.push(b);
  const ref = s2[blocks[Math.floor(rnd() * blocks.length)]];
  const X = ref[Math.floor(rnd() * size)];
  const Y = Math.floor(rnd() * n);
  if (Y === X) return null;
  let changed = false;
  for (const b of blocks) {
    const ix = s2[b].indexOf(X);
    if (ix >= 0 && !s2[b].includes(Y)) { s2[b][ix] = Y; changed = true; }
  }
  return changed ? s2 : null;
}

// 入れ替えの多さにごく小さなペナルティを付ける（効果が小さい入れ替えを避け、提案を見やすくする）
function changeCount(sched) {
  let c = 0;
  for (let b = 1; b < sched.length; b++) {
    const prev = sched[b - 1], cur = sched[b];
    for (let q = 0; q < cur.length; q++) if (!prev.includes(cur[q])) c++;
  }
  return c;
}

const SWAP_PENALTY = 0.0003;

function createSearch(C, set, R, opts) {
  const n = C.length, size = Math.max(1, Math.min(set.teamSize || TEAM_SIZE, n)), rnd = makeRng(opts.seed || 20261110);
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const init = opts.init ? opts.init.slice() : idx.slice(0, size);
  let cur = Array.from({ length: 21 }, () => init.slice());
  let curEv = evaluatePlan(cur, C, set, R);
  const score = (ev, sc) => ev.total * (1 - SWAP_PENALTY * changeCount(sc));
  const search = { phase: 1, iter: 0, cur, curEv, best: cur, bestEv: curEv, baseline: null, baselineSched: null, done: false,
                   p1: opts.phase1Iters, p2: opts.phase2Iters, evals: 1, curScore: score(curEv, cur), bestScore: score(curEv, cur) };
  search.step = function (count) {
    for (let k = 0; k < count && !this.done; k++) {
      const total = this.phase === 1 ? this.p1 : this.p2;
      const prog = this.iter / Math.max(1, total);
      const T = Math.max(1e-9, this.curEv.total * (0.02 * Math.pow(0.02, prog)));
      const cand = proposeMove(this.cur, n, size, rnd, this.phase === 1);
      this.iter++;
      if (cand) {
        const ev = evaluatePlan(cand, C, set, R); this.evals++;
        const sc = score(ev, cand);
        const dlt = sc - this.curScore;
        if (dlt >= 0 || rnd() < Math.exp(dlt / T)) { this.cur = cand; this.curEv = ev; this.curScore = sc; }
        if (this.curScore > this.bestScore) { this.best = this.cur; this.bestEv = this.curEv; this.bestScore = this.curScore; }
      }
      if (this.iter >= total) {
        if (this.phase === 1) {
          this.baseline = this.bestEv; this.baselineSched = this.best;
          this.phase = 2; this.iter = 0; this.cur = this.best; this.curEv = this.bestEv;
          this.curScore = score(this.curEv, this.cur); this.bestScore = this.curScore;
          if (n <= size) this.done = true;
        } else this.done = true;
      }
    }
  };
  search.progress = function () {
    const tot = this.p1 + this.p2;
    return Math.min(1, ((this.phase === 1 ? this.iter : this.p1 + this.iter)) / tot);
  };
  return search;
}

/* ===== 状態 ===== */
let pokemonDB = [];

let campTicket = false;

let sleepTap = false;

// 手動の備蓄を、集めた食材に足す
function withStock(sup, set) {
  if (!set.stockVec) return sup;
  const o = new Float64Array(KN);
  for (let k = 0; k < KN; k++) o[k] = sup[k] + set.stockVec[k];
  return o;
}

function clampLv(v) { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(70, Math.max(1, n)) : 30; }

function roundToSum(vals) {
  const total = Math.round(vals.reduce((a, b) => a + b, 0));
  const fl = vals.map(v => Math.floor(v + 1e-9));
  let rem = total - fl.reduce((a, b) => a + b, 0);
  const fr = vals.map((v, i) => [v - fl[i], i]).sort((a, b) => b[0] - a[0]);
  for (let q = 0; q < rem && q < fr.length; q++) fl[fr[q][1]]++;
  return fl;
}

/* ===== 仕上げ：使われているポケモンを1体ずつ別の候補に入れ替えて、厳しい評価で比べ直す ===== */
// 探索は「週に集めた食材をどの食事にも使える」という簡易な評価で編成を選ぶため、最終の献立（その食事の時点までに集まった食材だけで作る）では
// かえって弱い編成になることがある。そこで、最後に厳しい評価で入れ替えを試し、上がるものだけを採用する
function* refineGen(search, C, set, R) {
  const n = C.length;
  const size = Math.max(1, Math.min(set.teamSize || TEAM_SIZE, n));
  if (n <= size) return;
  const strict = sc => {
    const ev = evaluatePlan(sc, C, set, R);
    const tl = timelinePlan(sc, C, set, R, ev, 1200);
    return tl.sim.berryE + tl.sim.skillE + tl.dish.value;
  };
  const swapAll = (sc, x, y, filler) => sc.map(blk => {
    const b = blk.slice(), ix = b.indexOf(x);
    if (ix < 0) return b;
    if (!b.includes(y)) { b[ix] = y; return b; }
    const f = filler.find(z => z !== x && !b.includes(z));
    if (f !== undefined) b[ix] = f;
    return b;
  });
  const sameSched = (a, b) => a.every((blk, i) => blk.every((v, q) => v === b[i][q]));
  let cur = search.best.map(a => a.slice());
  let curS = strict(cur);
  const startS = curS;
  yield 0;
  for (let round = 0; round < 3; round++) {
    const use = new Array(n).fill(0);
    for (const blk of cur) for (const i of blk) use[i]++;
    const used = [], filler = [];
    for (let i = 0; i < n; i++) if (use[i] > 0) used.push(i);
    for (let i = 0; i < n; i++) filler.push(i);
    filler.sort((a, b) => use[b] - use[a] || a - b);
    const variants = [];
    for (let u = 0; u < used.length; u++) {
      const x = used[u], cheap = [];
      for (let y = 0; y < n; y++) {
        if (y === x) continue;
        const sc = swapAll(cur, x, y, filler);
        if (sameSched(sc, cur)) continue;
        cheap.push({ sc, t: evaluatePlan(sc, C, set, R).total });
        if (cheap.length % 4 === 0) yield (round + (u / used.length) * 0.5) / 3;
      }
      cheap.sort((a, b) => b.t - a.t);
      for (const v of cheap.slice(0, 2)) variants.push(v.sc);
      yield (round + ((u + 1) / used.length) * 0.5) / 3;
    }
    let bestSc = null, bestS = curS;
    for (let v = 0; v < variants.length; v++) {
      const s = strict(variants[v]);
      if (s > bestS) { bestS = s; bestSc = variants[v]; }
      yield (round + 0.5 + ((v + 1) / variants.length) * 0.5) / 3;
    }
    if (!bestSc || bestS < curS * 1.0005) break;   // 上がり幅が小さいなら採用しない
    cur = bestSc; curS = bestS;
  }
  if (curS > startS * 1.0005) {
    search.best = cur;
    search.bestEv = evaluatePlan(cur, C, set, R);
    search.refinedGain = (curS / startS - 1) * 100;
  }
}

/* ===== 編成の探索（固定編成の山登り → 有力候補に絞った組み合わせ探索 → 仕上げ）===== */
// 候補が多いと、ランダムな入れ替えだけでは、よい組み合わせにたどり着きにくい。
// ①まず、5体固定の編成を「全部の入れ替え」から一番よいものを選ぶ山登りで求める（複数回）
// ②その編成と、入れ替えると効果が高い候補だけに絞って、時間帯ごとの入れ替えを探す
// ③最後に、厳しい評価で、1体ずつ入れ替えを試す（仕上げ）
// 主要な役：好物のきのみ・食材とくい・料理チャンス・げんき回復（オール／みかづきのいのり）
function isCoreRole(c) {
  return (c.category === "きのみ" && c.isFav) || c.category === "食材" || c.kind === "cc" || c.kind === "all" || (c.kind === "bbGroup" && c.val > 0);
}

function* fullGen(C, set, R, effort, out) {
  const nAll = C.length, size = Math.max(1, Math.min(set.teamSize || TEAM_SIZE, nAll));
  // 探索の範囲：主要な役の候補が5体以上いれば、まず「固定の5体」をその候補だけから選ぶ。そのあとの入れ替えの探索は、全候補を対象にする
  let base = C.map((_, i) => i);
  out.coreCount = 0;
  if (set.scope !== "all") {
    const core = base.filter(i => isCoreRole(C[i]));
    if (core.length >= size && core.length < nAll) { base = core; out.coreCount = core.length; }
  }
  const n = base.length;
  const rnd = makeRng(20261110);
  const fixed = team => Array.from({ length: 21 }, () => team.slice());
  const evalTeam = team => evaluatePlan(fixed(team), C, set, R).total;   // team は全候補の番号
  let team, teamV, evals = 0;
  if (n <= size) {
    team = base.slice(0, size);
    teamV = evalTeam(team);
  } else {
    const restarts = Math.max(1, Math.round(2 * effort));
    const est = restarts * 4 * (n - size) * size + (nAll - size) * size;
    for (let r = 0; r < restarts; r++) {
      const idx = base.slice();
      for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
      let t = idx.slice(0, size), v = evalTeam(t);
      for (let pass = 0; pass < 15; pass++) {
        let bv = v, bm = null;
        for (let pos = 0; pos < size; pos++) for (const y of base) {
          if (t.includes(y)) continue;
          const t2 = t.slice(); t2[pos] = y;
          const v2 = evalTeam(t2); evals++;
          if (v2 > bv * (1 + 1e-9)) { bv = v2; bm = [pos, y]; }
          if (evals % 3 === 0) yield { p: Math.min(0.3, 0.3 * evals / est), msg: out.coreCount ? "主要な役の候補で、固定の5体を探しています…" : "固定の5体を探しています…" };
        }
        if (!bm) break;
        t[bm[0]] = bm[1]; v = bv;
      }
      if (!team || v > teamV) { team = t.slice(); teamV = v; }
    }
  }
  // 各候補（全候補）を、いまの5体の誰かと入れ替えたときの、一番よい値
  const scoreY = new Array(nAll).fill(-Infinity);
  if (nAll > size) {
    for (let pos = 0; pos < size; pos++) for (let y = 0; y < nAll; y++) {
      if (team.includes(y)) continue;
      const t2 = team.slice(); t2[pos] = y;
      const v2 = evalTeam(t2); evals++;
      if (v2 > scoreY[y]) scoreY[y] = v2;
      if (evals % 3 === 0) yield { p: Math.min(0.38, 0.3 + 0.08 * Math.min(1, evals / (evals + 1))), msg: "有力な候補を選んでいます…" };
    }
  }
  const others = [];
  for (let y = 0; y < nAll; y++) if (!team.includes(y)) others.push(y);
  others.sort((a, b) => scoreY[b] - scoreY[a]);
  others.length = Math.min(others.length, Math.max(8, Math.ceil(nAll * 0.25)));
  const poolIdx = team.concat(others);
  const Cp = poolIdx.map(i => C[i]);
  const sp = createSearch(Cp, set, R, { init: team.map((_, k) => k), phase1Iters: Math.max(1, Math.round(100 * effort)), phase2Iters: Math.max(1, Math.round(1500 * effort)), seed: 20261110 });
  while (!sp.done) {
    sp.step(3);
    yield { p: 0.4 + 0.4 * sp.progress(), msg: "時間帯ごとの入れ替えを探しています…" };
  }
  out.best = sp.best.map(b => b.map(k => poolIdx[k]));
  out.bestEv = evaluatePlan(out.best, C, set, R);
  out.baselineSched = fixed(team);
  out.baseline = evaluatePlan(out.baselineSched, C, set, R);
  const g = refineGen(out, C, set, R);   // 仕上げ：厳しい評価で、全候補との1体ずつの入れ替えを試す
  for (let r = g.next(); !r.done; r = g.next()) yield { p: 0.8 + 0.2 * Math.min(1, r.value), msg: "仕上げ：全候補で入れ替えを試しています…" };
  out.done = true;
}

// 「両方試す」：主要な役から始める探索と、全候補から始める探索を両方行い、厳しい評価でよいほうを採用する
function strictTotal(sc, C, set, R) {
  const ev = evaluatePlan(sc, C, set, R);
  const tl = timelinePlan(sc, C, set, R, ev, 1200);
  return tl.sim.berryE + tl.sim.skillE + tl.dish.value;
}

function* bothGen(C, set, R, effort, out) {
  const a = {}, b = {};
  for (const r of fullGen(C, Object.assign({}, set, { scope: "core" }), R, effort, a)) yield { p: r.p * 0.48, msg: "（1/2）" + r.msg };
  for (const r of fullGen(C, Object.assign({}, set, { scope: "all" }), R, effort, b)) yield { p: 0.48 + r.p * 0.48, msg: "（2/2）" + r.msg };
  const w = strictTotal(a.best, C, set, R) >= strictTotal(b.best, C, set, R) ? a : b;
  yield { p: 0.99, msg: "よいほうを選んでいます…" };
  Object.assign(out, w);
  out.done = true;
}

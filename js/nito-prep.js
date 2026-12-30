/* 1匹ごとの数値を、にとよんツール(nito/nito-calc.js)の計算に置き換える。
 * engine(元ツール v6.10)のファイルは変えず、読み込んだあとに次の3つだけを差し替える。
 *   1. prepCandidate(候補1匹の下準備):おてつだい時間・食材確率・スキル確率(天井込み)・食材の数・きのみの数とエナジー・
 *      最大所持数・スキルの値を、にとよんの PokemonIv・MainSkill・Berry で計算する
 *   2. applySkill(スキル効果の適用):げんき回復を受け取る側の性格の補正(にとよんの energyRecoveryFactor)と、
 *      元ツールにないスキル(ナイトメア・つきのひかり)と、エナジーの切り上げ(にとよんと同じ)を足す。ほかは元ツールのまま
 *   3. MULT_TABLE(げんきとおてつだいの速さの区切り):にとよんの getFrequencyRateByEnergy と同じ「より大きい」にする
 * 5匹の編成の探し方・1週間の時間の流れ・料理(線形計画法)・料理チャンスの積み上げ・日曜の扱い・イベントとEXの効果の種類は元ツールのまま。
 * 先に engine/calc.js・engine/optimizer-core.js・nito/nito-calc.js・js/defs.js・js/convert.js・js/nito-db.js を読み込むこと。 */
"use strict";
(function (root) {
  const PKO = root.PKO, N = root.NITO;
  const papaPrep = root.prepCandidate, papaApply = root.applySkill;

  const kata = s => String(s || "").normalize("NFKC").replace(/\s+/g, "").replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
  const natEnOf = {}; for (const [en, ja] of Object.entries(N.ja.natures)) natEnOf[ja] = en;
  const subEnOf = {}; for (const [en, ja] of Object.entries(N.ja.subskill)) subEnOf[kata(ja)] = en;
  const SUB_SHORT = { "おてスピM": "Helping Speed M", "おてスピS": "Helping Speed S", "おてぼ": "Helping Bonus", "食材確率M": "Ingredient Finder M", "食材確率S": "Ingredient Finder S", "スキル確率M": "Skill Trigger M", "スキル確率S": "Skill Trigger S", "最大所持数アップS": "Inventory Up S", "最大所持数アップM": "Inventory Up M", "最大所持数アップL": "Inventory Up L", "きのみの数S": "Berry Finding S" };
  const LV_KEYS = ["lv10", "lv25", "lv50", "lv70", "lv80"];
  // サブスキルの名前を知っているか(にとよんの日本語名・元ツールの略称。確認が必要な個体の判定に使う)
  PKO.isKnownSubSkill = raw => !!subEnOf[kata(raw)] || !!SUB_SHORT[raw] || PKS.SUB_SKILLS.includes(raw);
  const skillEnOf = ja => { const k = kata(ja); for (const [en, j] of Object.entries(N.ja.skills)) if (kata(j) === k) return en; return null; };

  // 性格:名前があればそれ、なければ上がる・下がる補正から選ぶ(「その他」は計算に関係しないEXPにする)
  const UP = { speedUp: "isSpeedOfHelpUp", foodUp: "isIngredientFindingUp", skillUp: "isMainSkillChanceUp", other: "isExpGainsUp" };
  const DOWN = { speedDown: "isSpeedOfHelpDown", foodDown: "isIngredientFindingDown", skillDown: "isMainSkillChanceDown", other: "isExpGainsDown" };
  PKO.nitoNature = function (saved) {
    if (saved.mint) return new N.Nature("Serious");   // まっしろミント使用済み:性格名は残して、補正なしで計算
    if (saved.nature && natEnOf[saved.nature]) return new N.Nature(natEnOf[saved.nature]);
    const nu = saved.nu || "other", nd = saved.nd || "other";
    if (nu === "other" && nd === "other") return new N.Nature("Serious");
    for (const en of Object.keys(N.ja.natures)) {
      const n = new N.Nature(en);
      if (n[UP[nu]] && n[DOWN[nd]]) return n;
    }
    return new N.Nature("Serious");
  };
  PKO.nitoSubSkills = function (saved) {
    const sp = {};
    for (let i = 0; i < 5; i++) {
      const raw = saved.subsRaw && saved.subsRaw[i];
      const en = (raw && subEnOf[kata(raw)]) || SUB_SHORT[saved.subs[i]] || null;
      if (en) { try { sp[LV_KEYS[i]] = new N.SubSkill(en); } catch (e) { /* 知らないサブスキル */ } }
    }
    return new N.SubSkillList(sp);
  };

  // 一緒に眠った時間 → おやすみリボンの段階(にとよんの hoursToRibbon と同じ:200・500・1000・2000時間)。未入力は0
  PKO.ribbonOfHours = h => !(Number(h) >= 200) ? 0 : h >= 2000 ? 4 : h >= 1000 ? 3 : h >= 500 ? 2 : 1;
  // アプリの個体 → にとよんの PokemonIv。pokemon は js/nito-db.js で作ったデータ
  PKO.nitoIv = function (pokemon, saved) {
    const mi = (saved.mi || []).map(x => (x && PKO.nitoIngEn(x)) || "unknown");
    return new N.PokemonIv({
      pokemonName: pokemon.nito, level: Number(saved.lv), skillLevel: Math.max(1, Math.round(Number(saved.sl)) || 1),
      ingredient: String(saved.pat || "aaa").toUpperCase(), subSkills: PKO.nitoSubSkills(saved), nature: PKO.nitoNature(saved),
      ribbon: PKO.ribbonOfHours(saved.sleepH),
      mythIng1: mi[0] || "unknown", mythIng2: mi[1] || "unknown", mythIng3: mi[2] || "unknown"
    });
  };

  const EMPTY = () => ({ kind: null, val: 0, ingSel: null, heal2: 0, bbOwn: 0, bbOther: 0, bbGreat: 1, grp: null, approx: false, helps: 0, helpsL: 0, latiosName: null, extra: 0, firstIng: -1, great: 0, boostType: "", boostRow: null, zone: 0, zoneType: "" });
  const dbNameBySkill = sk => { const p = pokemonDB.find(x => x.nitoSkill === sk); return p ? p.name : null; };

  // スキルの効果(レベル l)。engine の applySkill が読む形にする。値はにとよんの MainSkill から
  function skillParamsNito(skill, l, pokemon, iv, set, m, ctx) {
    const P = EMPTY();
    const lv = Math.max(1, Math.min(l, N.getMaxSkillLevel(skill)));
    const v = () => N.getSkillValue(skill, lv);
    const fb = Math.round((set.field || 0) * 10000) / 100;   // フィールドボーナス(%)
    const ing = name => { const i = ING_BY_LANG[PKO.nitoIngName(name)]; return i === undefined ? -1 : i; };
    P.kind = null;
    switch (skill) {
      case "Charge Strength S": case "Charge Strength M": case "Charge Strength S (Stockpile)":
        P.kind = "eCeil"; P.val = Math.ceil(v() * (1 + fb / 100)); break;   // にとよんは (値 × フィールドボーナス) を切り上げ
      case "Dream Shard Magnet S (Aura Sphere)":   // ルカリオ(はどうだん):ゆめのかけらに加え、カビゴンのエナジーも増やす(にとよんの getSkillSubValue)
        P.kind = "eCeil"; P.val = Math.ceil(N.getSkillSubValue(skill, lv) * (1 + fb / 100)); break;
      case "Charge Strength S (Random)": P.kind = "eSR"; P.val = v(); break;  // 範囲の平均。切り上げは乱数ごとなので入れない
      case "Charge Strength M (Bad Dreams)": P.kind = "badDreams"; P.val = Math.ceil(v() * (1 + fb / 100)); break;
      case "Berry Zone (Psystrike)":   // サイコブレイク:エナジー+、自分のタイプのきのみゾーン(%)を足す(上限24。にとよんの BerryZonePsystrike と同じ値)
        P.kind = "zone"; P.val = Math.ceil(v() * (1 + fb / 100)); P.zone = N.getSkillSubValue(skill, lv); P.zoneType = pokemon.type; break;
      case "Charge Energy S": P.kind = "charge"; P.val = v(); break;
      case "Charge Energy S (Moonlight)": P.kind = "moonlight"; P.val = v(); break;
      case "Energy for Everyone S": P.kind = "all"; P.val = v(); break;
      case "Energy for Everyone S (Berry Juice)": P.kind = "all"; P.val = v(); P.erfUpOnly = true; break;   // きのみジュース:性格の補正は↑だけ(攻略Wiki)
      case "Energizing Cheer S": case "Energizing Cheer S (Nuzzle)": P.kind = "cheer"; P.val = v(); break;
      case "Energizing Cheer S (Heal Pulse)": {
        P.kind = "heal2"; P.val = v(); P.helps = N.getSkillSubValue(skill, lv);
        P.helpsL = P.helps + (lv <= 2 ? 1 : lv <= 5 ? 2 : 3);   // チームにりゅうせいぐん(ラティオス)がいるとき
        P.latiosName = ctx.latiosName; break;
      }
      case "Energy for Everyone S (Lunar Blessing)": {
        const cnt = n => N.getLunarBlessingBerryCount(lv, n);
        P.kind = "bbGroup"; P.val = v();
        P.grp = { type: pokemon.type, own: [1, 2, 3, 4, 5].map(n => cnt(n).myBerryCount), others: [1, 2, 3, 4, 5].map(n => cnt(n).othersBerryCount), latias: 0, latiasName: null };
        break;
      }
      case "Berry Burst (Draco Meteor)": {
        const cnt = (n, t) => N.getDracoMeteorBerryCount(lv, n, t);
        P.kind = "bbGroup";
        P.grp = { type: pokemon.type, own: [1, 2, 3, 4, 5].map(n => cnt(n, false).myBerryCount), others: [1, 2, 3, 4, 5].map(n => cnt(n, false).othersBerryCount), latias: cnt(1, true).myBerryCount - cnt(1, false).myBerryCount, latiasName: ctx.latiasName };
        break;
      }
      case "Berry Burst": P.kind = "bb"; P.bbOwn = v(); P.bbOther = N.getSkillSubValue(skill, lv); break;
      case "Berry Burst (Disguise)": {
        // ばけのかわ:1日の最初の大成功だけ、きのみが2倍(にとよんは 18.5%)。1日の発動回数 n の見込みで、1回あたりの期待倍率にする
        const r = N.disguiseSuccessRate, n = Math.max(1, ctx.triggersPerDay);
        P.kind = "bb"; P.bbOwn = v(); P.bbOther = N.getSkillSubValue(skill, lv); P.bbGreat = 1 + (1 - Math.pow(1 - r, n)) / n; P.approx = true;
        break;
      }
      case "Ingredient Magnet S": P.kind = "ingGet"; P.val = v(); break;
      case "Ingredient Magnet S (Plus)": P.kind = "plus"; P.val = v(); P.extra = N.getSkillSubValue(skill, lv, iv.ingredient1.name); P.firstIng = ing(iv.ingredient1.name); break;
      case "Ingredient Magnet S (Present)": P.kind = "gift"; P.val = v(); break;
      case "Tasty Chance S": P.kind = "cc"; P.val = v() / 100; break;
      case "Cooking Power-Up S": P.kind = "pot"; P.val = v(); break;
      case "Cooking Power-Up S (Minus)": P.kind = "pot"; P.val = v(); P.heal2 = N.getSkillSubValue(skill, lv); break;
      case "Cooking Advance S": case "Cooking Advance S (Mystical Fire)":   // ムウマージ:鍋の増加(料理パワーアップSと同じ表)+大成功の確率の上がり方(にとよんの getSkillSubValue、%)
        P.kind = "advance"; P.val = v(); P.great = N.getSkillSubValue(skill, lv) / 100; break;
      case "Extra Helpful S": P.kind = "helpSup"; P.val = v(); break;
      // おてつだいカバーS(ヒスイのポケモン):おてつだいサポートSと同じ回数のおてつだいを、ランダムな1匹へ。さらに運がよければ、その子がメインスキル発動可能ボーナスを得る(確率 1−(1−スキル確率)^(Lv+1))。
      // ボーナスは「次のおてつだいで必ず発動」の効果で、エナジーにしにくいので入れない(きのみ・食材の数の変化は元から受けない)
      case "Skillful Help S": P.kind = "helpSup"; P.val = v(); break;
      case "Helper Boost": P.kind = "boost"; P.boostType = pokemon.type; P.boostRow = [1, 2, 3, 4, 5].map(s => N.getSkillValue(skill, Math.min(lv, 6), s)); break;
      case "Cooking Assist S (Bulk Up)": P.kind = "assist"; P.val = v(); P.great = N.getSkillSubValue(skill, lv) / 100; break;
      case "Ingredient Draw S": case "Ingredient Draw S (Super Luck)": case "Ingredient Draw S (Hyper Cutter)": {
        const list = (pokemon.skillIngredients || []).map(n => ING_BY_LANG[n]).filter(i => i !== undefined);
        if (!list.length) break;
        let amount = Math.floor(v() * (m.ingSel || 1));
        if (skill.endsWith("(Super Luck)")) amount *= N.superLuckIngRate;          // 残りはゆめのかけら
        if (skill.endsWith("(Hyper Cutter)")) amount *= 1 + N.hyperCutterSuccess;  // 確率で2倍
        P.kind = "ingsel"; P.ingSel = list.map(i => [i, amount / list.length]);
        break;
      }
      case "Skill Copy": case "Skill Copy (Transform)": case "Skill Copy (Mimic)": P.kind = "copy"; break;
      default: break;   // ゆめのかけらゲット・ゆびをふる・へんげんじざいなどは、計算に入れない(元ツールと同じ)
    }
    return P;
  }

  // 候補1匹の下準備(元ツールの prepCandidate と同じ形の値を返す)
  function prepCandidateNito(saved, set) {
    let pokemon = pokemonDB.find(p => p.name === saved.p);
    if (!pokemon) return null;
    if (!pokemon.nito) return papaPrep(saved, set);
    ({ pokemon, saved } = PKS.resolvePokemon(pokemon, saved));   // ミュウ:選んだメインスキル
    const m = modsFor(pokemon, set);   // イベント・EX の効果(元ツールの種類。値はにとよんと同じ)
    let iv;
    try { iv = PKO.nitoIv(pokemon, saved); } catch (e) { return papaPrep(saved, set); }
    const level = iv.level;
    const subs = iv.activeSubSkills;

    // おてつだい時間(げんき・おてスピの前)。にとよん:元の時間 × (501−Lv)/500 × 性格 × おやすみリボン、キャンプ ÷1.2、EX
    // ※にとよんは (Lv × 性格 × リボン × (1−おてスピ)) を小数4桁で切り捨てる。おてスピはチームで決まるので、ここでは切り捨てない(差は0.01%未満)
    const base0 = pokemon.helpTime * ((501 - level) / 500) * iv.nature.speedOfHelpFactor * iv.speedOfRibbonFactor * (campTicket ? 1 / 1.2 : 1) * m.timeMult;
    const ownSpeed = subs.reduce((a, s) => a + s.helpingSpeed, 0) * 0.07;
    const otebo = iv.hasHelpingBonusInActiveSubSkills ? 0.05 : 0;
    const fr = iv.ingredientRate;
    // スキル確率:にとよん(性格 1.2/0.8、小数4桁で切り捨て)× イベント・EX、そのうえで天井(一定回数発動しないと確定)を込みにする
    const rate0 = iv.skillRate * m.skillRate;
    const skillRate = iv.calculateSkillRateWithPityProc(rate0);
    const bp = iv.berryCount;

    // 食材:解放済みの枠で等分(にとよん・元ツールとも同じ)。イベントの「食材獲得数+」は、個数のある枠に足す
    const slots = [iv.ingredient1, iv.ingredient2, iv.ingredient3].slice(0, level < 30 ? 1 : level < 60 ? 2 : 3).filter(s => s.count > 0);
    const ingList = [];
    const ingListNB = [];   // おてブ・おてサポでためた分の食材の数:EX・イベントの「食材獲得数+」が付かない(攻略Wiki。2026-12-16 決定)
    let avgIng = 0;
    for (const s of slots) {
      const c = (s.count + (m.ingPlus || 0)) / slots.length;
      const idx = ING_BY_LANG[PKO.nitoIngName(s.name)];
      if (idx !== undefined) { ingList.push([idx, c]); ingListNB.push([idx, s.count / slots.length]); }
      avgIng += c;
    }
    const extraList = m.extra.slice();
    const extraTotal = extraList.reduce((a, x) => a + x[1], 0);
    // 最大所持数:にとよん(元の値 + 進化回数×5 + リボン + サブスキル×6)、キャンプは ×1.2 を切り上げ
    const maxInv = Math.ceil((iv.carryLimit + (m.invPlus || 0)) * (campTicket ? 1.2 : 1));
    const avgPerHelp = (1 - fr) * bp + fr * avgIng + extraTotal;
    const helpsUntilFull = maxInv > 0 && avgPerHelp > 0 ? maxInv / avgPerHelp : Infinity;

    // きのみ1個のエナジー:にとよんの getBerryStrength(好物2倍・EXの2.4倍は切り上げ)
    const typeEn = Object.keys(N.ja.types).find(k => N.ja.types[k] === pokemon.type) || "normal";
    const fb = Math.round((set.field || 0) * 10000) / 100;
    const perBerry = N.getBerryStrength(typeEn, level, fb, m.favMult);

    // スキル
    let skill = pokemon.nitoSkill;
    // ミュウ:選んだスキル(12種。元ツールの「エナジーチャージS」は、にとよんと同じ「エナジーチャージS (ランダム)」として読む)。
    // にとよんと同じく、選んだスキルの効果を、スキルレベルとそのスキルの上限の小さいほうで使う。発動確率はミュウの値のまま
    if (saved.sk) skill = skillEnOf((PKO.versatileOf && PKO.versatileOf(saved.sk)) || saved.sk) || skill;
    // 未選択のミュウは、にとよんと同じ「ゆびをふる」(PokemonIv の versatileSkill の既定値 "Metronome")
    if (skill === "Versatile") skill = "Metronome";
    const maxLv = N.getMaxSkillLevel(skill);   // 6〜8(はどうだんなど、ゆめのかけらゲットとミュウは8)
    const Lraw = Math.min(maxLv, Math.max(1, Math.round(Number(saved.sl)) || 6));
    const L = Math.max(1, Math.min(maxLv, Lraw + m.lvPlus));
    const ctx = {
      latiosName: dbNameBySkill("Berry Burst (Draco Meteor)"), latiasName: dbNameBySkill("Energizing Cheer S (Heal Pulse)"),
      // ばけのかわの1日の発動回数の見込み(げんき倍率は平均0.5として近似)
      triggersPerDay: skillRate * 86400 / Math.max(1, base0 * (1 - Math.min(0.35, ownSpeed)) * 0.5)
    };
    let skTab = null, P0;
    const kind0 = skillParamsNito(skill, L, pokemon, iv, set, m, ctx).kind;
    if (kind0 && kind0 !== "copy") {   // サイコブレイクはコピーできないので、下で skTab を消す
      skTab = [null];
      for (let l = 1; l <= 8; l++) skTab.push(skillParamsNito(skill, l, pokemon, iv, set, m, ctx));
      P0 = skTab[L];
      if (kind0 === "zone") skTab = null;
    } else { P0 = EMPTY(); P0.kind = kind0; }
    const { kind, val, ingSel, heal2, bbOwn, bbOther, bbGreat, grp, approx, helps, helpsL, latiosName, extra, firstIng, great, boostType, boostRow, erfUpOnly, zone, zoneType } = P0;

    return {
      name: pokemon.name, label: saved.label, pokemon, level,
      base0, ownSpeed, otebo,
      fr, bp, ingList, ingListNB, extraList, helpsUntilFull, skillRate, kind, val, heal2, bbOwn, bbOther, bbGreat, grp, approx, helps, helpsL, latiosName, extra, firstIng, great, boostType, boostRow, ingSel, skTab, erfUpOnly: !!erfUpOnly, zone, zoneType,
      capNight: iv.isSkillSpecialty ? 2 : 1, perBerry,   // 睡眠中にためておけるスキルの回数(にとよん:とくいがスキル・オールは2回)
      category: pokemon.category, skillType: skill === pokemon.nitoSkill ? pokemon.skillType : (N.ja.skills[skill] || skill), sl: Lraw, slEff: L,
      dataMissing: false,
      plusMinus: /\((Plus|Minus)\)$/.test(skill),
      isFav: m.isFav, isMain: m.isMain,
      erf: iv.nature.energyRecoveryFactor,   // げんき回復を受け取るときの性格の補正(にとよん)
      erb: iv.hasEnergyRecoveryBonusInActiveSubSkills,   // げんき回復ボーナス(起床時の上限が105。js/nito-sim.js の起床時の回復で使う)
      nito: { skill, skillRate0: rate0, maxInv, natureEn: iv.nature.name }
    };
  }

  PKO.ZONE_MAX = 24;   // きのみゾーンの上限(%)
  // スキル効果の適用:元ツールの applySkill に、にとよんで足すものを加える
  function applySkillNito(P, trig, i, T, C, st, set, X) {
    switch (P.kind) {
      case "eCeil": X.skillE += trig * P.val; return;
      case "zone":   // サイコブレイク:ゾーンは週の終わりまで残る(使った子を外しても消えない)。期待値で足し、上限で止める
        X.skillE += trig * P.val;
        if (X.zone) X.zone[P.zoneType] = Math.min(PKO.ZONE_MAX, (X.zone[P.zoneType] || 0) + trig * P.zone);
        return;
      case "badDreams":   // ナイトメア:エナジー+、あく以外のチームのげんき −12
        X.skillE += trig * P.val;
        for (let r = 0; r < T.length; r++) { const j = T[r]; if (C[j].pokemon.type !== "あく") X.add[j] -= 12 * trig; }
        return;
      case "advance":   // 料理アドバンスS:次の料理の鍋(料理パワーアップSと同じ)と大成功の確率(料理チャンスSと同じ)を足す
        if (st.meal >= 0) { X.accPot[st.meal] += trig * P.val; X.acc[st.meal] += trig * P.great; }
        return;
      case "moonlight": {  // つきのひかり:自分を回復、50%でほかの1匹も回復
        const before = T.map(j => X.add[j]);
        X.add[i] += trig * P.val;
        if (T.length > 1) for (let r = 0; r < T.length; r++) if (T[r] !== i) X.add[T[r]] += 0.5 * trig * P.val / (T.length - 1);
        scaleRecovery(before, T, C, X, C[i].erf);   // つきのひかりは、使った子の性格の補正を、回復を受けた全員にかける(攻略Wiki)
        return;
      }
    }
    const before = T.map(j => X.add[j]);
    // スキルで増えたおてつだい(おてブ・おてサポ・おてカバ・いやしのはどう・コピー経由・ミュウの選んだスキルも)は、engine が extraH に足す。
    // それを extraN(EX・イベントの食材の数のボーナスと追加で拾う食材が付かない。攻略Wiki。2026-12-16 決定)へ移す
    const hBefore = X.extraN ? T.map(j => X.extraH[j]) : null;
    // きのみバースト系で出るきのみにも、きのみゾーンがかかる(にとよんの BerryBurst と同じ)。engine は perBerry を読むので、その間だけゾーン込みの値にする
    const zoned = X.zone && (P.kind === "bb" || P.kind === "bbGroup") ? T.filter(j => X.zone[C[j].pokemon.type] > 0) : null;
    const keepPB = zoned && zoned.length ? zoned.map(j => C[j].perBerry) : null;
    if (keepPB) for (const j of zoned) C[j].perBerry *= 1 + X.zone[C[j].pokemon.type] / 100;
    papaApply(P, trig, i, T, C, st, set, X);
    if (keepPB) zoned.forEach((j, r) => { C[j].perBerry = keepPB[r]; });
    if (hBefore) for (let r = 0; r < T.length; r++) { const j = T[r], d = X.extraH[j] - hBefore[r]; if (d) { X.extraH[j] = hBefore[r]; X.extraN[j] += d; } }
    scaleRecovery(before, T, C, X, undefined, !!P.erfUpOnly);
  }
  // げんき回復(増えた分だけ)に性格の補正をかける(にとよんの energyRecoveryFactor。げんき回復↑1.2・↓0.88)
  // 補正は、ふだんは受け取る側。fixed があれば全員にその値(つきのひかり:使った子の補正)。upOnly なら↑だけかけ、↓は1のまま(きのみジュース)
  function scaleRecovery(before, T, C, X, fixed, upOnly) {
    for (let r = 0; r < T.length; r++) {
      const j = T[r], d = X.add[j] - before[r];
      let f = fixed != null ? fixed : C[j].erf;
      if (upOnly && f != null && f < 1) f = 1;
      if (d > 0 && f != null && f !== 1) X.add[j] = before[r] + d * f;
    }
  }

  // げんきの区切り:にとよんは 80より大きい 0.45 / 60より大きい 0.52 / 40より大きい 0.58 / 1より大きい 0.66 / それ以外 1
  function nitoMultTable() {
    const eps = 1e-9;
    return [{ min: 80 + eps, mult: N.getFrequencyRateByEnergy(81) }, { min: 60 + eps, mult: N.getFrequencyRateByEnergy(61) }, { min: 40 + eps, mult: N.getFrequencyRateByEnergy(41) }, { min: 1 + eps, mult: N.getFrequencyRateByEnergy(2) }, { min: -Infinity, mult: N.getFrequencyRateByEnergy(0) }];
  }

  // engine を、にとよんの1匹の計算に切り替える。engine の buildEnergyIndexes() のあとに呼ぶ
  PKO.useNito = function () {
    root.prepCandidate = prepCandidateNito;
    root.applySkill = applySkillNito;
    MULT_TABLE = nitoMultTable();
  };
  PKO.nitoPrep = prepCandidateNito;

  // ---- 候補の「エナジー順」:1匹ずつの1日の見込みエナジー(にとよんの PokemonStrength.calculate の totalStrength) ----
  // きのみ・食材・スキルをエナジーに換算した合計(+おてつだいボーナスでほかの子が増える分)。条件タブのフィールド・好物・フィールドボーナス・
  // EX・キャンプ・睡眠中のタップ、レシピLv(一律の値)を渡す。食材は、にとよんの既定どおり8割を料理に使う(レシピボーナス25%)とみなす。
  // 料理チャンス・げんき回復などのスキルは、にとよんでは 0 エナジー(isSkillStrengthZero)。
  const FIELD_INDEX = { normal: 0, f_sian: 1, f_tope: 2, f_uno: 3, f_lapis: 4, f_gold: 5, f_amber: 6, wakakusa: 7, cyan: 8, tope_ex: 8, uno_ex: 8, lapis_ex: 8 };
  PKO.nitoStrengthParam = function (cond, recipeLv) {
    cond = PKO.normalizeCond(cond);
    const typeEn = ja => Object.keys(N.ja.types).find(k => N.ja.types[k] === ja);
    const ex = PKO.isExMode(cond.mode);
    let fav = (ex ? [cond.main, cond.sub1, cond.sub2] : (cond.favs || [])).map(typeEn).filter(Boolean);
    let fieldIndex = FIELD_INDEX[cond.mode] ?? 0;
    if (fieldIndex === 0 && !fav.length) fieldIndex = -1;          // 好物を選んでいないときは「好物なし」
    while (fav.length && fav.length < 3) fav.push(fav[0]);
    const maxLv = Object.keys(N.recipeLevelBonus).length;
    const rl = Math.min(maxLv, Math.max(1, Math.round(Number(recipeLv && recipeLv.uniform) || 30)));
    return N.createStrengthParameter({
      fieldIndex, favoriteType: fav.length ? fav : ["normal", "fire", "water"], fieldBonus: Math.max(0, Number(cond.field) || 0),
      isGoodCampTicketSet: !!cond.camp, expertEffect: ["berry", "ing", "skill"].includes(cond.exBuff) ? cond.exBuff : "berry",
      recipeLevel: rl, tapFrequencyAsleep: cond.sleepTap ? 1 : 0
    });
  };
  PKO.nitoDailyEnergy = function (entry, param) {
    const p = pokemonDB.find(x => x.name === entry.p);
    if (!p || !p.nito) return 0;
    try { return new N.PokemonStrength(PKO.nitoIv(p, entry), param).calculate().totalStrength || 0; } catch (e) { return 0; }
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

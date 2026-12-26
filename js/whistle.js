/* どうぐ「おてつだいホイッスル（笛）」の期待値と最適5匹（最大人数）を探す。
 * 攻略・検証Wiki「どうぐ/おてつだいホイッスル」準拠:
 *   - 対象時間: おてつだい 3時間（10,800秒）分の「きのみ + 食材」（メインスキルは発動しない・所持数上限なし）
 *   - げんき: 常に最大（速度倍率 0.45）
 *   - おてつだい時間: base0 × (1 - min(0.35, ownSpeed + 0.05 × おてぼ人数)) × 0.45
 *   - キャンプチケット・イベント・EXのおてつだい時間などの効果はOFF（島のボーナス set.field と好きなきのみの倍率だけ維持。
 *     好きなきのみは2倍。EXで「きのみエナジー」のボーナスを選んでいるときだけ2.4倍。EXの好きなきのみはメイン+サブ2種）
 *   - きのみゾーン: 立て直しで入力した今の%(set.zone0)だけを、そのタイプのきのみに掛ける。週はじめの計算では、吹く時点の%が分からないので掛けない
 *     （2026-12-26 本人決定。笛にゾーンが乗るかは実機で未確認）
 *   - 四捨五入: 1匹ごとに3時間分の「きのみ個数」および「種類ごとの食材個数」の期待値を Math.round で丸めてからエナジー算出
 *   - 食材のエナジー: ING_BASE[k] * (1 + set.field)（料理倍率・レシピボーナスは乗せない）
 *   - 編成ルール: PKO.teamRuleExcess === 0（伝説・幻は合計1匹まで、ラティアス+ラティオスのみ2匹可）
 * 先に engine/calc.js・engine/optimizer-core.js・js/nito-prep.js・js/team-rule.js を読み込むこと。 */
"use strict";
(function (root) {
  const PKO = root.PKO = root.PKO || {};
  const WHISTLE_SECONDS = 3 * 3600;
  const WHISTLE_GENKI_MULT = 0.45;
  PKO.WHISTLE_SECONDS = WHISTLE_SECONDS;
  PKO.WHISTLE_GENKI_MULT = WHISTLE_GENKI_MULT;

  function candKey(s) {
    const o = Object.assign({}, s);
    delete o.id; delete o.updatedAt; delete o.createdAt; delete o.pin; delete o.genki; delete o.sex;
    return JSON.stringify(o);
  }

  // EXで「きのみエナジー」のボーナスを選んでいるときの、好きなきのみの倍率(それ以外は2倍)
  const exBerryMult = () => (typeof ENERGY !== "undefined" && ENERGY.exFields && ENERGY.exFields.buffs.berry.favBerryEnergyMult) || 2.4;

  // キャンプチケット・イベント・EXの効果をOFFにし、島のボーナス(field)と好きなきのみ(favs・favMult)だけ維持した設定を作る
  PKO.whistleBaseSet = function (set) {
    const rawFavs = Array.isArray(set && set.favs) ? set.favs : [];
    const seen = new Set(rawFavs.filter(Boolean));
    const types = typeof TYPE_NAMES !== "undefined" && Array.isArray(TYPE_NAMES) ? TYPE_NAMES : [];
    const favs = types.filter(t => seen.has(t));
    for (const t of seen) if (!favs.includes(t)) favs.push(t);
    const ex = set && set.ex;
    const exBerry = !!(ex && ex.mode && ex.mode !== "normal" && ex.buff === "berry");
    return {
      // この関数を2回通しても変わらないように、倍率は設定に持たせる
      favMult: exBerry || (set && set.favMult > 2) ? exBerryMult() : 2,
      zone0: set && set.zone0 ? Object.assign({}, set.zone0) : null,
      field: Math.max(0, Number(set && set.field) || 0),
      favs,
      ex: { mode: "normal", main: "", sub1: "", sub2: "", buff: "" },
      effects: []
    };
  };

  // 候補リストを笛用の設定で下準備する（campTicket は必ず退避・復元し、通常の計算に影響させない）
  PKO.prepWhistleCandidates = function (candidates, set) {
    const wSet = PKO.whistleBaseSet(set);
    const prep = root.prepCandidate || PKO.nitoPrep;
    if (!prep || !Array.isArray(candidates) || !candidates.length) return [];
    const list = [];
    const hasCamp = typeof campTicket !== "undefined";
    const prevCamp = hasCamp ? campTicket : false;
    if (hasCamp) campTicket = false;
    try {
      for (let i = 0; i < candidates.length; i++) {
        const raw = candidates[i];
        const s = typeof PKS !== "undefined" && PKS.sanitizeSaved ? PKS.sanitizeSaved(raw) : raw;
        if (!s) continue;
        const c = prep(s, wSet);
        if (!c) continue;
        if (c.isFav && wSet.favMult !== 2) c.perBerry = favPerBerry(c, wSet);
        const z = wSet.zone0 ? Math.min(PKO.ZONE_MAX || 24, Math.max(0, Number(wSet.zone0[c.pokemon.type]) || 0)) : 0;
        if (z > 0) c.perBerry *= 1 + z / 100;
        list.push({
          cand: Object.assign({}, c, { whistleId: raw && raw.id != null ? raw.id : s.id }),
          key: candKey(s)
        });
      }
    } finally {
      if (hasCamp) campTicket = prevCamp;
    }
    // 入力順によらず決まった順（レベル降順 → 中身の印昇順）に並べておく
    list.sort((a, b) => (b.cand.level - a.cand.level) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return list.map(x => x.cand);
  };

  // 好きなきのみが2倍でないとき(EXの2.4倍)の、きのみ1個のエナジー。nito-prep・元ツールと同じ丸め方で出し直す
  function favPerBerry(c, wSet) {
    const N = root.NITO;
    if (N && c.pokemon && c.pokemon.nito) {
      const typeEn = Object.keys(N.ja.types).find(k => N.ja.types[k] === c.pokemon.type) || "normal";
      return N.getBerryStrength(typeEn, c.level, Math.round(wSet.field * 10000) / 100, wSet.favMult);
    }
    return Math.round(c.perBerry / 2 * wSet.favMult);
  }

  function ingBufLen() {
    const kn = typeof KN !== "undefined" ? KN : 0;
    const len = typeof ING_BASE !== "undefined" ? ING_BASE.length : 0;
    return Math.max(kn, len, 32);
  }

  function evalOne(c, oteboCount, field, detail, buf) {
    const k = Math.max(0, Math.min(5, Math.floor(Number(oteboCount) || 0)));
    const speedBonus = Math.min(0.35, (c.ownSpeed || 0) + 0.05 * k);
    const interval = (c.base0 || 0) * (1 - speedBonus) * WHISTLE_GENKI_MULT;
    const helps = interval > 0 ? WHISTLE_SECONDS / interval : 0;
    const fr = c.fr || 0;
    const berryCount = Math.round(helps * (1 - fr) * (c.bp || 0));
    const berryE = berryCount * (c.perBerry || 0);

    const ingBase = typeof ING_BASE !== "undefined" ? ING_BASE : [];
    const ingNames = typeof ING_NAMES !== "undefined" ? ING_NAMES : [];
    const f1 = 1 + Math.max(0, Number(field) || 0);
    const ingHelps = helps * fr;
    const touched = [];
    if (ingHelps > 0 && Array.isArray(c.ingList)) {
      for (let z = 0; z < c.ingList.length; z++) {
        const idx = c.ingList[z][0];
        const per = c.ingList[z][1];
        if (idx == null || idx < 0 || idx >= buf.length || !(per > 0)) continue;
        if (buf[idx] === 0) touched.push(idx);
        buf[idx] += ingHelps * per;
      }
    }
    let ingE = 0;
    const ings = detail ? [] : null;
    for (let t = 0; t < touched.length; t++) {
      const idx = touched[t];
      const count = Math.round(buf[idx]);
      buf[idx] = 0;
      if (count <= 0) continue;
      const energy = count * (ingBase[idx] || 0) * f1;
      ingE += energy;
      if (ings) ings.push({ k: idx, name: ingNames[idx] || "", count, energy });
    }
    if (ings) ings.sort((a, b) => (b.energy - a.energy) || (b.count - a.count) || (a.k - b.k));
    return detail
      ? { helps, berryCount, berryE, ings, ingE, totalE: berryE + ingE }
      : { berryE, totalE: berryE + ingE };
  }

  // 1匹の笛（3時間分・おてぼ人数 k 固定）の期待値と丸め後エナジー
  PKO.evalWhistleCandidate = function (c, oteboCount, field) {
    return evalOne(c, oteboCount, field, true, new Float64Array(ingBufLen()));
  };

  // 笛の期待値が最大になる5匹（候補が少ない/ルール上5匹組めないときは選べる最大人数）を厳密最適化（下準備済みリスト用）
  PKO.whistleSearchPrepped = function (C, set) {
    if (!Array.isArray(C) || !C.length) return null;
    const wSet = PKO.whistleBaseSet(set);

    const isRare = c => PKO.isLegendOrMyth ? PKO.isLegendOrMyth(c) : ((c.pokemon && c.pokemon.rarity) || "normal") !== "normal";
    const nitoOf = c => (c.pokemon && c.pokemon.nito) || "";

    const H_norm = [], H_rare = [], H_latias = [], H_latios = [];
    const N_norm = [], N_rare = [], N_latias = [], N_latios = [];
    let nNormal = 0, nRare = 0, hasLatias = false, hasLatios = false;
    for (let i = 0; i < C.length; i++) {
      const c = C[i];
      const rare = isRare(c);
      const hb = (c.otebo || 0) > 0;
      if (!rare) {
        nNormal++;
        (hb ? H_norm : N_norm).push(i);
      } else {
        nRare++;
        (hb ? H_rare : N_rare).push(i);
        const nm = nitoOf(c);
        if (nm === "Latias") { hasLatias = true; (hb ? H_latias : N_latias).push(i); }
        else if (nm === "Latios") { hasLatios = true; (hb ? H_latios : N_latios).push(i); }
      }
    }

    const teamLimit = Math.max(1, Math.min(5, Number(set && set.teamSize) || 5));
    const maxRareSlots = (hasLatias && hasLatios) ? 2 : (nRare >= 1 ? 1 : 0);
    const targetSize = Math.min(teamLimit, nNormal + maxRareSlots);
    if (targetSize <= 0) return null;

    const countH = H_norm.length + H_rare.length;
    const countN = N_norm.length + N_rare.length;
    const field = wSet.field;
    const buf = new Float64Array(ingBufLen());
    let best = null;

    for (let k = 0; k <= targetSize; k++) {
      const kH = k, kN = targetSize - k;
      if (kH > countH || kN > countN) continue;

      const evals = new Array(C.length);
      for (let i = 0; i < C.length; i++) evals[i] = evalOne(C[i], k, field, false, buf);

      const cmp = (i, j) => {
        const dt = evals[j].totalE - evals[i].totalE;
        if (Math.abs(dt) > 1e-9) return dt;
        const db = evals[j].berryE - evals[i].berryE;
        if (Math.abs(db) > 1e-9) return db;
        return i - j;
      };
      const hNorm = H_norm.slice().sort(cmp);
      const nNorm = N_norm.slice().sort(cmp);
      const hRare = H_rare.slice().sort(cmp);
      const nRare = N_rare.slice().sort(cmp);
      const hLatias = H_latias.slice().sort(cmp);
      const hLatios = H_latios.slice().sort(cmp);
      const nLatias = N_latias.slice().sort(cmp);
      const nLatios = N_latios.slice().sort(cmp);

      const tryPick = (picked) => {
        if (picked.length !== targetSize) return;
        if (PKO.teamRuleExcess && PKO.teamRuleExcess(picked, C) !== 0) return;
        let sum = 0, berrySum = 0;
        for (let z = 0; z < picked.length; z++) {
          sum += evals[picked[z]].totalE;
          berrySum += evals[picked[z]].berryE;
        }
        if (!best || sum > best.totalE + 1e-9 || (Math.abs(sum - best.totalE) <= 1e-9 && berrySum > best.berryE + 1e-9)) {
          best = { k, team: picked, totalE: sum, berryE: berrySum };
        }
      };

      // 1. 伝説・幻なし
      if (hNorm.length >= kH && nNorm.length >= kN) {
        tryPick(hNorm.slice(0, kH).concat(nNorm.slice(0, kN)));
      }
      // 2. おてぼ側に伝説・幻を1匹
      if (kH >= 1 && hRare.length >= 1 && hNorm.length >= kH - 1 && nNorm.length >= kN) {
        tryPick([hRare[0]].concat(hNorm.slice(0, kH - 1), nNorm.slice(0, kN)));
      }
      // 3. 非おてぼ側に伝説・幻を1匹
      if (kN >= 1 && nRare.length >= 1 && hNorm.length >= kH && nNorm.length >= kN - 1) {
        tryPick(hNorm.slice(0, kH).concat([nRare[0]], nNorm.slice(0, kN - 1)));
      }
      // 4. おてぼ側にラティアス + 非おてぼ側にラティオス
      if (kH >= 1 && kN >= 1 && hLatias.length >= 1 && nLatios.length >= 1 && hNorm.length >= kH - 1 && nNorm.length >= kN - 1) {
        tryPick([hLatias[0]].concat(hNorm.slice(0, kH - 1), [nLatios[0]], nNorm.slice(0, kN - 1)));
      }
      // 5. おてぼ側にラティオス + 非おてぼ側にラティアス
      if (kH >= 1 && kN >= 1 && hLatios.length >= 1 && nLatias.length >= 1 && hNorm.length >= kH - 1 && nNorm.length >= kN - 1) {
        tryPick([hLatios[0]].concat(hNorm.slice(0, kH - 1), [nLatias[0]], nNorm.slice(0, kN - 1)));
      }
      // 6. おてぼ側にラティアス + ラティオス
      if (kH >= 2 && hLatias.length >= 1 && hLatios.length >= 1 && hNorm.length >= kH - 2 && nNorm.length >= kN) {
        tryPick([hLatias[0], hLatios[0]].concat(hNorm.slice(0, kH - 2), nNorm.slice(0, kN)));
      }
      // 7. 非おてぼ側にラティアス + ラティオス
      if (kN >= 2 && nLatias.length >= 1 && nLatios.length >= 1 && hNorm.length >= kH && nNorm.length >= kN - 2) {
        tryPick(hNorm.slice(0, kH).concat([nLatias[0], nLatios[0]], nNorm.slice(0, kN - 2)));
      }
    }

    if (!best) return null;

    const ingTotals = new Map();
    let berryE = 0, ingE = 0, berryCount = 0;
    const members = best.team.map(i => {
      const c = C[i];
      const ev = evalOne(c, best.k, field, true, buf);
      berryE += ev.berryE;
      ingE += ev.ingE;
      berryCount += ev.berryCount;
      for (const item of ev.ings) {
        const cur = ingTotals.get(item.k);
        if (cur) { cur.count += item.count; cur.energy += item.energy; }
        else ingTotals.set(item.k, { k: item.k, name: item.name, count: item.count, energy: item.energy });
      }
      return {
        _i: i,
        id: c.whistleId,
        label: c.label,
        name: c.name,
        level: c.level,
        type: c.pokemon.type,
        isFav: !!c.isFav,
        otebo: (c.otebo || 0) > 0,
        helps: ev.helps,
        berryCount: ev.berryCount,
        berryE: ev.berryE,
        ingE: ev.ingE,
        totalE: ev.totalE,
        ings: ev.ings
      };
    });
    members.sort((a, b) => (b.totalE - a.totalE) || (b.berryE - a.berryE) || (b.level - a.level) || (a._i - b._i));
    for (const m of members) delete m._i;

    const ings = Array.from(ingTotals.values()).sort((a, b) => (b.energy - a.energy) || (b.count - a.count) || (a.k - b.k));
    return {
      v: 1,
      hours: 3,
      field,
      favs: wSet.favs.slice(),
      favMult: wSet.favMult,
      zone0: wSet.zone0,
      oteboCount: best.k,
      berryCount,
      berryE,
      ingE,
      total: berryE + ingE,
      ings,
      members,
      candCount: C.length
    };
  };

  // 候補リスト（BOXデータ）から笛の期待値が最大になる編成を算出
  PKO.whistleRecommend = function (candidates, set) {
    const wSet = PKO.whistleBaseSet(set);
    const C = PKO.prepWhistleCandidates(candidates, wSet);
    return PKO.whistleSearchPrepped(C, wSet);
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

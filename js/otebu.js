/* おてブカウンター(フェーズ2-A):おてつだいブースト／サポートS／カバーSの貯蓄回数管理、
 * 999個上限の進捗、繰り越しきのみエナジー＆回収見込み食材の算出、備蓄合算ヘルパー。
 * 画面(DOM)に依存しない純粋ロジック。tests/index.html からも直接テストする。
 * 先に engine/calc.js・engine/optimizer-core.js・js/defs.js・js/settings.js・js/nito-prep.js を読み込むこと。 */
"use strict";
(function (root) {
  const PKO = root.PKO = root.PKO || {};
  PKO.OTEBU_CAP = 999;
  PKO.OTEBU_ACTIVE_MAX = 5;
  PKO.OTEBU_UNDO_MAX = 50;

  const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
  const clampHelps = v => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n > 0 ? Math.min(9999, n) : 0;
  };

  PKO.defaultOtebu = function () {
    return { v: 1, includeNormalInv: false, members: [], history: [], merged: [] };
  };

  // 履歴の説明は、名前を文字で残さず id で持つ(表示のときに、隠す設定に合わせて名前を作る)
  const DESC_KINDS = ["boost", "sup", "step", "input"];
  const normalizeDesc = d => {
    if (!isObj(d) || !DESC_KINDS.includes(d.t) || typeof d.a !== "string" || !d.a) return null;
    const out = { t: d.t, a: d.a.slice(0, 80) };
    if (typeof d.b === "string" && d.b) out.b = d.b.slice(0, 80);
    if (Number.isFinite(Number(d.n))) out.n = Math.trunc(Number(d.n));
    return out;
  };

  // box を渡すと、BOX にいない子の記録は場の5体に数えない(消えた子の記録が、見えないまま枠をふさがないようにする)
  PKO.normalizeOtebu = function (raw, box) {
    if (!isObj(raw)) return PKO.defaultOtebu();
    const inBox = Array.isArray(box) ? new Set(box.map(e => e && e.id)) : null;
    const seen = new Set();
    const members = [];
    let activeCnt = 0;
    for (const m of Array.isArray(raw.members) ? raw.members : []) {
      if (!isObj(m) || typeof m.id !== "string" || !m.id || seen.has(m.id)) continue;
      seen.add(m.id);
      let active = !!m.active;
      if (active && (!inBox || inBox.has(m.id))) {
        if (activeCnt < PKO.OTEBU_ACTIVE_MAX) activeCnt++;
        else active = false;
      }
      members.push({ id: m.id, active, helps: clampHelps(m.helps) });
    }
    const history = [];
    for (const h of Array.isArray(raw.history) ? raw.history.slice(-PKO.OTEBU_UNDO_MAX) : []) {
      if (!isObj(h) || !Array.isArray(h.deltas)) continue;
      const deltas = h.deltas
        .filter(d => isObj(d) && typeof d.id === "string" && Number.isFinite(Number(d.delta)) && Number(d.delta) !== 0)
        .map(d => ({ id: d.id, delta: Math.trunc(Number(d.delta)) }));
      if (!deltas.length) continue;
      const item = { label: String(h.label || "").slice(0, 60), deltas };
      const desc = normalizeDesc(h.desc);
      if (desc) item.desc = desc;
      history.push(item);
    }
    // 備蓄パターンに合算保存した食材の記録(二重に数えるのを知らせるため)。パターンの番号ごとに最新の1件
    const merged = [];
    for (const g of Array.isArray(raw.merged) ? raw.merged : []) {
      if (!isObj(g)) continue;
      const slot = Math.floor(Number(g.slot));
      if (!(slot >= 0 && slot < 6) || merged.some(x => x.slot === slot)) continue;
      const ings = PKO.sanitizeCarryIngs ? PKO.sanitizeCarryIngs(g.ings) : {};
      if (Object.keys(ings).length) merged.push({ slot, ings });
    }
    return { v: 1, includeNormalInv: !!raw.includeNormalInv, members, history, merged };
  };

  // メンバー追加(5体未満なら自動で場へ、5体以上なら控えへ)
  // box を渡すと、BOX にいない子は場の数に入れない
  const countActive = (state, box) => {
    const inBox = Array.isArray(box) ? new Set(box.map(e => e && e.id)) : null;
    return state.members.filter(m => m.active && (!inBox || inBox.has(m.id))).length;
  };
  PKO.otebuAddMember = function (state, id, box) {
    if (!state || typeof id !== "string" || !id) return { ok: false, reason: "invalid" };
    if (state.members.some(m => m.id === id)) return { ok: false, reason: "exists" };
    const activeCnt = countActive(state, box);
    const active = activeCnt < PKO.OTEBU_ACTIVE_MAX;
    state.members.push({ id, active, helps: 0 });
    return { ok: true, active };
  };

  PKO.otebuRemoveMember = function (state, id) {
    if (!state) return false;
    const idx = state.members.findIndex(m => m.id === id);
    if (idx < 0) return false;
    state.members.splice(idx, 1);
    return true;
  };

  // 場(最大5体) ↔ 控え(一時退避)の切り替え。貯蓄回数(helps)は一切消さず保持する
  PKO.otebuSetActive = function (state, id, active, box) {
    if (!state) return { ok: false, reason: "invalid" };
    const m = state.members.find(x => x.id === id);
    if (!m) return { ok: false, reason: "missing" };
    const want = !!active;
    if (m.active === want) return { ok: true };
    if (want && countActive(state, box) >= PKO.OTEBU_ACTIVE_MAX) {
      return { ok: false, reason: "full" };
    }
    m.active = want;
    return { ok: true };
  };

  // おてブチームに登録している子(場・控えの両方)を、entries の中から返す。BOX から消せない子の判定に使う
  PKO.otebuLockedEntries = function (state, entries) {
    if (!state || !Array.isArray(state.members) || !Array.isArray(entries)) return [];
    const ids = new Set(state.members.map(m => m.id));
    return entries.filter(e => e && ids.has(e.id));
  };

  // 回数の増減を適用し、Undo 履歴に1件積む(実際の変化分を記録して厳密に元へ戻せるようにする)
  PKO.otebuApplyDeltas = function (state, deltas, label, desc) {
    if (!state || !Array.isArray(deltas) || !deltas.length) return false;
    const applied = [];
    for (const d of deltas) {
      const m = state.members.find(x => x.id === d.id);
      if (!m) continue;
      const before = clampHelps(m.helps);
      const after = clampHelps(before + Math.trunc(Number(d.delta) || 0));
      const diff = after - before;
      if (diff !== 0) {
        m.helps = after;
        applied.push({ id: m.id, delta: diff });
      }
    }
    if (!applied.length) return false;
    state.history = Array.isArray(state.history) ? state.history : [];
    const item = { label: String(label || "").slice(0, 60), deltas: applied };
    const dd = normalizeDesc(desc);
    if (dd) item.desc = dd;
    state.history.push(item);
    if (state.history.length > PKO.OTEBU_UNDO_MAX) {
      state.history.splice(0, state.history.length - PKO.OTEBU_UNDO_MAX);
    }
    return true;
  };

  PKO.otebuSetHelps = function (state, id, nextHelps, label, desc) {
    if (!state) return false;
    const m = state.members.find(x => x.id === id);
    if (!m) return false;
    const diff = clampHelps(nextHelps) - clampHelps(m.helps);
    if (diff === 0) return false;
    return PKO.otebuApplyDeltas(state, [{ id, delta: diff }], label || "回数変更", desc || { t: "input", a: id });
  };

  // 履歴1件の説明文。nameOf(id) は表示用の名前(隠す設定に従う)を返す関数。
  // id から作れない古い履歴(名前が文字で残っているもの)は、隠す設定が ON のとき名前を出さず「直前の操作」にする
  PKO.otebuHistText = function (h, nameOf, masked) {
    if (!h) return "";
    const d = h.desc;
    if (d) {
      const nm = id => { const v = nameOf ? nameOf(id) : ""; return v || "(BOXにいない子)"; };
      const n = Number.isFinite(d.n) ? d.n : 0;
      const pm = `${n > 0 ? "+" : ""}${n}回`;
      if (d.t === "boost") return `${nm(d.a)} おてブ(${pm})`;
      if (d.t === "sup") return `${nm(d.a)} → ${nm(d.b)} (${pm})`;
      if (d.t === "step") return `${nm(d.a)} (${pm})`;
      if (d.t === "input") return `${nm(d.a)} 手動入力`;
    }
    return masked ? "直前の操作" : String(h.label || "直前の操作");
  };

  PKO.otebuUndo = function (state) {
    if (!state || !Array.isArray(state.history) || !state.history.length) return { ok: false };
    const last = state.history.pop();
    for (const d of last.deltas || []) {
      const m = state.members.find(x => x.id === d.id);
      if (!m) continue;
      m.helps = clampHelps(m.helps - d.delta);
    }
    return { ok: true, label: last.label || "", desc: last.desc || null };
  };

  // 週明け回収後のリセット(登録メンバーと場/控え構成は残し、回数と履歴のみクリア)
  PKO.otebuReset = function (state) {
    if (!state) return;
    for (const m of state.members) m.helps = 0;
    state.history = [];
  };

  // おてブ回収の期待値計算用の設定(現在のフィールド・好物きのみ・EX・島ボ%を反映し、翌週イベント補正は混ぜない)
  PKO.otebuPrepSet = function (cond, recipeLv) {
    const c = PKO.normalizeCond(cond || {});
    const clean = Object.assign({}, c, { events: { on: false, list: [] } });
    return PKO.buildSettings(clean, recipeLv || {}, {}, { TYPE_NAMES, ING_NAMES });
  };

  // おてブカウンターの全計算:
  //   - 発動可能なスキル(場にいるおてブ / おてサポ / おてカバ)と同タイプ種類数の自動判定
  //   - 各メンバーの999個進捗・残りおてつだい回数・きのみエナジー・食材期待値
  //   - 場のメンバー合計の繰り越しきのみエナジー・回収見込み食材
  PKO.otebuCalc = function (state, box, cond, recipeLv) {
    box = Array.isArray(box) ? box : [];
    state = PKO.normalizeOtebu(state, box);   // BOX にいない子は、場の5体に数えない
    const set = PKO.otebuPrepSet(cond, recipeLv);
    const prep = root.prepCandidate || PKO.nitoPrep;
    const byId = new Map(box.map(e => [e.id, e]));

    const hasCamp = typeof campTicket !== "undefined";
    const prevCamp = hasCamp ? campTicket : false;
    if (hasCamp) campTicket = !!(cond && cond.camp);

    const rows = [];
    try {
      for (const m of state.members) {
        const entry = byId.get(m.id);
        if (!entry || !prep) continue;
        const c = prep(entry, set);
        if (!c) continue;
        // ふだんのおてつだい(通常所持枠)の1回あたり:EX の食材ボーナスを含む
        const avgIng = (c.ingList || []).reduce((a, [, cnt]) => a + cnt, 0);
        const avgPerHelpNormal = (1 - c.fr) * c.bp + c.fr * avgIng;
        // ためた分(おてブ・おてサポ・おてカバ)の1回あたり:EX・イベントの食材の数のボーナスは付かない(攻略Wiki)。ボーナスは食材の枠で等分されている
        let exIng = 0;
        if (typeof modsFor === "function" && c.pokemon) { try { exIng = Math.max(0, modsFor(c.pokemon, set).ingPlus || 0); } catch (e) { exIng = 0; } }
        const nSlot = (c.ingList || []).length;
        const ingList0 = (c.ingList || []).map(([k, cnt]) => [k, Math.max(0, cnt - (nSlot ? exIng / nSlot : 0))]);
        const avgIng0 = ingList0.reduce((a, [, cnt]) => a + cnt, 0);
        const avgPerHelp = (1 - c.fr) * c.bp + c.fr * avgIng0;
        const maxInv = (c.nito && c.nito.maxInv > 0) ? c.nito.maxInv : 0;
        const rawSk = (c.skTab && c.skTab[c.sl]) ? c.skTab[c.sl] : c;
        rows.push({
          id: m.id,
          active: m.active,
          helps: m.helps,
          entry,
          cand: c,
          rawSk,
          avgIng: avgIng0,
          avgPerHelp,
          ingList0,
          avgPerHelpNormal,
          maxInv
        });
      }
    } finally {
      if (hasCamp) campTicket = prevCamp;
    }

    const activeRows = rows.filter(r => r.active);
    const benchRows = rows.filter(r => !r.active);

    // 場にいるスキル発動者(おてつだいブースト / おてつだいサポートS / おてつだいカバーS)
    const boosts = [];
    const supports = [];
    for (const r of activeRows) {
      const sk = r.rawSk;
      if (sk.kind === "boost" && Array.isArray(sk.boostRow) && sk.boostRow.length) {
        const bType = sk.boostType || r.cand.pokemon.type;
        const seen = new Set();
        for (const a of activeRows) {
          if (a.cand.pokemon && a.cand.pokemon.type === bType) seen.add(a.cand.name);
        }
        const speciesCount = Math.min(5, Math.max(1, seen.size));
        const addHelps = sk.boostRow[speciesCount - 1] || 0;
        boosts.push({
          id: r.id,
          entry: r.entry,
          cand: r.cand,
          skillType: r.cand.skillType || "おてつだいブースト",
          boostType: bType,
          speciesCount,
          sl: r.cand.sl,
          helps: addHelps
        });
      } else if (sk.kind === "helpSup" && sk.val > 0) {
        supports.push({
          id: r.id,
          entry: r.entry,
          cand: r.cand,
          skillType: r.cand.skillType || "おてつだいサポートS",
          sl: r.cand.sl,
          helps: Math.round(sk.val)
        });
      }
    }
    const maxBoostHelps = boosts.reduce((a, b) => Math.max(a, b.helps), 0);

    // メンバー別の999上限進捗・きのみエナジー・食材期待値
    const ingTotals = new Map();
    let totalBerryEnergy = 0;
    let totalBerries = 0;
    let totalOverstackItems = 0;
    let totalNormalItems = 0;

    const enrich = r => {
      const c = r.cand;
      const rawItems = r.helps * r.avgPerHelp;
      const cappedItems = Math.min(PKO.OTEBU_CAP, rawItems);
      const pct = Math.min(100, rawItems / PKO.OTEBU_CAP * 100);
      const isFull = rawItems >= PKO.OTEBU_CAP - 1e-9;
      const remItems = Math.max(0, PKO.OTEBU_CAP - rawItems);
      const remHelps = r.avgPerHelp > 0 ? Math.ceil(remItems / r.avgPerHelp) : 0;
      const remBoosts = maxBoostHelps > 0 && remHelps > 0 ? Math.ceil(remHelps / maxBoostHelps) : null;
      const effHelps = r.avgPerHelp > 0 ? Math.min(r.helps, PKO.OTEBU_CAP / r.avgPerHelp) : 0;
      const normalItems = (state.includeNormalInv && r.helps > 0 && r.maxInv > 0) ? r.maxInv : 0;
      const normalHelps = (normalItems > 0 && r.avgPerHelpNormal > 0) ? normalItems / r.avgPerHelpNormal : 0;
      const totalHelpsEff = effHelps + normalHelps;
      const berries = totalHelpsEff * (1 - c.fr) * c.bp;
      const berryEnergy = Math.round(berries * c.perBerry);
      const memIngMap = new Map();
      const perNormal = new Map((c.ingList || []).map(([k, per]) => [k, per]));
      for (const [k, per] of r.ingList0 || []) {
        const nm = ING_NAMES[k];
        const pn = perNormal.get(k) || 0;
        if (!nm || !(per > 0 || pn > 0)) continue;
        const cnt = c.fr * (effHelps * per + normalHelps * pn);
        memIngMap.set(nm, (memIngMap.get(nm) || 0) + cnt);
        if (r.active) ingTotals.set(nm, (ingTotals.get(nm) || 0) + cnt);
      }
      const ings = [...memIngMap.entries()]
        .map(([name, raw]) => ({ name, raw, count: Math.round(raw) }))
        .filter(x => x.raw >= 0.05)
        .sort((a, b) => b.raw - a.raw);
      if (r.active) {
        totalBerryEnergy += berryEnergy;
        totalBerries += berries;
        totalOverstackItems += cappedItems;
        totalNormalItems += normalItems;
      }
      return Object.assign(r, {
        rawItems, cappedItems, pct, isFull, remItems, remHelps, remBoosts,
        effHelps, normalItems, normalHelps, berries, berryEnergy, ings
      });
    };

    const active = activeRows.map(enrich);
    const bench = benchRows.map(enrich);

    const ingList = [...ingTotals.entries()]
      .map(([name, raw]) => ({ name, raw, count: Math.round(raw) }))
      .filter(x => x.count > 0)
      .sort((a, b) => b.count - a.count || b.raw - a.raw);
    const ingCounts = PKO.sanitizeCarryIngs(Object.fromEntries(ingList.map(x => [x.name, x.count])));
    const totalIngCount = ingList.reduce((a, x) => a + x.count, 0);
    const totalIngRaw = [...ingTotals.values()].reduce((a, b) => a + b, 0);

    return {
      active,
      bench,
      boosts,
      supports,
      maxBoostHelps,
      includeNormalInv: state.includeNormalInv,
      fieldPct: Math.round((set.field || 0) * 100),
      totalBerryEnergy,
      totalBerries,
      totalOverstackItems,
      totalNormalItems,
      ingList,
      ingCounts,
      totalIngCount,
      totalIngRaw
    };
  };

  // 元の備蓄パターン(baseStock)とおてブ回収食材(ingCounts)を合算した新しい備蓄オブジェクトを返す(baseStockは変更しない)
  PKO.mergeStockWithOtebu = function (baseStock, ingCounts) {
    const base = PKO.sanitizeStock ? PKO.sanitizeStock(baseStock) : {};
    const add = PKO.sanitizeCarryIngs ? PKO.sanitizeCarryIngs(ingCounts) : {};
    const out = Object.assign({}, base);
    for (const [k, v] of Object.entries(add)) {
      if (!(v > 0)) continue;
      const prev = Math.max(0, Math.floor(Number(out[k]) || 0));
      out[k] = prev + v;
    }
    return out;
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

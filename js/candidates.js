/* 最適化の候補選び。
 * 個体の pin:"in" = 候補(選択モードでチェックが付いている)、"out" = 候補にしない。null = まだ決めていない(新しく足した個体・選択を保存する前の古いデータ)。
 * 決めていない個体は fillNewCandidates で、候補が上限(既定200匹)未満ならレベルの高い順に候補に入れ、上限なら入れない。
 * 以前の「必ず入れる(+)」は "in"、「外す(−)」は "out" と同じ値なので、そのまま引き継がれる。 */
(function (root) {
  "use strict";
  const PKO = root.PKO = root.PKO || {};

  const spOf = x => Number.isFinite(x.sp) ? x.sp : null;
  // SP降順 → SP不明はその後ろでレベル降順 → 同じなら更新が新しい順(パパさんツール用の書き出しで使う)
  PKO.compareBySp = function (a, b) {
    const sa = spOf(a), sb = spOf(b);
    if (sa !== null && sb !== null) { if (sa !== sb) return sb - sa; }
    else if (sa !== null) return -1;
    else if (sb !== null) return 1;
    else if (a.lv !== b.lv) return b.lv - a.lv;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  };
  // レベル順:レベル降順 → 同じレベルはSP降順(SP不明は後ろ)→ それも同じなら更新が新しい順
  PKO.compareByLevel = function (a, b) {
    if (a.lv !== b.lv) return b.lv - a.lv;
    const sa = spOf(a), sb = spOf(b);
    if (sa !== null && sb !== null) { if (sa !== sb) return sb - sa; }
    else if (sa !== null) return -1;
    else if (sb !== null) return 1;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  };
  const lim = limit => Math.max(1, Math.floor(Number(limit) || 200));
  const inCount = box => box.filter(x => x.pin === "in").length;

  // 候補:チェックの付いた個体(レベル順)。まだ決めていない個体があれば、空きの分だけレベル順に足す(fillNewCandidates と同じ結果)
  PKO.selectCandidates = function (box, limit) {
    limit = lim(limit);
    const chosen = box.filter(x => x.pin === "in").sort(PKO.compareByLevel);
    const undecided = box.filter(x => x.pin !== "in" && x.pin !== "out").sort(PKO.compareByLevel);
    return chosen.concat(undecided.slice(0, Math.max(0, limit - chosen.length))).slice(0, limit);
  };

  // まだ決めていない個体を決める:候補が上限未満ならレベルの高い順に入れ、上限に達したら入れない。返り値 { added, left(入れなかった数), trimmed }
  // 上限を下げたなどで候補が上限を超えていたら、レベルの低い個体から候補を外す(画面のチェックと中身を合わせる)
  PKO.fillNewCandidates = function (box, limit) {
    limit = lim(limit);
    const chosen = box.filter(x => x.pin === "in").sort(PKO.compareByLevel);
    for (const e of chosen.slice(limit)) e.pin = "out";
    let n = inCount(box), added = 0, left = 0;
    for (const e of box.filter(x => x.pin !== "in" && x.pin !== "out").sort(PKO.compareByLevel)) {
      if (n < limit) { e.pin = "in"; n++; added++; } else { e.pin = "out"; left++; }
    }
    return { added, left, trimmed: Math.max(0, chosen.length - limit) };
  };

  // 選択モードで1匹をタップ:候補なら外す、候補でなければ入れる。上限に達していたら入れない(refused)
  PKO.toggleCandidate = function (box, id, limit) {
    limit = lim(limit);
    const e = box.find(x => x.id === id);
    if (!e) return { on: false, refused: false };
    if (e.pin === "in") { e.pin = "out"; return { on: false, refused: false }; }
    if (inCount(box) >= limit) return { on: false, refused: true };
    e.pin = "in";
    return { on: true, refused: false };
  };
  // まとめて:ids の個体を候補に入れる(on=true。レベルの高い順に、上限まで)/外す(on=false)。返り値 { changed, refused(上限で入れられなかった数) }
  PKO.setCandidates = function (box, ids, on, limit) {
    limit = lim(limit);
    const set = new Set(ids);
    const list = box.filter(x => set.has(x.id)).sort(PKO.compareByLevel);
    let changed = 0, refused = 0;
    for (const e of list) {
      if (!on) { if (e.pin !== "out") { e.pin = "out"; changed++; } continue; }
      if (e.pin === "in") continue;
      if (inCount(box) >= limit) { refused++; continue; }
      e.pin = "in"; changed++;
    }
    return { changed, refused };
  };
  // 自動で選び直す:全員の選択を消して、並び順(cmp)の上から上限まで候補にする
  PKO.autoSelectCandidates = function (box, limit, cmp) {
    limit = lim(limit);
    box.slice().sort(cmp || PKO.compareByLevel).forEach((e, i) => { e.pin = i < limit ? "in" : "out"; });
    return Math.min(limit, box.length);
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

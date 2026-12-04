// BOX のデータまわり: 個体の形・絞り込み・並べ替え。画面は持たない(ほかの BOX 部品がこれを使う)
// 個体の形(アプリごとに足してよい。ここで使うのは下のものだけ):
//   { id, name: 種族名, nickname, level, shiny, fav: ['yellow', ...], ing: [食材×3], sub: [サブスキル×5], nature, skillLv, added: 追加した順の数 }
'use strict';

YK.BoxModel = (() => {
  // 表示名(ニックネームがなければ種族名)
  const label = (it) => it.nickname || it.name;

  // ---------- 絞り込み ----------
  const emptyFilter = () => ({
    text: '',              // 名前・ニックネームに含む文字
    types: [],             // タイプ(どれか)
    ing: '',               // 食材(1つ)
    ingUnlocked: false,    // 食材は開いた枠だけを見る
    skills: [],            // メインスキル(どれか)
    subs: [],              // サブスキル
    subAnd: false,         // サブスキルをすべて持つ(false ならどれか)
    subUnlocked: false,    // サブスキルは開いた枠だけを見る
    shiny: false,          // 色違いだけ
    favs: [],              // お気に入りの色(どれか)
  });
  const isEmptyFilter = (f) => !f.text && !f.types.length && !f.ing && !f.skills.length && !f.subs.length && !f.shiny && !f.favs.length;

  const kata = (s) => String(s).replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60)).toLowerCase();

  function filter(items, f) {
    if (isEmptyFilter(f)) return items.slice();
    const q = kata(f.text.trim());
    return items.filter((it) => {
      if (q && !kata(it.name).includes(q) && !kata(it.nickname || '').includes(q)) return false;
      if (f.types.length && !f.types.includes(YK.Dex.typeOf(it.name))) return false;
      if (f.ing) {
        const ings = f.ingUnlocked ? it.ing.slice(0, YK.Dex.ingUnlocked(it.level)) : it.ing;
        if (!ings.includes(f.ing)) return false;
      }
      if (f.skills.length && !f.skills.includes(YK.Dex.skillOf(it.name))) return false;
      if (f.subs.length) {
        const subs = f.subUnlocked ? it.sub.filter((_, i) => it.level >= YK.Dex.subLevels[i]) : it.sub;
        const ok = f.subAnd ? f.subs.every((s) => subs.includes(s)) : f.subs.some((s) => subs.includes(s));
        if (!ok) return false;
      }
      if (f.shiny && !it.shiny) return false;
      if (f.favs.length && !f.favs.some((c) => (it.fav || []).includes(c))) return false;
      return true;
    });
  }

  // ---------- 並べ替え ----------
  // 並べ方の一覧。value は保存用、label は画面用、param があれば下に設定の帯を出す
  const SORTS = [
    { value: 'level', label: 'レベル' },
    { value: 'name', label: '名前' },
    { value: 'dex', label: '図鑑番号' },
    { value: 'type', label: 'タイプ' },
    { value: 'ing', label: '食材', param: 'ing' },
    { value: 'added', label: '追加順' },
  ];
  const dexNo = (it) => (YK.Dex.get(it.name) || {}).no ?? 9999;
  // 開いた枠にある、選んだ食材の数
  const ingCount = (it, ing) => it.ing.slice(0, YK.Dex.ingUnlocked(it.level)).filter((x) => x === ing).length;
  const collator = new Intl.Collator('ja');

  // 大きいほど前(降順が基本)。同じなら レベル → 図鑑番号 → 追加順
  function sort(items, { sort: key = 'level', desc = true, ing = '' } = {}) {
    const keyOf = {
      level: (a, b) => a.level - b.level,
      name: (a, b) => collator.compare(label(b), label(a)), // 名前は「あ」が前に来るのを降順とみなす
      dex: (a, b) => dexNo(b) - dexNo(a),                   // 図鑑番号も小さいほうを降順で前に
      type: (a, b) => YK.Dex.typeOrder(YK.Dex.typeOf(b.name)) - YK.Dex.typeOrder(YK.Dex.typeOf(a.name)),
      ing: (a, b) => ingCount(a, ing) - ingCount(b, ing),
      added: (a, b) => a.added - b.added,
    }[key] || (() => 0);
    const tie = (a, b) => (a.level - b.level) || (dexNo(b) - dexNo(a)) || (a.added - b.added);
    const out = items.slice().sort((a, b) => keyOf(b, a) || tie(b, a));
    return desc ? out : out.reverse();
  }

  // 新しい番号(いまある最大 + 1)
  const nextId = (items) => items.reduce((m, it) => Math.max(m, it.id), 0) + 1;
  const nextAdded = (items) => items.reduce((m, it) => Math.max(m, it.added || 0), 0) + 1;

  // 種族に合わせた初期値の個体
  function blank(name, items = []) {
    const ing = YK.Dex.ingsOf(name).length ? YK.Dex.ingsOf(name) : ['', '', ''];
    return { id: nextId(items), name, nickname: '', level: 10, shiny: false, fav: [], ing: [ing[0], ing[0], ing[0]], sub: ['', '', '', '', ''], nature: '', skillLv: 1, added: nextAdded(items) };
  }

  return { label, emptyFilter, isEmptyFilter, filter, SORTS, sort, ingCount, nextId, nextAdded, blank };
})();

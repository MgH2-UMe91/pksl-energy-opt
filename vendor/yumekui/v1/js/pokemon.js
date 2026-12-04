// ポケモンまわりの小さな部品: 色の四角アイコン・タイプのボタン・食材アイコン・サブスキルの札・お気に入りの星・ポケモンを選ぶダイアログ
// js/pokemon-icon.js・data/pokemon.js(POKEMON)・data/pokeicons.js(POKE_ICONS)・data/icons.js(INGREDIENT_ICONS)・data/dict.js・data/skills.js を先に読み込む
// CSS は css/pokemon.css
'use strict';

// ---------- データの引き方 ----------
YK.Dex = (() => {
  const byName = new Map(POKEMON.map((p) => [p.name, p]));
  const typeLabel = Object.fromEntries(POKEMON_TYPES);
  const typeOrder = Object.fromEntries(POKEMON_TYPES.map(([t], i) => [t, i]));
  return {
    list: POKEMON,
    get: (name) => byName.get(name),
    typeOf: (name) => (byName.get(name) || {}).type || '',
    typeLabel: (type) => typeLabel[type] || type,
    typeOrder: (type) => typeOrder[type] ?? 99,
    types: POKEMON_TYPES.map(([value, label]) => ({ value, label })),
    // 持てる食材(幻は myth の一覧から選ぶ)
    ingsOf: (name) => { const p = byName.get(name) || {}; return p.ing || p.myth || []; },
    isMyth: (name) => !!(byName.get(name) || {}).myth,
    skillOf: (name) => (typeof MAIN_SKILLS !== 'undefined' && MAIN_SKILLS[name]) || '',
    // 食材の枠が開くレベル(1・30・60)
    ingUnlocked: (level) => (level >= 60 ? 3 : level >= 30 ? 2 : 1),
    // サブスキルの枠が開くレベル
    subLevels: [10, 25, 50, 75, 100],
  };
})();

// ---------- 色の四角アイコン ----------
// 本体は js/pokemon-icon.js(YumekuiIcon)。BOX などはこの短い呼び方を使う
// YK.PokemonIcon.html(種族名 or 図鑑番号, 色違いか, 大きさpx, 角の丸み)
YK.PokemonIcon = {
  html: (key, shiny = false, size = 32, radius = 8) => YumekuiIcon.html(key, { shiny, size, radius }),
  has: (key) => YumekuiIcon.has(key),
};

// ---------- タイプのボタン ----------
// YK.TypeButton.html(type, { pressed, small }) / 押したときは data-type で見分ける
YK.TypeButton = {
  html: (type, { pressed = false, small = false, tag = 'button' } = {}) =>
    `<${tag} ${tag === 'button' ? 'type="button" ' : ''}class="yk-type-btn${small ? ' is-small' : ''}" data-type="${type}" aria-pressed="${pressed}">${YK.esc(YK.Dex.typeLabel(type))}${YK.icon('check', 'yk-check-badge')}</${tag}>`,
};

// ---------- 食材 ----------
// アイコン: IV Importer の自作の図形(data/icons.js の INGREDIENT_ICONS)
YK.Ingredient = {
  icon: (name) => (typeof INGREDIENT_ICONS !== 'undefined' && INGREDIENT_ICONS[name]) || `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="#cccccc"/></svg>`,
  // アイコン + 個数(「🥚4 🍅7」のような並び)。locked は開いていない枠(薄くする)
  // list: [{ name, count, locked }]
  counts: (list) => `<span class="yk-ing-counts">${list.map((x) =>
    `<span class="yk-ing-count${x.locked ? ' is-locked' : ''}" title="${YK.esc(x.name)}">${YK.Ingredient.icon(x.name)}${x.count != null ? `<b>${x.count}</b>` : ''}</span>`).join('')}</span>`,
  // 選べる四角いボタン(絞り込み)
  button: (name, pressed = false) => `<button type="button" class="yk-ing-btn" data-ing="${YK.esc(name)}" aria-pressed="${pressed}" aria-label="${YK.esc(name)}" title="${YK.esc(name)}">${YK.Ingredient.icon(name)}${YK.icon('check', 'yk-check-badge')}</button>`,
  // セレクトの選択肢(食材を4列の格子で選ぶ)
  options: (names = INGREDIENTS) => names.map((n) => ({ value: n, label: n, html: `${YK.Ingredient.icon(n)}<span class="yk-visually-hidden">${YK.esc(n)}</span>` })),
};

// ---------- サブスキルの札 ----------
// 金・青・白の色分けは IV Importer の SUBSKILL_COLORS(data/dict.js)
YK.SubSkill = {
  color: (name) => (SUBSKILL_COLORS.gold.includes(name) ? 'gold' : SUBSKILL_COLORS.blue.includes(name) ? 'blue' : SUBSKILL_COLORS.white.includes(name) ? 'white' : ''),
  // YK.SubSkill.html(name, { level: 10, locked, pressed, tag })
  html: (name, { level = null, locked = false, pressed = null, tag = 'button' } = {}) => {
    const c = name ? YK.SubSkill.color(name) : 'empty';
    const lv = level != null ? `<span class="yk-sub-lv yk-num">${level}</span>` : '';
    const pr = pressed != null ? ` aria-pressed="${pressed}"` : '';
    return `<${tag} ${tag === 'button' ? 'type="button" ' : ''}class="yk-sub is-${c}${locked ? ' is-locked' : ''}" data-sub="${YK.esc(name || '')}"${pr}>${lv}<span class="yk-sub-name">${YK.esc(name || '—')}</span>${pressed != null ? YK.icon('check', 'yk-check-badge') : ''}</${tag}>`;
  },
};

// ---------- お気に入りの星 ----------
// 10色。色の値は nitoyon/pokesleep-tool の FavoriteStar.tsx(MIT)
YK.Favorite = (() => {
  const COLORS = ['yellow', 'green', 'orange', 'blue', 'pink', 'brown', 'red', 'purple', 'lightblue', 'gray'];
  const LABELS = { yellow: '黄', green: '緑', orange: 'オレンジ', blue: '青', pink: 'ピンク', brown: '茶', red: '赤', purple: '紫', lightblue: '水色', gray: '灰' };
  const FILL = { yellow: '#f9e74a', green: '#24d76a', orange: '#fab855', blue: '#44a2fd', pink: '#fe7b96', brown: '#bd8054', red: '#ff3333', purple: '#b598f8', lightblue: '#66ccff', gray: '#a0a0a0' };
  const LINE = { yellow: '#d1c70b', green: '#16d660', orange: '#f5a300', blue: '#1789fc', pink: '#e672be', brown: '#aa6633', red: '#dd0000', purple: '#9b66f8', lightblue: '#00bbff', gray: '#888888' };
  // 5つの角の星(自分で計算した形)
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 4.4 : 10;
    pts.push(`${(12 + r * Math.cos(a)).toFixed(2)},${(12.6 + r * Math.sin(a)).toFixed(2)}`);
  }
  const P = pts.join(' ');
  const star = (color, { filled = true, size = 16 } = {}) => {
    const line = color ? LINE[color] : '#999999';
    const fill = color && filled ? FILL[color] : 'none';
    return `<svg class="yk-star" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><polygon points="${P}" fill="${fill}" stroke="${line}" stroke-width="2" stroke-linejoin="round"/></svg>`;
  };
  // 重ねた星(詳細の右上のボタン)。空なら灰色の枠だけ
  const stack = (colors) => `<span class="yk-stars">${colors.length ? colors.map((c) => star(c, { size: 20 })).join('') : star(null, { size: 20, filled: false })}</span>`;
  return { COLORS, LABELS, star, stack };
})();

// ---------- ポケモンを選ぶダイアログ ----------
// YK.PokemonSelect.open({ value: 種族名, onPick(name) })。名前で検索でき、タイプで並ぶ
YK.PokemonSelect = {
  open({ value = '', onPick, title = 'ポケモンを選ぶ' } = {}) {
    const input = YK.h('input', { type: 'search', placeholder: '名前で探す', 'aria-label': '名前で探す' });
    const search = YK.h('div', { class: 'yk-search' }, input);
    search.insertAdjacentHTML('beforeend', YK.icon('search'));
    const grid = YK.h('div', { class: 'yk-poke-grid' });
    const body = YK.h('div', {}, search, grid);
    const kata = (s) => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
    const draw = () => {
      const q = kata(input.value.trim());
      const list = YK.Dex.list.filter((p) => !q || kata(p.name).includes(q));
      grid.innerHTML = list.map((p) => `<button type="button" class="yk-poke-cell${p.name === value ? ' is-current' : ''}" data-name="${YK.esc(p.name)}">${YK.PokemonIcon.html(p.name, false, 32)}<span>${YK.esc(p.name)}</span></button>`).join('')
        || '<p class="yk-empty">見つかりません</p>';
    };
    input.addEventListener('input', draw);
    grid.addEventListener('click', (e) => { const b = e.target.closest('[data-name]'); if (b) { d.close(); onPick && onPick(b.dataset.name); } });
    draw();
    const d = YK.Dialog.open({ title, body, className: 'yk-poke-select', actions: [{ label: '閉じる', value: null }] });
    const cur = grid.querySelector('.is-current');
    if (cur) cur.scrollIntoView({ block: 'center' });
    return d;
  },
};

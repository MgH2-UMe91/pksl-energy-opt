// 色の四角アイコン。図鑑番号(か種族名)と色違いかを渡すと、アイコンの HTML を返す
// これだけで動く(core.js も CSS も要らない)。先に data/pokeicons.js と data/pokemon.js を読み込む
// 色と形は nitoyon/pokesleep-tool の PokemonIconData.ts(MIT)。data/pokeicons.js に写してある
//
//   YumekuiIcon.html(25)                                  // ピカチュウ
//   YumekuiIcon.html(25, { shiny: true, size: 48 })       // 色違い・48px
//   YumekuiIcon.html({ no: 37, form: 'アローラ' })          // 姿違い(種族名「ロコン(アローラ)」でも同じ)
//   YumekuiIcon.element('ピカチュウ')                       // 要素で欲しいとき
//   YumekuiIcon.has(25) / YumekuiIcon.nameOf(25)
'use strict';

const YumekuiIcon = (() => {
  // 図鑑番号 → 種族名(同じ番号の姿違いは、最初に出てくるものを基本の姿とみなす)
  let noToName = null;
  const names = () => {
    if (!noToName) {
      noToName = new Map();
      for (const p of (typeof POKEMON !== 'undefined' ? POKEMON : [])) if (!noToName.has(p.no)) noToName.set(p.no, p.name);
    }
    return noToName;
  };
  function nameOf(key) {
    if (typeof key === 'string') return key;
    if (typeof key === 'number') return names().get(key) || '';
    if (key && typeof key === 'object') {
      const base = names().get(key.no) || key.name || '';
      return key.form ? `${base}(${key.form})` : base;
    }
    return '';
  }

  function rects(name, shiny, size) {
    const d = POKE_ICONS[name];
    if (!d) return `<rect width="${size}" height="${size}" fill="#bbbbbb"/>`; // 知らない種族は灰色
    const pal = shiny ? d[1] : d[0];
    let s = '';
    for (const [x, y, w, h, r, c] of d[2]) {
      const rr = r ? ` rx="${(size * r).toFixed(1)}"` : '';
      s += `<rect x="${(size * x).toFixed(1)}" y="${(size * y).toFixed(1)}" width="${(size * w).toFixed(1)}" height="${(size * h).toFixed(1)}"${rr} fill="${pal[c]}"/>`;
    }
    return s;
  }

  const cache = new Map();
  // 枠つきの HTML。className を足せる。同じ組み合わせは作り置きを返す
  function html(key, { shiny = false, size = 32, radius = 8, className = '' } = {}) {
    const name = nameOf(key);
    const ck = `${name}|${shiny ? 1 : 0}|${size}|${radius}|${className}`;
    let v = cache.get(ck);
    if (!v) {
      const label = String(name).replace(/[&<>"]/g, '');
      v = `<span class="yk-poke-icon ${className}" title="${label}" style="display:inline-block;flex:none;overflow:hidden;line-height:0;vertical-align:middle;box-sizing:border-box;border:1px solid var(--yk-icon-line,#999);width:${size}px;height:${size}px;border-radius:${radius}px">`
        + `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="display:block" aria-hidden="true">${rects(name, shiny, size)}</svg></span>`;
      cache.set(ck, v);
    }
    return v;
  }
  // 枠なしの SVG だけ
  const svg = (key, { shiny = false, size = 32 } = {}) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">${rects(nameOf(key), shiny, size)}</svg>`;
  function element(key, opts) { const t = document.createElement('template'); t.innerHTML = html(key, opts); return t.content.firstElementChild; }
  const has = (key) => !!POKE_ICONS[nameOf(key)];

  return { html, svg, element, has, nameOf };
})();

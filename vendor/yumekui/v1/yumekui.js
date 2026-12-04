// ゆめくいの共通部品の読み込み口(v1)。アプリはこの1行だけ書けばよい
//   <script src="https://(置き場)/yumekui-assets/v1/yumekui.js" data-parts="box"></script>
//   <script> yumekuiReady.then(() => { YK.BoxView.create(...) }) </script>
// data-parts(カンマ区切りで複数可。足りないものは自動で足す):
//   icon    色の四角アイコンだけ(YumekuiIcon)。CSS なし
//   data    共通データだけ(POKEMON・NATURES・SUBSKILLS・INGREDIENTS・POKEMON_TYPES・INGREDIENT_ICONS・MAIN_SKILLS・POKE_ICONS)
//   base    色の約束・ボタン・YK の土台・記号
//   ui      base + ダイアログ・シート・メニュー・トースト・タブ・入力の部品
//   pokemon ui + data + アイコン・タイプ・食材・サブスキル・星・ポケモン選択
//   box     pokemon + BOX 一式(何も書かなければこれ)
// data-css="no" で CSS を読まない(アプリが自分で <link> するとき。読み込み直後のちらつきを避けたいときはこちら)
// 版を変えるときは v1 をまるごと写して v2 を作る。v1 の中は、アプリを壊す変更をしない
'use strict';

(() => {
  const me = document.currentScript;
  const base = me.src.replace(/[^/]*$/, ''); // このファイルのあるフォルダ(…/v1/)
  const DATA = ['data/dict.js', 'data/pokemon.js', 'data/pokeicons.js', 'data/icons.js', 'data/skills.js'];
  const SETS = {
    icon: { js: ['data/pokemon.js', 'data/pokeicons.js', 'js/pokemon-icon.js'], css: [] },
    data: { js: DATA, css: [] },
    base: { js: ['js/core.js', 'js/icons.js'], css: ['css/base.css', 'css/buttons.css'] },
    ui: { needs: ['base'], js: ['js/overlay.js', 'js/tabs.js', 'js/form.js'], css: ['css/overlay.css', 'css/tabs.css', 'css/form.css'] },
    pokemon: { needs: ['ui', 'data', 'icon'], js: ['js/pokemon.js'], css: ['css/pokemon.css'] },
    box: { needs: ['pokemon'], js: ['js/box/box-model.js', 'js/box/box-item.js', 'js/box/box-filter.js', 'js/box/box-footer.js', 'js/box/box-detail.js', 'js/box/box-view.js'], css: ['css/box.css'] },
  };
  const ORDER = ['data', 'icon', 'base', 'ui', 'pokemon', 'box']; // この順に読む(先のものを後ろが使う)

  const want = new Set();
  const add = (p) => { if (!SETS[p] || want.has(p)) return; (SETS[p].needs || []).forEach(add); want.add(p); };
  (me.dataset.parts || 'box').split(',').map((s) => s.trim()).forEach(add);

  const js = [], css = [];
  for (const p of ORDER) {
    if (!want.has(p)) continue;
    for (const f of SETS[p].js) if (!js.includes(f)) js.push(f);
    for (const f of SETS[p].css) if (!css.includes(f)) css.push(f);
  }

  if (me.dataset.css !== 'no') {
    for (const f of css) {
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = base + f;
      document.head.append(l);
    }
  }
  // async = false にすると、後から足した script も足した順に実行される
  const ready = new Promise((resolve, reject) => {
    let left = js.length;
    if (!left) resolve();
    for (const f of js) {
      const s = document.createElement('script');
      s.src = base + f; s.async = false;
      s.onload = () => { if (--left === 0) resolve(); };
      s.onerror = () => reject(new Error(`yumekui: ${f} を読み込めませんでした`));
      document.head.append(s);
    }
  });

  window.Yumekui = { version: 'v1', base, parts: [...want], files: { js, css }, ready };
  window.yumekuiReady = ready;
})();

// BOX の箱1つ(レベル・色の四角アイコン・名前・お気に入りの星・選択中の ⋮・複数選択のチェック)
// YK.BoxItem.html(個体, { selected, picked }) → HTML 文字列。押したときは親が data-id で見分ける
'use strict';

YK.BoxItem = {
  MAX_STARS: 4, // 一覧に出す星の数の上限
  html(it, { selected = false, picked = false } = {}) {
    const stars = (it.fav || []).slice(0, this.MAX_STARS).map((c) => YK.Favorite.star(c, { size: 10 })).join('');
    return `<div class="yk-box-cell${selected ? ' is-selected' : ''}${picked ? ' is-picked' : ''}" data-id="${it.id}">`
      + `<button type="button" class="yk-box-main" aria-label="${YK.esc(`Lv.${it.level} ${YK.BoxModel.label(it)}${it.shiny ? ' 色違い' : ''}`)}">`
      + `<span class="yk-box-lv"><span>Lv.</span>${it.level}</span>`
      + YK.PokemonIcon.html(it.name, it.shiny, 32)
      + `<span class="yk-box-name">${YK.esc(YK.BoxModel.label(it))}</span>`
      + '</button>'
      + (stars ? `<span class="yk-box-fav">${stars}</span>` : '')
      + `<button type="button" class="yk-box-more" aria-label="メニュー" tabindex="-1">${YK.icon('more')}</button>`
      + `<span class="yk-box-pick" aria-hidden="true">${YK.icon('check')}</span>`
      + '</div>';
  },
};

// BOX の下の帯: 絞り込み(ON/OFF)・並べ替え(メニュー)・向き(↑↓)・右端に好きなボタン
// 並べ替えに設定が要るとき(食材順の食材など)は、帯の上に設定の帯を出す
// const f = YK.BoxFooter.create({ value: { filtered, sort, desc, ing }, sorts: YK.BoxModel.SORTS, onFilter(), onChange(value), accessory: 要素 })
// f.el / f.set(value)
'use strict';

YK.BoxFooter = {
  create({ value, sorts = YK.BoxModel.SORTS, onFilter, onChange, accessory = null } = {}) {
    let v = { ...value };
    const filterBtn = YK.h('button', { type: 'button', class: 'yk-pill yk-footer-filter', 'aria-label': '絞り込み', onclick: () => onFilter && onFilter() });
    const sortBtn = YK.h('button', { type: 'button', class: 'yk-pill yk-footer-sort', 'aria-haspopup': 'menu', 'aria-label': '並べ替え' });
    const orderBtn = YK.h('button', { type: 'button', class: 'yk-pill is-round', html: YK.icon('up') });
    sortBtn.addEventListener('click', () => {
      YK.Menu.open(sortBtn, sorts.map((s) => ({ id: s.value, label: s.label, selected: s.value === v.sort })), (id) => { v.sort = id; draw(); onChange && onChange({ ...v }); });
    });
    orderBtn.addEventListener('click', () => { v.desc = !v.desc; draw(); onChange && onChange({ ...v }); });

    // 並べ替えの設定の帯(食材を選ぶ)
    const ingSel = YK.Select.create({
      options: YK.Ingredient.options(), value: v.ing, columns: 4, ariaLabel: '並べる食材',
      render: (val) => `${YK.Ingredient.icon(val)}<span>${YK.esc(val)}</span>`,
      onChange: (ing) => { v.ing = ing; onChange && onChange({ ...v }); },
    });
    const config = YK.h('div', { class: 'yk-sort-config' }, YK.h('span', { class: 'yk-sort-config-label' }, '食材'), ingSel.el, YK.h('span', { class: 'yk-sort-config-note' }, '開いた枠の数で並べる'));

    const bar = YK.h('div', { class: 'yk-box-footer-bar' }, filterBtn, sortBtn, orderBtn, accessory ? YK.h('span', { class: 'yk-box-footer-acc' }, accessory) : null);
    const el = YK.h('div', { class: 'yk-box-footer' }, config, bar);

    function draw() {
      filterBtn.innerHTML = `${YK.icon('search')}<span>${v.filtered ? 'ON' : 'OFF'}</span>`;
      filterBtn.classList.toggle('is-on', !!v.filtered);
      const s = sorts.find((x) => x.value === v.sort) || sorts[0];
      sortBtn.innerHTML = `${YK.icon('sort')}<span>${YK.esc(s.label)}</span>`;
      orderBtn.classList.toggle('is-desc', !!v.desc);
      orderBtn.setAttribute('aria-label', v.desc ? '並びの向き: 降順' : '並びの向き: 昇順');
      config.hidden = s.param !== 'ing';
      ingSel.set(v.ing);
    }
    draw();
    return { el, set(nv) { v = { ...v, ...nv }; draw(); } };
  },
};

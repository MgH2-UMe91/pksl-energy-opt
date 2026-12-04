// BOX の絞り込みダイアログ。上に検索欄、下にタブ(タイプ / 食材 / メインスキル / サブスキル)
// 変えるたびにすぐ onChange(新しい条件) を呼ぶ(閉じるボタンは押さなくてよい)
// YK.BoxFilter.open({ value: 条件, skills: [出すメインスキル], count(条件) → 表示される数, total, onChange })
'use strict';

YK.BoxFilter = {
  tabIndex: 0, // 前に開いていたタブを覚えておく
  open({ value, skills = [], count, total = 0, onChange } = {}) {
    let f = structuredClone(value);
    const emit = () => { onChange && onChange(structuredClone(f)); updateCount(); };
    const toggle = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

    // 検索欄
    const input = YK.h('input', { type: 'search', value: f.text, placeholder: '名前・ニックネーム', 'aria-label': '名前・ニックネームで探す' });
    const search = YK.h('div', { class: 'yk-search' }, input);
    search.insertAdjacentHTML('beforeend', YK.icon('search'));
    input.addEventListener('input', () => { f.text = input.value; emit(); });

    // タイプのタブ: タイプ + 色違い + お気に入り
    const typeTab = YK.h('div', { class: 'yk-filter-tab' });
    const types = YK.h('div', { class: 'yk-filter-types', html: YK.Dex.types.map((t) => YK.TypeButton.html(t.value, { pressed: f.types.includes(t.value) })).join('') });
    types.addEventListener('click', (e) => {
      const b = e.target.closest('[data-type]'); if (!b) return;
      f.types = toggle(f.types, b.dataset.type); b.setAttribute('aria-pressed', String(f.types.includes(b.dataset.type))); emit();
    });
    const shiny = YK.Checkbox.create({ label: '色違い', checked: f.shiny, onChange: (v) => { f.shiny = v; emit(); } });
    const favs = YK.h('div', { class: 'yk-filter-favs', role: 'group', 'aria-label': 'お気に入り' });
    const drawFavs = () => {
      favs.innerHTML = YK.Favorite.COLORS.map((c) => `<button type="button" class="yk-fav-btn" data-color="${c}" aria-pressed="${f.favs.includes(c)}" aria-label="${YK.Favorite.LABELS[c]}">${YK.Favorite.star(c, { size: 22, filled: f.favs.includes(c) })}</button>`).join('');
    };
    favs.addEventListener('click', (e) => { const b = e.target.closest('[data-color]'); if (!b) return; f.favs = toggle(f.favs, b.dataset.color); drawFavs(); emit(); });
    drawFavs();
    typeTab.append(types, YK.h('h4', {}, 'そのほか'), shiny.el, YK.h('div', { class: 'yk-filter-label' }, 'お気に入り(どれか)'), favs);

    // 食材のタブ
    const ingTab = YK.h('div', { class: 'yk-filter-tab' });
    const ings = YK.h('div', { class: 'yk-filter-ings' });
    const drawIngs = () => { ings.innerHTML = INGREDIENTS.map((n) => YK.Ingredient.button(n, f.ing === n)).join(''); };
    ings.addEventListener('click', (e) => { const b = e.target.closest('[data-ing]'); if (!b) return; f.ing = f.ing === b.dataset.ing ? '' : b.dataset.ing; drawIngs(); emit(); });
    drawIngs();
    const ingUnlocked = YK.Switch.create({ label: '開いた枠だけ', checked: f.ingUnlocked, labelFirst: true, onChange: (v) => { f.ingUnlocked = v; emit(); } });
    ingTab.append(ings, YK.h('div', { class: 'yk-filter-row' }, ingUnlocked.el));

    // メインスキルのタブ
    const skillTab = YK.h('div', { class: 'yk-filter-tab yk-filter-skills' });
    skillTab.innerHTML = skills.map((s) => `<button type="button" class="yk-chip" data-skill="${YK.esc(s)}" aria-pressed="${f.skills.includes(s)}">${YK.esc(s)}</button>`).join('') || '<p class="yk-empty">スキルがありません</p>';
    skillTab.addEventListener('click', (e) => { const b = e.target.closest('[data-skill]'); if (!b) return; f.skills = toggle(f.skills, b.dataset.skill); b.setAttribute('aria-pressed', String(f.skills.includes(b.dataset.skill))); emit(); });

    // サブスキルのタブ
    const subTab = YK.h('div', { class: 'yk-filter-tab' });
    const subs = YK.h('div', { class: 'yk-filter-subs', html: SUBSKILLS.map((s) => YK.SubSkill.html(s, { pressed: f.subs.includes(s) })).join('') });
    subs.addEventListener('click', (e) => { const b = e.target.closest('[data-sub]'); if (!b) return; f.subs = toggle(f.subs, b.dataset.sub); b.setAttribute('aria-pressed', String(f.subs.includes(b.dataset.sub))); emit(); });
    const subUnlocked = YK.Switch.create({ label: '開いた枠だけ', checked: f.subUnlocked, labelFirst: true, small: true, onChange: (v) => { f.subUnlocked = v; emit(); } });
    const subAnd = YK.Switch.create({ label: 'すべて持つ(AND)', checked: f.subAnd, labelFirst: true, small: true, onChange: (v) => { f.subAnd = v; emit(); } });
    subTab.append(subs, YK.h('div', { class: 'yk-filter-row' }, subUnlocked.el), YK.h('div', { class: 'yk-filter-row' }, subAnd.el));

    const tabs = YK.Tabs.create({ labels: ['タイプ', '食材', 'メインスキル', 'サブスキル'], panels: [typeTab, ingTab, skillTab, subTab], index: this.tabIndex, variant: 'compact', onChange: (i) => { this.tabIndex = i; } });
    const countEl = YK.h('p', { class: 'yk-filter-count', 'aria-live': 'polite' });
    const updateCount = () => { if (count) countEl.textContent = `${total}匹中 ${count(f)}匹を表示`; };
    updateCount();

    const body = YK.h('div', { class: 'yk-filter' }, search, tabs.el, countEl);
    // クリア: 条件を空にして、画面の部品も戻す(ダイアログは開いたまま)
    const reset = () => {
      f = YK.BoxModel.emptyFilter();
      input.value = '';
      body.querySelectorAll('[aria-pressed="true"]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      shiny.set(false); ingUnlocked.set(false); subUnlocked.set(false); subAnd.set(false);
      drawFavs(); drawIngs();
      emit();
    };
    const d = YK.Dialog.open({
      body, className: 'yk-filter-dialog',
      actions: [{ label: 'クリア', onClick: reset }, { label: '閉じる', value: null }],
    });
    d.el.setAttribute('aria-label', '絞り込み');
    return d;
  },
};

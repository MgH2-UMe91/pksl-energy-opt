// 個体の詳細・編集。下から出るシートの中に出す
// 編集: 変えるたびにすぐ onChange(個体) を呼ぶ。下の ‹ › と、横に払う操作で前後の個体へ移る
// 追加: 下の ✕ / ✓ で取りやめ・追加。✓ で onAdd(個体)
// YK.BoxDetail.open({ mode: 'edit', getItem(id), ids: [並び順の番号], id, onChange, onMove(id), onClose })
// YK.BoxDetail.open({ mode: 'add', item: 新しい個体, onAdd, onClose })
// YK.BoxDetail.editor(個体, onChange) は編集欄だけを作る(シートに入れずに使うとき)
'use strict';

YK.BoxDetail = (() => {
  const MAX_LEVEL = 65;
  const MAX_SKILL_LV = 8;

  // ---------- 編集欄 ----------
  function editor(item, onChange, { maxLevel = MAX_LEVEL } = {}) {
    let it = structuredClone(item);
    let io = null; // 小さな札を出すための見張り(描き直すたびに付け替える)
    const art = YK.h('article', { class: 'yk-detail' });
    const set = (patch) => { it = { ...it, ...patch }; draw(); onChange && onChange(structuredClone(it)); };

    function draw() {
      const type = YK.Dex.typeOf(it.name);
      const skill = YK.Dex.skillOf(it.name);
      if (io) io.disconnect();
      art.replaceChildren();

      // スクロールしたときに左上に残る小さな札
      const summary = YK.h('div', { class: 'yk-detail-summary', 'aria-hidden': 'true', html:
        `<div class="yk-detail-summary-card">${YK.PokemonIcon.html(it.name, it.shiny, 32)}<span class="yk-box-lv"><span>Lv.</span>${it.level}</span><b>${YK.esc(YK.BoxModel.label(it))}</b></div>` });

      // 右上: 色違い・お気に入り
      const shiny = YK.ToggleButton.create({ html: YK.icon('shiny'), label: '色違い', pressed: it.shiny, className: 'is-shiny', onChange: (v) => set({ shiny: v }) });
      const favBtn = YK.h('button', { type: 'button', class: 'yk-detail-fav', 'aria-label': 'お気に入り', html: YK.Favorite.stack(it.fav || []) });
      favBtn.addEventListener('click', () => openFavorites(favBtn, it.fav || [], (fav) => set({ fav })));
      const control = YK.h('header', { class: 'yk-detail-control' }, shiny.el, favBtn);

      // 左上: タイプとメインスキル
      const info = YK.h('div', { class: 'yk-detail-info', html: `${type ? YK.TypeButton.html(type, { small: true, tag: 'span' }) : ''}<span class="yk-detail-skill">${YK.esc(skill)}</span>` });

      // まんなか: 大きなアイコン(押すと色違いを切り替え)・種族・ニックネーム
      const icon = YK.h('button', { type: 'button', class: 'yk-detail-icon', 'aria-label': '色違いを切り替え', html: YK.PokemonIcon.html(it.name, it.shiny, 80, 12), onclick: () => set({ shiny: !it.shiny }) });
      const species = YK.h('button', { type: 'button', class: 'yk-detail-species', html: `${YK.esc(it.name)}${YK.icon('down')}` });
      species.addEventListener('click', () => YK.PokemonSelect.open({ value: it.name, onPick: (name) => {
        if (name === it.name) return;
        const ing = YK.Dex.ingsOf(name).length ? YK.Dex.ingsOf(name) : ['', '', ''];
        set({ name, ing: [ing[0], ing[0], ing[0]] });
      } }));
      const nick = YK.h('input', { type: 'text', class: 'yk-text yk-detail-nick', value: it.nickname, placeholder: it.name, 'aria-label': 'ニックネーム', maxlength: '12' });
      nick.addEventListener('change', () => set({ nickname: nick.value.trim() }));
      nick.addEventListener('keydown', (e) => { if (e.key === 'Enter') nick.blur(); });

      // レベル
      const level = YK.NumericSlider.create({ min: 1, max: maxLevel, value: it.level, onChange: (v) => set({ level: v }) });

      // 食材(開いていない枠は薄く)
      const unlocked = YK.Dex.ingUnlocked(it.level);
      const ingRow = YK.h('div', { class: 'yk-detail-ings' });
      [1, 30, 60].forEach((lv, i) => {
        const pool = YK.Dex.isMyth(it.name) ? YK.Dex.ingsOf(it.name) : YK.Dex.ingsOf(it.name).slice(0, i + 1);
        const opts = YK.Ingredient.options([...new Set(pool.filter(Boolean))]);
        const sel = YK.Select.create({
          options: opts, value: it.ing[i], ariaLabel: `Lv.${lv}の食材`,
          render: (v) => `${YK.Ingredient.icon(v)}<span class="yk-detail-ing-name">${YK.esc(v || '—')}</span>`,
          onChange: (v) => { const ing = it.ing.slice(); ing[i] = v; set({ ing }); },
        });
        ingRow.append(YK.h('div', { class: `yk-detail-ing${i >= unlocked ? ' is-locked' : ''}` }, YK.h('span', { class: 'yk-detail-slot yk-num' }, `Lv.${lv}`), sel.el));
      });

      // サブスキル(押すと一覧から選ぶ)
      const subRow = YK.h('div', { class: 'yk-detail-subs', html: it.sub.map((s, i) => YK.SubSkill.html(s, { level: YK.Dex.subLevels[i], locked: it.level < YK.Dex.subLevels[i] })).join('') });
      [...subRow.children].forEach((b, i) => b.addEventListener('click', () => {
        const opts = [{ id: '', label: 'なし' }, ...SUBSKILLS.map((s) => ({ id: s, html: YK.SubSkill.html(s, { tag: 'span' }), selected: s === it.sub[i] }))];
        YK.Menu.open(b, opts, (v) => { const sub = it.sub.slice(); sub[i] = v; set({ sub }); }, { columns: 2, className: 'yk-sub-menu' });
      }));

      // 性格・スキルレベル
      const nature = YK.Select.create({ options: [{ value: '', label: '—' }, ...NATURES.map((n) => ({ value: n, label: n }))], value: it.nature, columns: 3, ariaLabel: '性格', onChange: (v) => set({ nature: v }) });
      const skillLv = YK.NumericInput.create({ min: 1, max: MAX_SKILL_LV, value: it.skillLv || 1, width: '1.6em', ariaLabel: 'スキルレベル', onChange: (v) => set({ skillLv: v }) });

      const row = (label, ...ctrl) => YK.h('div', { class: `yk-detail-row${ctrl[0] === ingRow || ctrl[0] === subRow ? ' is-stack' : ''}` }, YK.h('span', { class: 'yk-detail-label' }, label), YK.h('div', { class: 'yk-detail-ctrl' }, ...ctrl));
      art.append(
        summary, control, info,
        YK.h('div', { class: 'yk-detail-head' }, icon, species, nick),
        row('レベル', level.el),
        row('食材', ingRow), // 下の2つは見出しを上に置いて幅を広く使う
        row('サブスキル', subRow),
        row('性格', nature.el),
        row('スキルLv', skillLv.el, YK.h('span', { class: 'yk-detail-skill-name' }, skill)),
      );
      // ニックネームが上に隠れたら小さな札を出す
      setTimeout(() => {
        const root = art.closest('.yk-sheet-content');
        if (!root) return;
        io = new IntersectionObserver(([e]) => summary.classList.toggle('is-visible', !e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0) + 40), { root, threshold: 0 });
        io.observe(nick);
      }, 0);
    }
    draw();
    return { el: art, get item() { return structuredClone(it); } };
  }

  // お気に入りの色を選ぶ浮き箱(何色でも付けられる)
  function openFavorites(anchor, fav, onChange) {
    let cur = fav.slice();
    const box = YK.h('div', { class: 'yk-fav-picker', role: 'group', 'aria-label': 'お気に入りの色' });
    const draw = () => {
      box.innerHTML = YK.Favorite.COLORS.map((c) => `<button type="button" class="yk-fav-btn" data-color="${c}" aria-pressed="${cur.includes(c)}" aria-label="${YK.Favorite.LABELS[c]}">${YK.Favorite.star(c, { size: 26, filled: cur.includes(c) })}</button>`).join('');
    };
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-color]'); if (!b) return;
      const c = b.dataset.color;
      cur = cur.includes(c) ? cur.filter((x) => x !== c) : YK.Favorite.COLORS.filter((x) => x === c || cur.includes(x));
      draw(); onChange(cur.slice());
    });
    draw();
    YK.Menu.popover(anchor, box, { align: 'right' });
  }

  // ---------- シートに入れて開く ----------
  function open(opts) {
    const { mode = 'edit', onClose } = opts;
    const isEdit = mode === 'edit';
    let id = opts.id;
    let ed = null;
    const host = YK.h('div', { class: 'yk-detail-host' });

    const prev = YK.h('button', { type: 'button', class: 'yk-icon-btn', 'aria-label': '前の個体', html: YK.icon('left') });
    const next = YK.h('button', { type: 'button', class: 'yk-icon-btn', 'aria-label': '次の個体', html: YK.icon('right') });
    const close = YK.h('button', { type: 'button', class: `yk-icon-btn${isEdit ? '' : ' is-cancel'}`, 'aria-label': isEdit ? '閉じる' : 'やめる', html: YK.icon('close') });
    const ok = YK.h('button', { type: 'button', class: 'yk-icon-btn is-ok', 'aria-label': '追加する', html: YK.icon('check') });
    const footer = isEdit ? [prev, close, next] : [close, ok];

    const ids = () => (opts.ids || []).filter((x) => opts.getItem(x));
    const show = (dir = 0) => {
      const item = isEdit ? opts.getItem(id) : (ed ? ed.item : opts.item);
      if (!item) { sheet.close(); return; }
      ed = editor(item, isEdit ? (v) => opts.onChange && opts.onChange(v) : null, opts);
      if (dir) ed.el.classList.add(dir > 0 ? 'is-from-right' : 'is-from-left');
      host.replaceChildren(ed.el);
      if (isEdit) {
        const list = ids(), i = list.indexOf(id);
        prev.disabled = i <= 0; next.disabled = i < 0 || i >= list.length - 1;
      }
    };
    const move = (d) => {
      const list = ids(), i = list.indexOf(id), nid = list[i + d];
      if (nid == null) return false;
      id = nid; show(d); sheet.content.scrollTop = 0;
      opts.onMove && opts.onMove(id);
      return true;
    };
    prev.addEventListener('click', () => move(-1));
    next.addEventListener('click', () => move(1));
    close.addEventListener('click', () => sheet.close());
    ok.addEventListener('click', () => { const v = ed.item; sheet.close(); opts.onAdd && opts.onAdd(v); });

    const sheet = YK.Sheet.open({ content: host, footer, className: 'yk-detail-sheet', label: isEdit ? '個体の詳細' : '個体を追加', onClose });
    show();

    // 横に払って前後へ(編集のときだけ)
    if (isEdit) {
      let sx = 0, sy = 0, dx = 0, mode2 = '';
      host.addEventListener('pointerdown', (e) => {
        mode2 = e.target.closest('input, .yk-range, [data-no-swipe]') ? 'none' : '';
        sx = e.clientX; sy = e.clientY; dx = 0;
      });
      host.addEventListener('pointermove', (e) => {
        if (mode2 === 'none' || (e.pointerType === 'mouse' && e.buttons === 0)) return;
        const mx = e.clientX - sx, my = e.clientY - sy;
        if (!mode2) {
          if (Math.abs(mx) > 12 && Math.abs(mx) > Math.abs(my) * 1.3) { mode2 = 'x'; host.setPointerCapture(e.pointerId); }
          else if (Math.abs(my) > 10) { mode2 = 'none'; return; } else return;
        }
        dx = mx;
        ed.el.style.transition = 'none';
        ed.el.style.transform = `translateX(${dx}px)`;
        ed.el.style.opacity = String(1 - Math.min(0.5, Math.abs(dx) / 600));
      });
      host.addEventListener('pointerup', () => {
        if (mode2 !== 'x') { mode2 = ''; return; }
        mode2 = '';
        const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
        host.addEventListener('click', eat, { capture: true, once: true });
        setTimeout(() => host.removeEventListener('click', eat, { capture: true }), 50);
        if (Math.abs(dx) > host.clientWidth * 0.22 && move(dx < 0 ? 1 : -1)) return;
        ed.el.style.transition = ''; ed.el.style.transform = ''; ed.el.style.opacity = '';
      });
      host.addEventListener('pointercancel', () => { mode2 = ''; if (ed) { ed.el.style.transform = ''; ed.el.style.opacity = ''; } });
    }

    return { close: () => sheet.close(), refresh: () => show() };
  }

  return { open, editor, MAX_LEVEL };
})();

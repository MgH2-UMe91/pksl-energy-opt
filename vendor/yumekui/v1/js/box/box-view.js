// BOX の画面一式: 箱の並び・タップのメニュー・長押しで編集・詳細シート・絞り込み・並べ替え・複数選択・追加ボタン
// const box = YK.BoxView.create(入れる要素, {
//   items,                       // 個体の配列(形は box-model.js)
//   onItemsChange(items, why),   // 増減・編集のたびに呼ぶ。why は 'edit' | 'add' | 'duplicate' | 'delete' | 'undo'
//   tap: 'menu',                 // 'menu' = タップでメニュー / 'select' = タップで選ぶだけ(⋮ か 2回目のタップでメニュー)
//   menu: [...],                 // メニューの中身を差し替える。[{ id, label, icon, danger }]。既定は編集・複製・削除
//   onMenu(id, item),            // 自前のメニュー項目を押したとき(既定の edit/duplicate/delete は中で処理する)
//   accessory,                   // 下の帯の右端に置く要素(CSV ボタンなど)
//   sortKey: 'yumekui-box-sort', // 並べ替えを覚える localStorage の名前(null で覚えない)
//   addable: true, selectable: true,
// })
// box.setItems(items) / box.items / box.startSelect() / box.endSelect()
'use strict';

YK.BoxView = {
  create(root, opts = {}) {
    const o = { tap: 'menu', addable: true, selectable: true, sortKey: 'yumekui-box-sort', ...opts };
    let items = (o.items || []).slice();
    let filter = YK.BoxModel.emptyFilter();
    let sortCfg = loadSort();
    let shown = [];              // いま並んでいる個体(絞り込み・並べ替えのあと)
    let selected = null;         // 選んでいる個体の番号
    let selecting = false;       // 複数選択のモード
    const picked = new Set();    // 複数選択で選んだ番号
    let detail = null;

    function loadSort() {
      const def = { sort: 'level', desc: true, ing: INGREDIENTS[0] };
      if (!o.sortKey) return def;
      try { return { ...def, ...JSON.parse(localStorage.getItem(o.sortKey) || '{}') }; } catch (e) { return def; }
    }
    function saveSort() { if (o.sortKey) try { localStorage.setItem(o.sortKey, JSON.stringify(sortCfg)); } catch (e) { /* 覚えられなくても動く */ } }

    // ---------- 組み立て ----------
    const selBar = YK.h('div', { class: 'yk-box-selbar', hidden: true });
    const grid = YK.h('div', { class: 'yk-box-grid', role: 'list' });
    const empty = YK.h('p', { class: 'yk-empty', hidden: true });
    const fab = YK.h('button', { type: 'button', class: 'yk-fab yk-box-fab', 'aria-label': '追加', html: YK.icon('plus'), hidden: !o.addable });
    const selectBtn = YK.h('button', { type: 'button', class: 'yk-pill yk-box-select-btn', html: `${YK.icon('select')}<span>選択</span>`, hidden: !o.selectable });
    const acc = YK.h('span', { class: 'yk-box-acc' }, selectBtn, o.accessory || null);
    const footer = YK.BoxFooter.create({
      value: { filtered: false, ...sortCfg }, accessory: acc,
      onFilter: openFilter,
      onChange: (v) => { sortCfg = { sort: v.sort, desc: v.desc, ing: v.ing }; saveSort(); render(); },
    });
    const bottom = YK.h('div', { class: 'yk-box-bottom' }, fab, footer.el);
    root.classList.add('yk-box');
    root.append(selBar, grid, empty, bottom);

    // ---------- 描く ----------
    function render() {
      shown = YK.BoxModel.sort(YK.BoxModel.filter(items, filter), sortCfg);
      grid.innerHTML = shown.map((it) => YK.BoxItem.html(it, { selected: it.id === selected, picked: picked.has(it.id) })).join('');
      grid.querySelectorAll('.yk-box-cell').forEach((c) => c.setAttribute('role', 'listitem'));
      empty.hidden = shown.length > 0;
      empty.textContent = items.length === 0 ? 'BOX は空です。右下の + から追加できます' : '条件に合う個体がいません';
      footer.set({ filtered: !YK.BoxModel.isEmptyFilter(filter) });
      drawSelBar();
    }
    const cellOf = (id) => grid.querySelector(`.yk-box-cell[data-id="${id}"]`);
    const itemOf = (id) => items.find((x) => x.id === id);
    function select(id) {
      if (selected != null) cellOf(selected)?.classList.remove('is-selected');
      selected = id;
      if (id != null) cellOf(id)?.classList.add('is-selected');
    }
    function changed(why) { o.onItemsChange && o.onItemsChange(items.slice(), why); }

    // ---------- 押したとき ----------
    grid.addEventListener('click', (e) => {
      const cell = e.target.closest('.yk-box-cell'); if (!cell) return;
      const id = +cell.dataset.id;
      if (selecting) { togglePick(id); return; }
      if (e.target.closest('.yk-box-more')) { openMenu(id, cell); return; }
      const again = selected === id;
      select(id);
      if (o.tap === 'menu' || again) openMenu(id, cell);
    });
    // 長押しで詳細(複数選択のときは選び始める)
    YK.longPress(grid, 500, (cell) => {
      const id = +cell.dataset.id;
      if (selecting) return;
      select(id); openDetail(id);
    }, '.yk-box-cell');
    grid.addEventListener('keydown', (e) => {
      // 矢印キーで箱を移る
      const cell = e.target.closest('.yk-box-cell'); if (!cell) return;
      const cells = [...grid.children], i = cells.indexOf(cell);
      const cols = Math.max(1, Math.round(grid.clientWidth / cell.offsetWidth));
      const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
      if (d && cells[i + d]) { e.preventDefault(); cells[i + d].querySelector('.yk-box-main').focus(); }
    });

    const MENU = [
      { id: 'edit', label: '編集', icon: 'edit' },
      { id: 'duplicate', label: '複製', icon: 'copy' },
      { id: 'delete', label: '削除', icon: 'remove', danger: true },
    ];
    function openMenu(id, cell) {
      const it = itemOf(id); if (!it) return;
      YK.Menu.open(cell.querySelector('.yk-box-main'), o.menu || MENU, (mid) => {
        if (mid === 'edit') openDetail(id);
        else if (mid === 'duplicate') duplicate([id]);
        else if (mid === 'delete') remove([id]);
        else if (o.onMenu) o.onMenu(mid, structuredClone(it));
      });
    }

    // ---------- 詳細・追加 ----------
    function openDetail(id) {
      detail = YK.BoxDetail.open({
        mode: 'edit', id, ids: shown.map((x) => x.id), getItem: (x) => { const it = itemOf(x); return it && structuredClone(it); },
        onChange: (v) => { items = items.map((x) => (x.id === v.id ? v : x)); render(); changed('edit'); },
        onMove: (nid) => { select(nid); cellOf(nid)?.scrollIntoView({ block: 'nearest' }); },
        onClose: () => { detail = null; cellOf(selected)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); },
      });
    }
    fab.addEventListener('click', () => {
      YK.PokemonSelect.open({ title: '追加するポケモン', onPick: (name) => {
        YK.BoxDetail.open({ mode: 'add', item: YK.BoxModel.blank(name, items), onAdd: (v) => {
          v.id = YK.BoxModel.nextId(items); v.added = YK.BoxModel.nextAdded(items);
          items.push(v); selected = v.id; render(); changed('add');
          cellOf(v.id)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
          YK.Toast.show(`${YK.BoxModel.label(v)} を追加しました`);
        } });
      } });
    });

    // ---------- 複製・削除(元に戻せる) ----------
    function duplicate(ids) {
      let nid = YK.BoxModel.nextId(items), na = YK.BoxModel.nextAdded(items);
      const copies = ids.map(itemOf).filter(Boolean).map((it) => ({ ...structuredClone(it), id: nid++, added: na++ }));
      items.push(...copies); render(); changed('duplicate');
      YK.Toast.show(`${copies.length}匹を複製しました`);
    }
    function remove(ids) {
      const before = items.slice();
      items = items.filter((x) => !ids.includes(x.id));
      if (ids.includes(selected)) selected = null;
      ids.forEach((x) => picked.delete(x));
      render(); changed('delete');
      YK.Toast.show(`${before.length - items.length}匹を削除しました`, { action: '元に戻す', ms: 5000, onAction: () => { items = before; render(); changed('undo'); } });
    }

    // ---------- 絞り込み ----------
    function openFilter() {
      const skills = [...new Set(items.map((x) => YK.Dex.skillOf(x.name)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));
      YK.BoxFilter.open({
        value: filter, skills, total: items.length,
        count: (f) => YK.BoxModel.filter(items, f).length,
        onChange: (f) => { filter = f; render(); },
      });
    }

    // ---------- 複数選択 ----------
    function startSelect() { selecting = true; picked.clear(); select(null); root.classList.add('is-selecting'); render(); }
    function endSelect() { selecting = false; picked.clear(); root.classList.remove('is-selecting'); render(); }
    function togglePick(id) {
      if (picked.has(id)) picked.delete(id); else picked.add(id);
      cellOf(id)?.classList.toggle('is-picked', picked.has(id));
      drawSelBar();
    }
    function drawSelBar() {
      selBar.hidden = !selecting;
      fab.hidden = selecting || !o.addable;
      if (!selecting) return;
      const n = picked.size;
      selBar.innerHTML = '';
      const all = shown.length > 0 && shown.every((x) => picked.has(x.id));
      selBar.append(
        YK.h('button', { type: 'button', class: 'yk-icon-btn', 'aria-label': '選択をやめる', html: YK.icon('close'), onclick: endSelect }),
        YK.h('span', { class: 'yk-box-selcount' }, `${n}匹を選択中`),
        YK.h('button', { type: 'button', class: 'yk-btn', onclick: () => { if (all) picked.clear(); else shown.forEach((x) => picked.add(x.id)); render(); } }, all ? '全解除' : '全選択'),
        YK.h('button', { type: 'button', class: 'yk-icon-btn', 'aria-label': '複製', disabled: !n || null, html: YK.icon('copy'), onclick: () => { duplicate([...picked]); endSelect(); } }),
        YK.h('button', { type: 'button', class: 'yk-icon-btn is-danger', 'aria-label': '削除', disabled: !n || null, html: YK.icon('remove'), onclick: async () => {
          if (!(await YK.Dialog.confirm({ title: `${n}匹を削除しますか?`, message: 'あとから「元に戻す」で戻せます。', ok: '削除', danger: true }))) return;
          const ids = [...picked]; endSelect(); remove(ids);
        } }),
      );
    }
    selectBtn.addEventListener('click', () => (selecting ? endSelect() : startSelect()));

    render();
    return {
      get items() { return items.slice(); },
      setItems(v) { items = v.slice(); if (!items.some((x) => x.id === selected)) selected = null; render(); },
      startSelect, endSelect, render,
      get filter() { return structuredClone(filter); },
      setFilter(f) { filter = { ...YK.BoxModel.emptyFilter(), ...f }; render(); },
    };
  },
};

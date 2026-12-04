// タブ。見出しの下線が動き、中身は横に払っても切り替わる
// const t = YK.Tabs.create({ labels: ['タイプ', '食材'], panels: [要素, 要素], index: 0, swipe: true, onChange(i) })
// t.el(全体) / t.header(見出しだけ) / t.setIndex(i) / t.index
// panels を渡さなければ見出しだけのタブになる(上のアプリ切り替えなど)
'use strict';

YK.Tabs = (() => {
  function create({ labels, panels = null, index = 0, swipe = true, onChange, variant = '', className = '' } = {}) {
    const header = YK.h('div', { class: `yk-tabs ${variant ? `is-${variant}` : ''}`, role: 'tablist' });
    const ink = YK.h('span', { class: 'yk-tabs-ink' });
    const btns = labels.map((label, i) => YK.h('button', {
      type: 'button', role: 'tab', class: 'yk-tab', 'aria-selected': String(i === index),
      onclick: () => setIndex(i, true),
    }, label));
    header.append(...btns, ink);

    const el = YK.h('div', { class: `yk-tabs-box ${className}` }, header);
    let view = null, track = null;
    if (panels) {
      track = YK.h('div', { class: 'yk-tabs-track' }, panels.map((p) => YK.h('div', { class: 'yk-tabs-panel', role: 'tabpanel' }, p)));
      view = YK.h('div', { class: 'yk-tabs-view' }, track);
      el.append(view);
    }

    let cur = index;
    const moveInk = () => {
      const b = btns[cur];
      if (!b || !b.offsetWidth) return;
      ink.style.width = `${b.offsetWidth}px`;
      ink.style.transform = `translateX(${b.offsetLeft}px)`;
      // 見出しが横にはみ出していたら、選んだものが見える位置まで動かす
      const left = b.offsetLeft - header.clientWidth / 2 + b.offsetWidth / 2;
      header.scrollTo({ left, behavior: 'smooth' });
    };
    const fitHeight = () => {
      if (!view) return;
      const p = track.children[cur];
      view.style.height = `${p.firstElementChild ? p.offsetHeight : 0}px`;
    };
    function setIndex(i, user = false) {
      i = YK.clamp(0, i, labels.length - 1);
      const changed = i !== cur;
      cur = i;
      btns.forEach((b, j) => b.setAttribute('aria-selected', String(j === i)));
      if (track) {
        track.style.transition = '';
        track.style.transform = `translateX(${-100 * i}%)`;
        [...track.children].forEach((p, j) => p.setAttribute('aria-hidden', String(j !== i)));
        fitHeight();
      }
      moveInk();
      if (changed && user && onChange) onChange(i);
    }

    // 横に払う
    if (track && swipe) {
      let sx = 0, sy = 0, dx = 0, mode = '', w = 1;
      track.addEventListener('pointerdown', (e) => {
        if (e.button > 0 || e.target.closest('input, textarea, select, [data-no-swipe]')) { mode = 'none'; return; }
        sx = e.clientX; sy = e.clientY; dx = 0; mode = ''; w = view.clientWidth || 1;
      });
      track.addEventListener('pointermove', (e) => {
        if (mode === 'none' || e.buttons === 0 && e.pointerType === 'mouse') return;
        const mx = e.clientX - sx, my = e.clientY - sy;
        if (!mode) {
          if (Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my) * 1.2) { mode = 'x'; track.setPointerCapture(e.pointerId); }
          else if (Math.abs(my) > 10) mode = 'none';
          else return;
        }
        if (mode !== 'x') return;
        dx = mx;
        const edge = (cur === 0 && dx > 0) || (cur === labels.length - 1 && dx < 0);
        track.style.transition = 'none';
        track.style.transform = `translateX(calc(${-100 * cur}% + ${edge ? dx / 3 : dx}px))`;
      });
      const end = () => {
        if (mode === 'x') {
          const next = Math.abs(dx) > w * 0.2 ? cur + (dx < 0 ? 1 : -1) : cur;
          setIndex(next, true);
          // 払ったあとの click で中のボタンが押されないようにする
          const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
          track.addEventListener('click', eat, { capture: true, once: true });
          setTimeout(() => track.removeEventListener('click', eat, { capture: true }), 50);
        }
        mode = '';
      };
      track.addEventListener('pointerup', end);
      track.addEventListener('pointercancel', () => { mode = ''; setIndex(cur); });
    }

    const ro = new ResizeObserver(() => { moveInk(); fitHeight(); });
    ro.observe(header);
    if (track) [...track.children].forEach((p) => ro.observe(p));
    setIndex(cur); // 下線の位置は ResizeObserver が付けたあとに合わせる

    return { el, header, setIndex, get index() { return cur; } };
  }
  return { create };
})();

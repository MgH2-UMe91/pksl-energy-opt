// 重ねて出す部品: ダイアログ・下から出るシート・メニュー・ポップオーバー・トースト
// core.js のあとに読み込む。CSS は css/overlay.css
'use strict';

// ---------- ダイアログ ----------
// const d = YK.Dialog.open({ title, body: 要素 or 文字列, actions: [{ label, value, primary, danger }], onClose(value) })
// d.close(value) / d.el(中身の箱) / d.body
// YK.Dialog.confirm({ title, message, ok, cancel, danger }) は Promise<boolean>
YK.Dialog = (() => {
  function open({ title = '', body = '', actions = [{ label: '閉じる', value: null }], onClose, className = '', dismissible = true, labelledBy } = {}) {
    const back = YK.h('div', { class: 'yk-backdrop' });
    const box = YK.h('div', { class: `yk-dialog ${className}`, role: 'dialog', 'aria-modal': 'true', tabindex: '-1' });
    if (title) box.append(YK.h('h2', { class: 'yk-dialog-title' }, title));
    const bodyEl = YK.h('div', { class: 'yk-dialog-body' });
    if (typeof body === 'string') bodyEl.textContent = body; else if (body) bodyEl.append(body);
    box.append(bodyEl);
    if (actions && actions.length) {
      const bar = YK.h('div', { class: 'yk-dialog-actions' });
      for (const a of actions) {
        bar.append(YK.h('button', {
          type: 'button',
          class: `yk-btn${a.primary ? ' is-contained' : ''}${a.danger ? ' is-danger' : ''}`,
          onclick: () => (a.onClick ? a.onClick(api) : close(a.value)),
        }, a.label));
      }
      box.append(bar);
    }
    if (labelledBy) box.setAttribute('aria-labelledby', labelledBy);
    else if (title) box.setAttribute('aria-label', title);
    const wrap = YK.h('div', { class: 'yk-dialog-wrap' }, back, box);
    document.body.append(wrap);
    const prevFocus = document.activeElement;
    void wrap.offsetWidth; // いまの見た目を確定させてから開く(requestAnimationFrame は画面が隠れていると止まるので使わない)
    wrap.classList.add('is-open'); box.focus({ preventScroll: true });
    YK.lockScroll(true);
    let closed = false;
    const pop = YK.pushLayer(() => dismissible && close(null));
    back.addEventListener('click', () => dismissible && close(null));
    function close(value) {
      if (closed) return;
      closed = true; pop(); YK.lockScroll(false);
      wrap.classList.remove('is-open');
      setTimeout(() => wrap.remove(), 180);
      if (prevFocus && prevFocus.focus) prevFocus.focus({ preventScroll: true });
      if (onClose) onClose(value);
    }
    const api = { el: box, body: bodyEl, close };
    return api;
  }

  function confirm({ title = '', message = '', ok = 'OK', cancel = 'キャンセル', danger = false } = {}) {
    return new Promise((resolve) => {
      open({ title, body: message, className: 'is-small', onClose: (v) => resolve(v === true),
        actions: [{ label: cancel, value: false }, { label: ok, value: true, danger }] });
    });
  }
  return { open, confirm };
})();

// ---------- 下から出るシート ----------
// 上の取っ手をドラッグすると高さが変わる。タップで全画面と半分を切り替え、下へ払うと閉じる
// const s = YK.Sheet.open({ content: 要素, footer: 要素, height: 'half'|'full', onClose })
// s.close() / s.content / s.setFull(bool)
YK.Sheet = (() => {
  const HANDLE = 32;
  const MIN_HALF = 240;
  let lastHeight = null; // 前に止めた高さ(閉じても覚えておく)

  function open({ content, footer, full = false, onClose, className = '', label = '' } = {}) {
    const back = YK.h('div', { class: 'yk-backdrop' });
    const handle = YK.h('div', { class: 'yk-sheet-handle', role: 'button', tabindex: '0', 'aria-label': '高さを切り替え' }, YK.h('span'));
    const body = YK.h('div', { class: 'yk-sheet-content' });
    if (content) body.append(content);
    const sheet = YK.h('div', { class: `yk-sheet ${className}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': label }, handle, body);
    if (footer) sheet.append(YK.h('footer', { class: 'yk-sheet-footer' }, footer));
    const wrap = YK.h('div', { class: 'yk-sheet-wrap' }, back, sheet);
    document.body.append(wrap);

    const vh = () => window.innerHeight;
    const half = () => YK.clamp(Math.min(MIN_HALF, vh()), Math.round(vh() * 0.55), vh());
    let isFull = full;
    let height = isFull ? vh() : YK.clamp(half(), lastHeight ?? half(), vh());
    const setH = (px, animate = true) => {
      sheet.style.transition = animate ? '' : 'none';
      sheet.style.height = `${px}px`;
      sheet.classList.toggle('is-full', px >= vh() - 1);
    };
    setH(height, false);
    sheet.style.transform = 'translateY(100%)';
    void sheet.offsetHeight;
    wrap.classList.add('is-open'); sheet.style.transition = ''; sheet.style.transform = '';

    YK.lockScroll(true);
    const pop = YK.pushLayer(() => close());
    back.addEventListener('click', () => close());

    // 取っ手のドラッグ
    let startY = 0, startH = 0, lastY = 0, lastT = 0, vel = 0, dragging = false, moved = false;
    handle.addEventListener('pointerdown', (e) => {
      dragging = true; moved = false; startY = lastY = e.clientY; lastT = e.timeStamp; startH = height; vel = 0;
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      if (Math.abs(e.clientY - startY) > 4) moved = true;
      const dt = Math.max(1, e.timeStamp - lastT);
      vel = (e.clientY - lastY) / dt; lastY = e.clientY; lastT = e.timeStamp;
      height = YK.clamp(0, startH - (e.clientY - startY), vh());
      setH(height, false);
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      if (!moved) { setFull(!isFull); return; }
      const hh = half();
      if (vel < -0.5) setFull(true);
      else if (vel > 0.5) { if (startH > hh && height > hh / 2) { isFull = false; height = hh; lastHeight = null; setH(hh); } else close(); }
      else if (height < hh / 2) close();
      else { height = Math.max(height, hh); isFull = height >= vh(); if (!isFull) lastHeight = height > hh ? height : null; setH(height); }
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    handle.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFull(!isFull); } });
    const onResize = () => { height = isFull ? vh() : YK.clamp(half(), height, vh()); setH(height, false); };
    window.addEventListener('resize', onResize);

    function setFull(v) {
      isFull = v;
      height = v ? vh() : YK.clamp(half(), lastHeight ?? half(), vh());
      setH(height);
    }
    let closed = false;
    function close() {
      if (closed) return;
      closed = true; pop(); YK.lockScroll(false);
      window.removeEventListener('resize', onResize);
      sheet.style.transition = ''; sheet.style.transform = 'translateY(100%)';
      wrap.classList.remove('is-open');
      setTimeout(() => wrap.remove(), 240);
      if (onClose) onClose();
    }
    return { el: sheet, content: body, close, setFull };
  }
  return { open };
})();

// ---------- メニュー(ボタンの近くに出す一覧) ----------
// YK.Menu.open(anchor, [{ id, label, icon, selected, danger, divider }], (id) => {}, { columns, className })
YK.Menu = (() => {
  let current = null;
  function open(anchor, items, onPick, { columns = 1, className = '', align = 'left' } = {}) {
    if (current) current.close();
    const list = YK.h('div', { class: `yk-menu ${className}`, role: 'menu', style: columns > 1 ? { gridTemplateColumns: `repeat(${columns}, auto)` } : null });
    if (columns > 1) list.classList.add('is-grid');
    for (const it of items) {
      if (it.divider) { list.append(YK.h('hr', { class: 'yk-menu-divider' })); continue; }
      const b = YK.h('button', {
        type: 'button', role: 'menuitem',
        class: `yk-menu-item${it.selected ? ' is-selected' : ''}${it.danger ? ' is-danger' : ''}${it.span ? ' is-span' : ''}`,
        onclick: () => { close(); onPick(it.id, it); },
      });
      if (it.icon) b.insertAdjacentHTML('beforeend', it.icon.startsWith('<') ? it.icon : YK.icon(it.icon));
      if (it.html) b.insertAdjacentHTML('beforeend', it.html); else if (it.label != null) b.append(YK.h('span', {}, it.label));
      list.append(b);
    }
    const pop = popover(anchor, list, { align, onClose: () => { current = null; } });
    const close = pop.close;
    current = pop;
    const first = list.querySelector('.is-selected') || list.querySelector('button');
    if (first) first.focus({ preventScroll: true });
    if (first && first.classList.contains('is-selected')) first.scrollIntoView({ block: 'nearest' });
    list.addEventListener('keydown', (e) => {
      const btns = [...list.querySelectorAll('button')];
      const i = btns.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
    });
    return pop;
  }

  // 何でも入れられる浮き箱。外をタップすると閉じる
  function popover(anchor, content, { align = 'left', onClose, className = '' } = {}) {
    const box = YK.h('div', { class: `yk-popover ${className}` }, content);
    const layer = YK.h('div', { class: 'yk-popover-layer' }, box);
    document.body.append(layer);
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const w = box.offsetWidth, hgt = box.offsetHeight;
      const vw = document.documentElement.clientWidth, vh = window.innerHeight;
      let left = align === 'right' ? r.right - w : r.left;
      left = YK.clamp(8, left, vw - w - 8);
      let top = r.bottom + 4;
      if (top + hgt > vh - 8) top = Math.max(8, r.top - hgt - 4); // 下に入らなければ上に
      if (top + hgt > vh - 8) top = Math.max(8, vh - hgt - 8);
      box.style.left = `${left}px`; box.style.top = `${top}px`;
    };
    place();
    void layer.offsetWidth; layer.classList.add('is-open');
    const pop = YK.pushLayer(() => close());
    const onDown = (e) => { if (!box.contains(e.target)) { e.preventDefault(); e.stopPropagation(); close(); } };
    setTimeout(() => layer.addEventListener('pointerdown', onDown), 0);
    window.addEventListener('resize', close);
    let closed = false;
    const prevFocus = document.activeElement;
    function close() {
      if (closed) return;
      closed = true; pop();
      window.removeEventListener('resize', close);
      layer.remove();
      if (prevFocus && prevFocus.focus && document.contains(prevFocus)) prevFocus.focus({ preventScroll: true });
      if (onClose) onClose();
    }
    return { el: box, close, place };
  }
  return { open, popover };
})();

// ---------- トースト(画面下の短いお知らせ。「元に戻す」を付けられる) ----------
// YK.Toast.show('削除しました', { action: '元に戻す', onAction, ms: 4000 })
YK.Toast = (() => {
  let el = null, timer = 0;
  function show(message, { action, onAction, ms = 3500 } = {}) {
    if (el) el.remove();
    clearTimeout(timer);
    el = YK.h('div', { class: 'yk-toast', role: 'status' }, YK.h('span', {}, message));
    if (action) el.append(YK.h('button', { type: 'button', class: 'yk-btn', onclick: () => { hide(); onAction && onAction(); } }, action));
    document.body.append(el);
    void el.offsetWidth; el.classList.add('is-open');
    timer = setTimeout(hide, ms);
  }
  function hide() { if (!el) return; const t = el; el = null; t.classList.remove('is-open'); setTimeout(() => t.remove(), 200); }
  return { show, hide };
})();

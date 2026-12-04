// ポケスリUIカタログの土台。ほかの部品はみなこれを使うので、いちばん先に読み込む
// YK という1つの名前の下に部品を置く(グローバルを散らかさない)
'use strict';

const YK = (() => {
  // HTML に入れる文字を無害にする
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 要素を作る。h('button', { class: 'yk-btn', onclick: fn }, '文字', 子要素...)
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  // HTML 文字列から要素を1つ作る
  const frag = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

  const clamp = (min, v, max) => Math.min(max, Math.max(min, v));

  // 長押し。指が動いたら取り消す。長押しが成立したあとの click は止める
  function longPress(el, ms, fn, selector) {
    let timer = 0, sx = 0, sy = 0, fired = false;
    const cancel = () => { clearTimeout(timer); timer = 0; };
    el.addEventListener('pointerdown', (e) => {
      const target = selector ? e.target.closest(selector) : el;
      if (!target || e.button > 0) return;
      fired = false; sx = e.clientX; sy = e.clientY;
      cancel();
      timer = setTimeout(() => { fired = true; fn(target, e); }, ms);
    });
    el.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 8) cancel(); });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, cancel);
    el.addEventListener('click', (e) => { if (fired) { e.stopPropagation(); e.preventDefault(); fired = false; } }, true);
    el.addEventListener('contextmenu', (e) => { if (selector ? e.target.closest(selector) : true) e.preventDefault(); });
  }

  // 重ねて出すもの(ダイアログ・シート・メニュー)の積み重ね。Esc と戻る操作で一番上を閉じる
  const layers = [];
  function pushLayer(close) {
    layers.push(close);
    return () => { const i = layers.indexOf(close); if (i >= 0) layers.splice(i, 1); };
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && layers.length) { e.preventDefault(); layers[layers.length - 1](); }
  });
  // 背面のスクロールを止める(重ねたものが1つでもあるあいだ)
  let lockCount = 0;
  function lockScroll(on) {
    lockCount = Math.max(0, lockCount + (on ? 1 : -1));
    document.documentElement.classList.toggle('yk-locked', lockCount > 0);
  }

  // 見た目(自動・ライト・ダーク)。html の data-theme に付ける。auto は外して端末の設定に合わせる
  const Theme = (() => {
    const KEY = 'yumekui-ui-theme';
    const MODES = ['auto', 'light', 'dark'];
    const load = () => { try { const t = localStorage.getItem(KEY); return MODES.includes(t) ? t : 'auto'; } catch (e) { return 'auto'; } };
    const apply = (mode) => { const r = document.documentElement; if (mode === 'light' || mode === 'dark') r.dataset.theme = mode; else delete r.dataset.theme; };
    const set = (mode) => { const m = MODES.includes(mode) ? mode : 'auto'; try { if (m === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, m); } catch (e) { /* 覚えられなくても動く */ } apply(m); return m; };
    return { KEY, MODES, load, apply, set };
  })();

  return { esc, h, frag, clamp, longPress, pushLayer, lockScroll, Theme };
})();

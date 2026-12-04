// 入力の部品: セレクト・スライダー・数字の入力・パーセントのスライダー・トグル(スイッチ/チェック/切り替えボタン)
// core.js・icons.js・overlay.js のあとに読み込む。CSS は css/form.css
// どれも create(...) で { el, value, set(value) } を返す。値が変わると onChange(value) を呼ぶ
'use strict';

// ---------- セレクト(下線つきの文字ボタン。押すとメニューが出る) ----------
// options: [{ value, label, html, span }]。columns で格子に並べる(食材は4列など)
// render(value, option) を渡すと、ボタンの中身を好きに描ける
YK.Select = {
  create({ options, value, onChange, columns = 1, className = '', render, ariaLabel = '' } = {}) {
    let cur = value;
    const label = YK.h('span', { class: 'yk-select-label' });
    const el = YK.h('button', { type: 'button', class: `yk-select ${className}`, 'aria-haspopup': 'menu', 'aria-label': ariaLabel || null }, label);
    el.insertAdjacentHTML('beforeend', YK.icon('down', 'yk-select-arrow'));
    const draw = () => {
      const o = options.find((x) => x.value === cur);
      label.innerHTML = render ? render(cur, o) : (o ? (o.html || YK.esc(o.label)) : '');
    };
    el.addEventListener('click', () => {
      YK.Menu.open(el, options.map((o) => (o.divider ? o : { id: o.value, label: o.label, html: o.html, span: o.span, selected: o.value === cur })),
        (v) => { if (v !== cur) { cur = v; draw(); onChange && onChange(v); } }, { columns, className: 'yk-select-menu' });
    });
    draw();
    return { el, get value() { return cur; }, set(v) { cur = v; draw(); }, setOptions(o) { options = o; draw(); } };
  },
};

// ---------- スライダー(左右の矢印つき) ----------
// YK.Slider.create({ min, max, step, value, arrows: true, onChange, onInput })
// onInput はドラッグ中にも呼ぶ。onChange は値が決まったとき
YK.Slider = {
  create({ min = 0, max = 100, step = 1, value = min, arrows = true, onChange, onInput, ariaLabel = '' } = {}) {
    const input = YK.h('input', { type: 'range', class: 'yk-range', min, max, step, value, 'aria-label': ariaLabel || null });
    const paint = () => { input.style.setProperty('--yk-fill', `${((input.value - min) / (max - min)) * 100}%`); };
    const el = YK.h('div', { class: 'yk-slider' });
    const bump = (d) => {
      const v = YK.clamp(min, +input.value + d * step, max);
      if (v === +input.value) return;
      input.value = v; paint(); onInput && onInput(v); onChange && onChange(v);
    };
    if (arrows) el.append(YK.arrowButton('left', () => bump(-1), '減らす'));
    el.append(input);
    if (arrows) el.append(YK.arrowButton('right', () => bump(1), '増やす'));
    input.addEventListener('input', () => { paint(); onInput && onInput(+input.value); });
    input.addEventListener('change', () => onChange && onChange(+input.value));
    paint();
    return { el, input, get value() { return +input.value; }, set(v) { input.value = v; paint(); } };
  },
};

// 押し続けると連続で増減する矢印
YK.arrowButton = function (dir, fn, label) {
  const b = YK.h('button', { type: 'button', class: 'yk-icon-btn is-small yk-arrow', 'aria-label': label, html: YK.icon(dir) });
  let t1 = 0, t2 = 0;
  const stop = () => { clearTimeout(t1); clearInterval(t2); };
  b.addEventListener('pointerdown', (e) => { if (e.button > 0) return; fn(); t1 = setTimeout(() => { t2 = setInterval(fn, 70); }, 400); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
  b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } });
  return b;
};

// ---------- 数字の入力 ----------
// 下線つきの欄。押すと下にスライダーと矢印の浮き箱が出る(スマホではキーボードを出さない)
// YK.NumericInput.create({ min, max, step, value, suffix: '%', width: '3em', candidates: [10,20,...], slider: true, onChange })
YK.NumericInput = {
  create({ min = 0, max = 100, step = 1, value = min, suffix = '', width = '', candidates = null, slider = true, onChange, ariaLabel = '' } = {}) {
    let cur = value;
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const input = YK.h('input', { type: 'text', inputmode: 'decimal', class: 'yk-num-input', value: fmt(cur), 'aria-label': ariaLabel || null, readonly: touch || null });
    if (width) input.style.width = width;
    const el = YK.h('span', { class: 'yk-num-field' }, input, suffix ? YK.h('span', { class: 'yk-num-suffix' }, suffix) : null);
    let pop = null, sl = null;

    function fmt(v) { return String(Math.round(v * 1000) / 1000); }
    function commit(v, from) {
      if (!Number.isFinite(v)) { input.value = fmt(cur); return; }
      v = YK.clamp(min, Math.round((v - min) / step) * step + min, max);
      v = Math.round(v * 1000) / 1000;
      input.value = fmt(v);
      if (sl && from !== 'slider') sl.set(v);
      if (v !== cur) { cur = v; onChange && onChange(v); }
    }
    input.addEventListener('change', () => commit(parseFloat(input.value)));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { commit(parseFloat(input.value)); input.blur(); if (pop) pop.close(); }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); commit(cur + (e.key === 'ArrowUp' ? step : -step)); }
    });

    const openPop = () => {
      if (pop || !(slider || candidates)) return;
      const box = YK.h('div', { class: 'yk-num-pop' });
      if (slider) {
        sl = YK.Slider.create({ min, max, step, value: cur, onInput: (v) => commit(v, 'slider') });
        box.append(sl.el);
      }
      if (candidates) {
        const grid = YK.h('div', { class: 'yk-num-candidates' });
        for (const c of candidates) grid.append(YK.h('button', { type: 'button', class: `yk-btn${c === cur ? ' is-current' : ''}`, onclick: () => { commit(c); pop.close(); } }, `${c}${suffix}`));
        box.append(grid);
      }
      pop = YK.Menu.popover(el, box, { onClose: () => { pop = null; sl = null; el.classList.remove('is-focused'); } });
      el.classList.add('is-focused');
    };
    input.addEventListener('click', openPop);
    input.addEventListener('focus', () => { if (!touch) input.select(); });

    return { el, input, get value() { return cur; }, set(v) { cur = v; input.value = fmt(v); if (sl) sl.set(v); } };
  },
};

// パーセントのスライダー: 数字の入力に % と、よく使う値の格子を付けたもの
YK.PercentSlider = {
  create({ min = 0, max = 100, step = 1, value = 0, candidateStep = 10, onChange, ariaLabel = '' } = {}) {
    const candidates = [];
    for (let i = min; i <= max; i += candidateStep) candidates.push(i);
    return YK.NumericInput.create({ min, max, step, value, suffix: '%', width: '2.6em', candidates, onChange, ariaLabel });
  },
};

// 数字の入力とスライダーを横に並べたもの(レベルなど)
YK.NumericSlider = {
  create({ min = 1, max = 100, step = 1, value = min, label = '', onChange } = {}) {
    let num = null;
    const sl = YK.Slider.create({ min, max, step, value, onInput: (v) => { num.set(v); }, onChange: (v) => onChange && onChange(v), ariaLabel: label });
    num = YK.NumericInput.create({ min, max, step, value, width: '2.4em', slider: false, onChange: (v) => { sl.set(v); onChange && onChange(v); }, ariaLabel: label });
    const el = YK.h('div', { class: 'yk-num-slider' }, label ? YK.h('span', { class: 'yk-num-slider-label' }, label) : null, num.el, sl.el);
    return { el, get value() { return num.value; }, set(v) { num.set(v); sl.set(v); } };
  },
};

// ---------- トグル ----------
// スイッチ: YK.Switch.create({ label, checked, onChange, small })
YK.Switch = {
  create({ label = '', checked = false, onChange, small = false, labelFirst = false } = {}) {
    const input = YK.h('input', { type: 'checkbox', role: 'switch', class: 'yk-switch-input', checked: checked || null });
    const track = YK.h('span', { class: 'yk-switch-track', 'aria-hidden': 'true' }, YK.h('span', { class: 'yk-switch-thumb' }));
    const text = label ? YK.h('span', { class: 'yk-switch-text' }, label) : null;
    const el = YK.h('label', { class: `yk-switch${small ? ' is-small' : ''}${labelFirst ? ' is-label-first' : ''}` }, input, track, text);
    input.addEventListener('change', () => onChange && onChange(input.checked));
    return { el, get value() { return input.checked; }, set(v) { input.checked = !!v; } };
  },
};

// チェック: YK.Checkbox.create({ label, checked, onChange })
YK.Checkbox = {
  create({ label = '', checked = false, onChange } = {}) {
    const input = YK.h('input', { type: 'checkbox', class: 'yk-check-input', checked: checked || null });
    const box = YK.h('span', { class: 'yk-check-box', 'aria-hidden': 'true', html: YK.icon('check') });
    const el = YK.h('label', { class: 'yk-check' }, input, box, label ? YK.h('span', {}, label) : null);
    input.addEventListener('change', () => onChange && onChange(input.checked));
    return { el, get value() { return input.checked; }, set(v) { input.checked = !!v; } };
  },
};

// 切り替えボタンの組(どれか1つ。すべて / 伝説 / 幻 など)
// YK.Segmented.create({ options: [{ value, label }], value, onChange })
YK.Segmented = {
  create({ options, value, onChange, ariaLabel = '' } = {}) {
    let cur = value;
    const el = YK.h('div', { class: 'yk-seg', role: 'radiogroup', 'aria-label': ariaLabel || null });
    const btns = options.map((o) => YK.h('button', {
      type: 'button', role: 'radio', class: 'yk-seg-btn', 'aria-checked': String(o.value === cur),
      onclick: () => { if (o.value === cur) return; set(o.value); onChange && onChange(o.value); },
    }, o.label));
    el.append(...btns);
    function set(v) { cur = v; btns.forEach((b, i) => b.setAttribute('aria-checked', String(options[i].value === v))); }
    return { el, get value() { return cur; }, set };
  },
};

// 1つだけのトグルボタン(色違いの切り替えなど)。aria-pressed で状態を持つ
// YK.ToggleButton.create({ html, label, pressed, onChange, className })
YK.ToggleButton = {
  create({ html = '', label = '', pressed = false, onChange, className = '' } = {}) {
    const el = YK.h('button', { type: 'button', class: `yk-toggle ${className}`, 'aria-pressed': String(pressed), 'aria-label': label || null, html });
    el.addEventListener('click', () => { const v = el.getAttribute('aria-pressed') !== 'true'; el.setAttribute('aria-pressed', String(v)); onChange && onChange(v); });
    return { el, get value() { return el.getAttribute('aria-pressed') === 'true'; }, set(v) { el.setAttribute('aria-pressed', String(!!v)); } };
  },
};

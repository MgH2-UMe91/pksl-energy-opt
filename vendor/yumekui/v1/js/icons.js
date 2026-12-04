// 画面で使う小さな記号。線だけで描いた自作のもの(ほかのアイコン集は写していない)
// YK.icon('search') で SVG の文字列を返す。色は currentColor、大きさは CSS の width/height で決める
'use strict';

YK.ICONS = {
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  sort: '<path d="M4 7h16M4 12h11M4 17h6"/>',
  up: '<path d="M12 20V5M6 11l6-6 6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<circle cx="12" cy="5.5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="18.5" r="1.4" fill="currentColor"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
  copy: '<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  remove: '<circle cx="12" cy="12" r="8.5"/><path d="M8 12h8"/>',
  move: '<path d="M4 12h15M14 7l5 5-5 5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  shiny: '<path d="M10 3c.8 4 2.2 5.4 6 6.2-3.8.8-5.2 2.2-6 6.2-.8-4-2.2-5.4-6-6.2 3.8-.8 5.2-2.2 6-6.2z" fill="currentColor" stroke="none"/><path d="M17.5 13c.4 2 1.1 2.7 3 3.1-1.9.4-2.6 1.1-3 3.1-.4-2-1.1-2.7-3-3.1 1.9-.4 2.6-1.1 3-3.1z" fill="currentColor" stroke="none"/>',
  select: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.6v.2"/>',
  undo: '<path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 0 12" transform="translate(0 -6)"/>',
};

YK.icon = (name, cls = '') =>
  `<svg class="yk-icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${YK.ICONS[name] || ''}</svg>`;

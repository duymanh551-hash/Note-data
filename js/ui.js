// Hộp thoại, bảng chọn đáy màn hình, thông báo nhỏ.
import { h } from './util.js';

export function modal({ title, body, actions = [], sheet = false, onOpen }) {
  return new Promise(resolve => {
    const prevFocus = document.activeElement;
    const close = (v) => { overlay.remove(); document.removeEventListener('keydown', onKey); prevFocus && prevFocus.focus && prevFocus.focus({ preventScroll: true }); resolve(v); };
    const onKey = e => { if (e.key === 'Escape') close(null); };
    const box = h('div', { class: 'modal' + (sheet ? ' sheet' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title || '' },
      title && h('h2', { class: 'modal-title' }, title),
      body && h('div', { class: 'modal-body' }, typeof body === 'function' ? body(close) : body),
      actions.length > 0 && h('div', { class: 'modal-actions' },
        actions.map(a => h('button', { class: 'btn ' + (a.kind || ''), type: 'button', onclick: () => close(a.value !== undefined ? a.value : a.label) }, a.label))),
    );
    const overlay = h('div', { class: 'overlay', onclick: e => { if (e.target === overlay) close(null); } }, box);
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey);
    const first = box.querySelector('[autofocus]') || box.querySelector('button');
    if (first) first.focus({ preventScroll: true });
    onOpen && onOpen(box, close);
  });
}

export function confirmBox(title, message, okLabel = 'Đồng ý', danger = false) {
  return modal({
    title, body: h('p', null, message),
    actions: [{ label: 'Huỷ', value: false }, { label: okLabel, value: true, kind: danger ? 'danger' : 'primary' }],
  });
}

export function pick(title, options, current) {
  return modal({
    title, sheet: true,
    body: close => h('div', { class: 'pick-list' }, options.map(o =>
      h('button', { type: 'button', class: 'pick-item' + (o.value === current ? ' current' : ''), onclick: () => close(o.value) },
        o.dot && h('span', { class: 'dot ' + o.dot }), o.label))),
  });
}

let toastTimer;
export function toast(msg, action) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const el = h('div', { class: 'toast', role: 'status' }, h('span', null, msg),
    action && h('button', { type: 'button', class: 'toast-btn', onclick: () => { el.remove(); action.run(); } }, action.label));
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), action ? 6000 : 2500);
}

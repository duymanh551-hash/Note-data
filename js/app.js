// Personal Hub – đợt 1: vỏ app, điều hướng và các màn hình.
import { h, clear, localDate, addDays, fmtDate, fmtDateTime, fmtRelative, debounce, firstLine } from './util.js';
import * as db from './store.js';
import { S, STATUSES, STATUS_LABEL, PRIORITY_LABEL, PROJECT_STATUS_LABEL, isClosed, alive, active, get, settings } from './store.js';
import { search, snippet, highlight } from './search.js';
import { renderMarkdown, toggleLine } from './markdown.js';
import { attachEditor } from './editor.js';
import { modal, confirmBox, pick, toast } from './ui.js';

export const APP_VERSION = '1.0.0';
const WIDE = window.matchMedia('(min-width: 900px)');
const state = {
  view: 'today', id: null,
  noteFilter: { mode: 'all', tag: '', project: '' },
  taskTab: 'today', taskFilter: { status: '', priority: '', project: '' }, showDone: false,
  projectFilter: 'active',
  q: '',
  navCount: 0,
};
const VIEW_TITLE = { today: 'Hôm nay', notes: 'Notes', tasks: 'Tasks', projects: 'Projects', search: 'Tìm kiếm', settings: 'Cài đặt', trash: 'Thùng rác', archive: 'Lưu trữ' };
const DETAIL_TYPE = { notes: 'note', tasks: 'task', projects: 'project' };
const ROUTE_OF = { note: 'notes', task: 'tasks', project: 'projects' };

// ---------- Vỏ app ----------
let els = {};
function buildShell() {
  const root = document.getElementById('app');
  clear(root);
  const navItems = [
    ['today', 'Hôm nay', ICON.today], ['notes', 'Notes', ICON.note], ['capture', '', ICON.plus],
    ['tasks', 'Tasks', ICON.task], ['projects', 'Projects', ICON.project],
  ];
  els.title = h('h1', { class: 'top-title' }, 'Personal Hub');
  els.top = h('header', { class: 'topbar' },
    els.title,
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Tìm kiếm (Ctrl+K)', title: 'Tìm kiếm (Ctrl+K)', onclick: () => go('#/search') }, svg(ICON.search)),
    els.themeBtn = h('button', { class: 'icon-btn', type: 'button', onclick: cycleTheme }),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Cài đặt', title: 'Cài đặt', onclick: () => go('#/settings') }, svg(ICON.gear)),
  );
  updateThemeBtn();
  els.nav = h('nav', { class: 'nav', 'aria-label': 'Điều hướng chính' }, navItems.map(([v, label, icon]) => v === 'capture'
    ? h('button', { class: 'nav-capture', type: 'button', 'aria-label': 'Ghi nhanh', title: 'Ghi nhanh (Alt+N)', onclick: openCapture }, svg(icon))
    : h('a', { class: 'nav-item', href: '#/' + v, dataset: { view: v } }, svg(icon), h('span', null, label), h('b', { class: 'nav-badge', hidden: true }))));
  els.list = h('section', { class: 'pane list-pane' });
  els.detail = h('section', { class: 'pane detail-pane' });
  els.main = h('main', { class: 'main' }, els.list, els.detail);
  root.append(els.top, els.main, els.nav);
}

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query] = raw.split('?');
  const [view, id] = path.split('/');
  return { view: VIEW_TITLE[view] || view === 'capture' ? view : 'today', id: id ? decodeURIComponent(id) : null, query: new URLSearchParams(query || '') };
}
export function go(hash, replace = false) {
  if (location.hash === hash) return render();
  state.navCount++;
  if (replace) { history.replaceState(null, '', hash); render(); } else location.hash = hash;
}
function back() {
  if (state.navCount > 0) { state.navCount--; history.back(); } else go('#/' + state.view, true);
}
const openRec = rec => go(`#/${ROUTE_OF[rec.type]}/${rec.id}`);

function render() {
  if (!document.activeElement || !document.activeElement.matches("textarea.body-input")) document.documentElement.classList.remove("kb-edit");
  const r = parseHash();
  if (r.view === 'capture') { history.replaceState(null, '', '#/today'); render(); openCapture(); return; }
  state.view = r.view; state.id = r.id;
  if (r.view === 'search' && r.query.has('q')) state.q = r.query.get('q');
  els.title.textContent = VIEW_TITLE[r.view];
  els.nav.querySelectorAll('.nav-item').forEach(a => a.classList.toggle('active', a.dataset.view === r.view));
  const showDetail = !!(DETAIL_TYPE[r.view] && r.id);
  els.main.classList.toggle('has-detail', showDetail);
  renderList(true);
  renderDetail();
  updateBadges();
}

let listRefresh = null;
function renderList(reset = false) {
  const st = reset ? 0 : els.list.scrollTop;
  const fn = LIST_VIEWS[state.view];
  clear(els.list);
  listRefresh = null;
  const out = fn(els.list);
  if (typeof out === 'function') listRefresh = out;
  els.list.scrollTop = st;
}
function renderDetail() {
  const st = els.detail.scrollTop;
  clear(els.detail);
  const type = DETAIL_TYPE[state.view];
  if (type && state.id) {
    const rec = get(type, state.id);
    if (!rec || rec.purged) { els.detail.append(empty('Không tìm thấy mục này.', 'Có thể đã bị xoá vĩnh viễn.')); return; }
    DETAIL_VIEWS[type](els.detail, rec);
    els.detail.scrollTop = st;
  } else if (WIDE.matches) {
    els.detail.append(h('div', { class: 'detail-empty' }, svg(ICON.logo, 'logo-faint'), h('p', null, 'Chọn một mục để xem chi tiết')));
  }
}
const isEditing = el => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|number)$/.test(el.type)));
let refreshQueued = false;
db.onChange(() => {
  if (refreshQueued || !els.list) return;
  refreshQueued = true;
  queueMicrotask(() => {
    refreshQueued = false;
    const ae = document.activeElement;
    if (els.list.contains(ae) && isEditing(ae)) listRefresh && listRefresh();
    else renderList();
    if (!(els.detail.contains(ae) && isEditing(ae))) renderDetail();
    updateBadges();
  });
});

function updateBadges() {
  const today = localDate();
  let n = 0;
  for (const t of S.tasks.values()) if (active(t) && !isClosed(t) && t.dueDate && t.dueDate <= today) n++;
  const b = els.nav.querySelector('[data-view="today"] .nav-badge');
  b.hidden = !n; b.textContent = n > 99 ? '99+' : n;
  if ('setAppBadge' in navigator) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
}

// ---------- Thành phần dùng chung ----------
function svg(path, cls = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'ic ' + cls);
  const p = document.createElementNS(ns, 'path'); p.setAttribute('d', path); s.appendChild(p);
  return s;
}
const ICON = {
  today: 'M7 3v2M17 3v2M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM9 14l2 2 4-4',
  note: 'M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5M8 12h8M8 16h6',
  task: 'M4 6l2 2 3-3M4 13l2 2 3-3M12 7h8M12 14h8M12 20h8M4 20h4',
  project: 'M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM16.5 16.5L21 21',
  gear: 'M4 6h9M17 6h3M15 4v4M4 12h3M11 12h9M9 10v4M4 18h11M19 18h1M17 16v4',
  back: 'M15 5l-7 7 7 7',
  pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  x: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l5 5 9-10',
  toTask: 'M4 12h11M11 6l6 6-6 6M20 5v14',
  logo: 'M5 4h10l4 4v12H5zM8 12l3 3 5-6',
  sun: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  auto: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 3v18',
};

function empty(title, sub) { return h('div', { class: 'empty' }, h('p', { class: 'empty-title' }, title), sub && h('p', { class: 'empty-sub' }, sub)); }
function section(title, count, ...children) {
  return h('section', { class: 'group' }, h('h2', { class: 'group-title' }, title, count != null && h('span', { class: 'count' }, count)), ...children);
}
function chip(label, cls = '') { return h('span', { class: 'chip ' + cls }, label); }
const STATUS_DOT = { INBOX: 's-inbox', PLANNED: 's-planned', IN_PROGRESS: 's-progress', WAITING: 's-waiting', COMPLETED: 's-done', CANCELLED: 's-cancel' };
const statusChip = s => h('span', { class: 'chip status ' + STATUS_DOT[s] }, STATUS_LABEL[s]);
const projectName = id => { const p = id && get('project', id); return p && alive(p) ? p.name || '(Project chưa đặt tên)' : ''; };
const liveProjects = () => [...S.projects.values()].filter(active).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
const noteTitle = n => n.title || firstLine(n.body, 80) || '(Ghi chú trống)';
const recTitle = r => r.type === 'note' ? noteTitle(r) : r.type === 'task' ? (r.title || '(Việc chưa đặt tên)') : (r.name || '(Project chưa đặt tên)');
const TYPE_LABEL = { note: 'Note', task: 'Task', project: 'Project', log: 'Tiến độ' };

function dueChip(t) {
  if (!t.dueDate) return null;
  const today = localDate();
  const cls = isClosed(t) ? '' : t.dueDate < today ? 'overdue' : t.dueDate === today ? 'due-today' : '';
  return chip((t.dueDate < today && !isClosed(t) ? 'Quá hạn · ' : '') + fmtDate(t.dueDate), 'due ' + cls);
}

function swipeable(row, { onRight, onLeft }) {
  let x0 = 0, y0 = 0, dx = 0, tracking = false, moved = false;
  const reset = () => { row.style.transform = ''; row.classList.remove('swiping', 'sw-right', 'sw-left'); };
  row.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') return; x0 = e.clientX; y0 = e.clientY; dx = 0; tracking = true; moved = false; });
  row.addEventListener('pointermove', e => {
    if (!tracking) return;
    dx = e.clientX - x0; const dy = e.clientY - y0;
    if (!moved && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { tracking = false; reset(); return; }
    if (Math.abs(dx) > 10) {
      if (!moved) { moved = true; try { row.setPointerCapture(e.pointerId); } catch {} }
      row.classList.add('swiping'); row.classList.toggle('sw-right', dx > 0); row.classList.toggle('sw-left', dx < 0);
      row.style.transform = `translateX(${Math.max(-120, Math.min(120, dx))}px)`;
    }
  });
  row.addEventListener('pointerup', () => {
    if (!tracking) return; tracking = false;
    const d = dx; reset();
    if (moved) { row.dataset.swiped = '1'; setTimeout(() => delete row.dataset.swiped, 50); }
    if (d > 80) onRight(); else if (d < -80) onLeft();
  });
  row.addEventListener('pointercancel', () => { tracking = false; reset(); });
  row.addEventListener('click', e => { if (row.dataset.swiped) { e.stopPropagation(); e.preventDefault(); } }, true);
}

async function completeTask(t) {
  const prev = t.status;
  await db.updateTaskProgress(t.id, { status: 'COMPLETED' });
  toast('Đã hoàn thành: ' + (t.title || 'việc'), { label: 'Hoàn tác', run: () => db.updateTaskProgress(t.id, { status: prev, progress: t.progress }) });
}
async function chooseStatus(t) {
  const s = await pick('Đổi trạng thái', STATUSES.map(v => ({ value: v, label: STATUS_LABEL[v], dot: STATUS_DOT[v] })), t.status);
  if (s && s !== t.status) await db.updateTaskProgress(t.id, { status: s });
}

function taskRow(t, q) {
  const closed = isClosed(t);
  const row = h('div', { class: 'row task-row' + (closed ? ' closed' : '') + (state.id === t.id ? ' selected' : ''), role: 'link', tabindex: '0',
    onclick: () => openRec(t), onkeydown: e => { if (e.key === 'Enter') openRec(t); } },
    h('button', { class: 'check ' + (t.status === 'COMPLETED' ? 'on' : ''), type: 'button', 'aria-label': closed ? 'Đổi trạng thái' : 'Đánh dấu hoàn thành',
      onclick: e => { e.stopPropagation(); closed ? chooseStatus(t) : completeTask(t); } }, svg(ICON.check)),
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, q ? highlight(t.title || '(Việc chưa đặt tên)', q) : (t.title || '(Việc chưa đặt tên)')),
      h('div', { class: 'row-meta' },
        statusChip(t.status),
        dueChip(t),
        t.priority === 'high' && chip('Ưu tiên cao', 'prio-high'),
        t.progress > 0 && !closed && chip(t.progress + '%'),
        projectName(t.projectId) && chip(projectName(t.projectId), 'proj'),
        t.assignee && chip('@' + t.assignee))));
  swipeable(row, { onRight: () => !closed && completeTask(t), onLeft: () => chooseStatus(t) });
  return row;
}
function noteRow(n, q) {
  const title = noteTitle(n);
  const bodyText = plain(n.title ? n.body : n.body.split('\n').slice(1).join('\n'));
  return h('div', { class: 'row note-row' + (state.id === n.id ? ' selected' : ''), role: 'link', tabindex: '0',
    onclick: () => openRec(n), onkeydown: e => { if (e.key === 'Enter') openRec(n); } },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, n.pinned && svg(ICON.pin, 'pin'), q ? highlight(title, q) : title),
      bodyText.trim() && h('div', { class: 'row-snippet' }, q ? snippet(bodyText, q) : bodyText.slice(0, 140)),
      h('div', { class: 'row-meta' },
        h('span', { class: 'muted' }, fmtRelative(n.updatedAt)),
        projectName(n.projectId) && chip(projectName(n.projectId), 'proj'),
        (n.tags || []).map(t => chip('#' + t, 'tag')))));
}
function projectStats(p) {
  let total = 0, done = 0;
  for (const t of S.tasks.values()) if (alive(t) && t.projectId === p.id && t.status !== 'CANCELLED') { total++; if (t.status === 'COMPLETED') done++; }
  return { total, done, pct: total ? Math.round(done / total * 100) : 0 };
}
function projectRow(p, q) {
  const st = projectStats(p);
  return h('div', { class: 'row project-row' + (state.id === p.id ? ' selected' : ''), role: 'link', tabindex: '0',
    onclick: () => openRec(p), onkeydown: e => { if (e.key === 'Enter') openRec(p); } },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, q ? highlight(p.name || '(Project chưa đặt tên)', q) : (p.name || '(Project chưa đặt tên)')),
      h('div', { class: 'bar', role: 'progressbar', 'aria-valuenow': st.pct, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: { width: st.pct + '%' } })),
      h('div', { class: 'row-meta' }, h('span', { class: 'muted' }, `${st.done}/${st.total} việc xong · ${st.pct}%`),
        p.status !== 'active' && chip(PROJECT_STATUS_LABEL[p.status]), p.endDate && chip('Kết thúc ' + fmtDate(p.endDate)))));
}
function rowFor(r, q) { return r.type === 'note' ? noteRow(r, q) : r.type === 'task' ? taskRow(r, q) : projectRow(r, q); }

function select(options, value, onchange, label) {
  const s = h('select', { 'aria-label': label, onchange: () => onchange(s.value) }, options.map(([v, l]) => h('option', { value: v }, l)));
  s.value = value ?? '';
  return s;
}
function projectSelect(value, onchange, emptyLabel = 'Không thuộc Project') {
  const opts = [['', emptyLabel], ...liveProjects().map(p => [p.id, p.name || '(chưa đặt tên)'])];
  if (value && !opts.some(o => o[0] === value)) { const p = get('project', value); if (p && alive(p)) opts.push([p.id, p.name + ' (lưu trữ)']); }
  return select(opts, value || '', onchange, 'Project');
}
function field(label, control, extra) { return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, extra); }
function autoGrow(ta) { const f = () => { ta.style.height = 'auto'; ta.style.height = Math.max(ta.scrollHeight, 44) + 'px'; }; ta.addEventListener('input', f); requestAnimationFrame(f); return ta; }

// Nháp: ghi ngay vào localStorage (đồng bộ) để tắt app đột ngột không mất chữ; IndexedDB lưu sau 500 ms.
const pendingSaves = new Set();
function draftSaver(type, id) {
  const key = `draft:${type}:${id}`;
  let draft = {};
  const save = debounce(async () => {
    const changes = draft; draft = {};
    await db.update(type, id, changes);
    localStorage.removeItem(key);
    pendingSaves.delete(save);
  }, 500);
  return (changes) => {
    Object.assign(draft, changes);
    try { localStorage.setItem(key, JSON.stringify({ at: new Date().toISOString(), changes: draft })); } catch {}
    pendingSaves.add(save);
    save();
  };
}
function flushAll() { for (const s of [...pendingSaves]) s.flush(); }
async function recoverDrafts() {
  const keys = Object.keys(localStorage).filter(k => k.startsWith('draft:') && k !== 'draft:capture');
  for (const k of keys) {
    try {
      const [, type, id] = k.split(':');
      const { at, changes } = JSON.parse(localStorage.getItem(k));
      const rec = get(type, id);
      if (rec && !rec.purged && at > rec.updatedAt) await db.update(type, id, changes);
    } catch {}
    localStorage.removeItem(k);
  }
}

function detailHeader(rec, actions) {
  return h('div', { class: 'detail-head' },
    h('button', { class: 'icon-btn back-btn', type: 'button', 'aria-label': 'Quay lại', onclick: back }, svg(ICON.back)),
    h('span', { class: 'detail-kind' }, TYPE_LABEL[rec.type], rec.archivedAt && ' · đã lưu trữ', rec.deletedAt && ' · trong Thùng rác'),
    h('div', { class: 'spacer' }), ...actions);
}
function moreMenu(rec) {
  return h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Thêm thao tác', onclick: async () => {
    const opts = [];
    if (rec.deletedAt) opts.push({ value: 'restore', label: 'Khôi phục từ Thùng rác' });
    else {
      opts.push(rec.archivedAt ? { value: 'unarchive', label: 'Bỏ lưu trữ' } : { value: 'archive', label: 'Lưu trữ' });
      opts.push({ value: 'trash', label: 'Xoá (vào Thùng rác)' });
    }
    const a = await pick(recTitle(rec), opts);
    if (!a) return;
    if (a === 'archive') { await db.archive(rec.type, rec.id); toast('Đã lưu trữ', { label: 'Hoàn tác', run: () => db.unarchive(rec.type, rec.id) }); }
    if (a === 'unarchive') { await db.unarchive(rec.type, rec.id); toast('Đã bỏ lưu trữ'); }
    if (a === 'restore') { await db.restore(rec.type, rec.id); toast('Đã khôi phục'); }
    if (a === 'trash') {
      await db.trash(rec.type, rec.id);
      toast('Đã chuyển vào Thùng rác', { label: 'Hoàn tác', run: () => db.restore(rec.type, rec.id) });
      if (!WIDE.matches) back(); else go('#/' + state.view, true);
    }
  } }, svg(ICON.more));
}

function linksBlock(rec) {
  const items = db.linksOf(rec.id).map(x => get(x.type, x.id));
  const wrap = h('section', { class: 'group links' },
    h('h2', { class: 'group-title' }, 'Liên kết', h('span', { class: 'count' }, items.length || null),
      h('button', { class: 'btn small ghost', type: 'button', onclick: () => linkPicker(rec) }, svg(ICON.link), 'Thêm liên kết')),
    items.length ? h('div', { class: 'link-list' }, items.map(it => h('div', { class: 'link-item' },
      h('span', { class: 'type-tag t-' + it.type }, TYPE_LABEL[it.type]),
      h('a', { href: `#/${ROUTE_OF[it.type]}/${it.id}`, class: 'link-title' + (it.archivedAt ? ' muted' : '') }, recTitle(it)),
      it.type === 'task' && statusChip(it.status),
      h('button', { class: 'icon-btn small', type: 'button', 'aria-label': 'Bỏ liên kết', onclick: async () => { await db.unlink(rec.id, it.id); toast('Đã bỏ liên kết'); } }, svg(ICON.x)))))
      : h('p', { class: 'muted small' }, 'Chưa liên kết với Note, Task hay Project nào.'));
  return wrap;
}
function linkPicker(rec) {
  return modal({
    title: 'Liên kết với…', sheet: true,
    body: close => {
      const res = h('div', { class: 'pick-results' });
      const run = () => {
        clear(res);
        const q = input.value.trim();
        const existing = new Set(db.linksOf(rec.id).map(x => x.id));
        let list = q ? search(q, { types: ['note', 'task', 'project'], limit: 30 })
          : [...S.tasks.values(), ...S.notes.values(), ...S.projects.values()].filter(active).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 15);
        list = list.filter(r => r.id !== rec.id && !existing.has(r.id));
        if (!list.length) res.append(h('p', { class: 'muted small' }, q ? 'Không tìm thấy.' : 'Chưa có mục nào khác.'));
        for (const r of list) res.append(h('button', { type: 'button', class: 'pick-item', onclick: async () => { await db.link(rec.type, rec.id, r.type, r.id); close(true); toast('Đã liên kết'); } },
          h('span', { class: 'type-tag t-' + r.type }, TYPE_LABEL[r.type]), h('span', null, q ? highlight(recTitle(r), q) : recTitle(r))));
      };
      const input = h('input', { type: 'search', placeholder: 'Tìm Note, Task, Project…', autofocus: true, oninput: run });
      run();
      return h('div', null, input, res);
    },
  });
}

// ---------- Ghi nhanh ----------
function openCapture() {
  if (document.querySelector('.capture')) return;
  const ta = h('textarea', { class: 'capture-input', placeholder: 'Ghi nhanh… (dòng đầu là tiêu đề nếu lưu thành Task)', 'aria-label': 'Nội dung ghi nhanh' });
  ta.value = localStorage.getItem('draft:capture') || '';
  ta.addEventListener('input', () => { try { localStorage.setItem('draft:capture', ta.value); } catch {} });
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
  const save = async (asTask) => {
    const text = ta.value.trim();
    if (!text) { close(); return; }
    let rec;
    if (asTask) {
      const lines = text.split('\n');
      rec = await db.create('task', { title: lines[0].trim().slice(0, 300), description: lines.slice(1).join('\n').trim() });
    } else rec = await db.create('note', { body: text, source: 'manual' });
    localStorage.removeItem('draft:capture');
    close();
    toast(asTask ? 'Đã lưu Task vào Inbox' : 'Đã lưu vào Inbox', { label: 'Mở', run: () => openRec(rec) });
  };
  const onKey = e => {
    if (e.key === 'Escape') close();
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(e.shiftKey); }
  };
  const wrap = h('div', { class: 'capture', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Ghi nhanh' },
    h('div', { class: 'capture-box' },
      h('div', { class: 'capture-head' }, h('strong', null, 'Ghi nhanh'), h('span', { class: 'muted small hide-mobile' }, 'Ctrl+Enter lưu Note · Ctrl+Shift+Enter lưu Task'),
        h('div', { class: 'spacer' }), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Đóng (giữ nháp)', onclick: close }, svg(ICON.x))),
      ta,
      h('div', { class: 'capture-actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => save(true) }, svg(ICON.task), 'Lưu thành Task'),
        h('button', { class: 'btn primary', type: 'button', onclick: () => save(false) }, svg(ICON.note), 'Lưu Note'))));
  document.body.appendChild(wrap);
  document.addEventListener('keydown', onKey);
  ta.focus(); // gọi đồng bộ trong thao tác bấm để bàn phím Android bật lên
  ta.setSelectionRange(ta.value.length, ta.value.length);
}

// ---------- Màn danh sách ----------
const LIST_VIEWS = {
  today(el) {
    const today = localDate();
    const tasks = [...S.tasks.values()].filter(t => active(t) && !isClosed(t));
    const overdue = tasks.filter(t => t.dueDate && t.dueDate < today).sort(byDue);
    const dueToday = tasks.filter(t => t.dueDate === today).sort(byPrio);
    const doing = tasks.filter(t => t.status === 'IN_PROGRESS' && !(t.dueDate && t.dueDate <= today)).sort(byDue);
    const inboxNotes = [...S.notes.values()].filter(n => active(n) && isInboxNote(n)).length;
    const inboxTasks = tasks.filter(t => t.status === 'INBOX').length;
    const stat = (n, label, cls, onclick) => h('button', { type: 'button', class: 'stat ' + cls, onclick }, h('b', null, n), h('span', null, label));
    el.append(h('div', { class: 'view-pad' },
      backupBanner(),
      h('p', { class: 'greet' }, new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric' })),
      h('div', { class: 'stats' },
        stat(overdue.length, 'Quá hạn', overdue.length ? 'warn' : '', () => document.getElementById('sec-overdue')?.scrollIntoView({ behavior: 'smooth' })),
        stat(dueToday.length, 'Hôm nay', '', () => document.getElementById('sec-today')?.scrollIntoView({ behavior: 'smooth' })),
        stat(doing.length + tasks.filter(t => t.status === 'IN_PROGRESS' && t.dueDate && t.dueDate <= today).length, 'Đang làm', '', () => { state.taskTab = 'all'; state.taskFilter = { status: 'IN_PROGRESS', priority: '', project: '' }; go('#/tasks'); }),
        stat(inboxNotes + inboxTasks, 'Inbox', '', () => { state.noteFilter = { mode: 'inbox', tag: '', project: '' }; go('#/notes'); })),
      overdue.length > 0 && h('div', { id: 'sec-overdue' }, section('Quá hạn', overdue.length, overdue.map(t => taskRow(t)))),
      h('div', { id: 'sec-today' }, section('Đến hạn hôm nay', dueToday.length, dueToday.length ? dueToday.map(t => taskRow(t)) : h('p', { class: 'muted small pad' }, 'Không có việc đến hạn hôm nay.'))),
      doing.length > 0 && section('Đang làm', doing.length, doing.map(t => taskRow(t))),
      (inboxNotes + inboxTasks) > 0 && section('Inbox chưa phân loại', null,
        h('div', { class: 'inbox-links' },
          h('a', { href: '#/notes', onclick: () => { state.noteFilter = { mode: 'inbox', tag: '', project: '' }; } }, `${inboxNotes} ghi chú`),
          h('a', { href: '#/tasks', onclick: () => { state.taskTab = 'all'; state.taskFilter = { status: 'INBOX', priority: '', project: '' }; } }, `${inboxTasks} việc ở trạng thái Inbox`))),
      !tasks.length && !inboxNotes && empty('Chưa có gì cần làm.', 'Bấm nút ＋ ở giữa để ghi nhanh.'),
    ));
  },

  notes(el) {
    const f = state.noteFilter;
    const tags = [...new Set([...S.notes.values()].filter(active).flatMap(n => n.tags || []))].sort((a, b) => a.localeCompare(b, 'vi'));
    const list = h('div', { class: 'rows' });
    const fill = () => {
      clear(list);
      let notes = [...S.notes.values()].filter(active);
      if (f.mode === 'inbox') notes = notes.filter(isInboxNote);
      if (f.mode === 'pinned') notes = notes.filter(n => n.pinned);
      if (f.tag) notes = notes.filter(n => (n.tags || []).includes(f.tag));
      if (f.project) notes = notes.filter(n => n.projectId === f.project);
      notes.sort((a, b) => (b.pinned - a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
      list.append(...(notes.length ? notes.map(n => noteRow(n)) : [empty(f.mode === 'inbox' ? 'Inbox trống.' : 'Chưa có ghi chú nào.', 'Ghi chú không có Project và tag sẽ nằm ở Inbox.')]));
    };
    const seg = (mode, label) => h('button', { type: 'button', class: 'seg' + (f.mode === mode ? ' on' : ''), onclick: () => { f.mode = mode; renderList(); } }, label);
    el.append(
      h('div', { class: 'toolbar' },
        h('div', { class: 'segs' }, seg('all', 'Tất cả'), seg('inbox', 'Inbox'), seg('pinned', 'Đã ghim')),
        h('div', { class: 'filters' },
          select([['', 'Mọi tag'], ...tags.map(t => [t, '#' + t])], f.tag, v => { f.tag = v; renderList(); }, 'Lọc theo tag'),
          projectSelect(f.project, v => { f.project = v; renderList(); }, 'Mọi Project')),
        h('button', { class: 'btn primary small', type: 'button', onclick: newNote }, svg(ICON.plus), 'Note mới')),
      list);
    fill();
  },

  tasks(el) {
    const f = state.taskFilter;
    const today = localDate(), in7 = addDays(today, 7);
    let tasks = [...S.tasks.values()].filter(active);
    const tab = state.taskTab;
    if (tab === 'today') tasks = tasks.filter(t => !isClosed(t) && t.dueDate && t.dueDate <= today);
    if (tab === 'upcoming') tasks = tasks.filter(t => !isClosed(t) && t.dueDate && t.dueDate > today && t.dueDate <= in7);
    if (tab === 'waiting') tasks = tasks.filter(t => t.status === 'WAITING');
    if (tab === 'all' && !state.showDone && !['COMPLETED', 'CANCELLED'].includes(f.status)) tasks = tasks.filter(t => !isClosed(t));
    if (f.status) tasks = tasks.filter(t => t.status === f.status);
    if (f.priority) tasks = tasks.filter(t => t.priority === f.priority);
    if (f.project) tasks = tasks.filter(t => t.projectId === f.project);
    tasks.sort((a, b) => (isClosed(a) - isClosed(b)) || byDue(a, b) || byPrio(a, b));
    const tabBtn = (v, label) => h('button', { type: 'button', class: 'seg' + (tab === v ? ' on' : ''), onclick: () => { state.taskTab = v; renderList(); } }, label);
    el.append(
      h('div', { class: 'toolbar' },
        h('div', { class: 'segs' }, tabBtn('today', 'Hôm nay'), tabBtn('upcoming', 'Sắp tới'), tabBtn('all', 'Tất cả'), tabBtn('waiting', 'Chờ')),
        h('div', { class: 'filters' },
          select([['', 'Mọi trạng thái'], ...STATUSES.map(s => [s, STATUS_LABEL[s]])], f.status, v => { f.status = v; renderList(); }, 'Lọc trạng thái'),
          select([['', 'Mọi ưu tiên'], ['high', 'Cao'], ['medium', 'Trung bình'], ['low', 'Thấp']], f.priority, v => { f.priority = v; renderList(); }, 'Lọc ưu tiên'),
          projectSelect(f.project, v => { f.project = v; renderList(); }, 'Mọi Project')),
        tab === 'all' && h('label', { class: 'toggle' }, h('input', { type: 'checkbox', checked: state.showDone, onchange: e => { state.showDone = e.target.checked; renderList(); } }), 'Hiện việc đã xong/huỷ'),
        h('button', { class: 'btn primary small', type: 'button', onclick: () => newTask() }, svg(ICON.plus), 'Task mới')),
      h('p', { class: 'hint muted small' }, 'Vuốt phải: hoàn thành · Vuốt trái: đổi trạng thái'),
      h('div', { class: 'rows' }, tasks.length ? tasks.map(t => taskRow(t)) : empty(
        tab === 'today' ? 'Không có việc đến hạn hoặc quá hạn.' : tab === 'upcoming' ? 'Không có việc nào đến hạn trong 7 ngày tới.' : tab === 'waiting' ? 'Không có việc nào đang chờ.' : 'Không có việc nào khớp bộ lọc.')));
  },

  projects(el) {
    const f = state.projectFilter;
    let ps = [...S.projects.values()].filter(active);
    if (f !== 'all') ps = ps.filter(p => p.status === f);
    ps.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    const seg = (v, label) => h('button', { type: 'button', class: 'seg' + (f === v ? ' on' : ''), onclick: () => { state.projectFilter = v; renderList(); } }, label);
    el.append(
      h('div', { class: 'toolbar' },
        h('div', { class: 'segs' }, seg('active', 'Đang chạy'), seg('on_hold', 'Tạm dừng'), seg('done', 'Xong'), seg('all', 'Tất cả')),
        h('button', { class: 'btn primary small', type: 'button', onclick: newProject }, svg(ICON.plus), 'Project mới')),
      h('div', { class: 'rows' }, ps.length ? ps.map(p => projectRow(p)) : empty('Chưa có Project nào.', 'Project gom các Note và Task cùng một mục tiêu.')));
  },

  search(el) {
    const res = h('div', { class: 'search-results' });
    const input = h('input', { type: 'search', class: 'search-input', placeholder: 'Tìm trong Note, Task, Project, tiến độ… (không cần dấu)', value: state.q, 'aria-label': 'Từ khoá' });
    const run = () => {
      state.q = input.value;
      history.replaceState(null, '', '#/search' + (state.q ? '?q=' + encodeURIComponent(state.q) : ''));
      clear(res);
      const q = state.q.trim();
      if (!q) { res.append(h('p', { class: 'muted small pad' }, 'Gõ “hop dong” cũng tìm ra “hợp đồng”.')); return; }
      const t0 = performance.now();
      const found = search(q, { limit: 200 });
      const ms = Math.round(performance.now() - t0);
      const groups = { note: [], task: [], project: [], log: [] };
      for (const r of found) groups[r.type].push(r);
      res.append(h('p', { class: 'muted small pad' }, `${found.length} kết quả · ${ms} ms`));
      const names = { note: 'Notes', task: 'Tasks', project: 'Projects', log: 'Progress Log' };
      for (const k of ['task', 'note', 'project', 'log']) {
        if (!groups[k].length) continue;
        res.append(section(names[k], groups[k].length, groups[k].map(r => k === 'log' ? logResult(r, q) : rowFor(r, q))));
      }
      if (!found.length) res.append(empty('Không tìm thấy.', 'Thử từ khoá ngắn hơn.'));
    };
    input.addEventListener('input', run);
    el.append(h('div', { class: 'view-pad' }, input, res));
    run();
    requestAnimationFrame(() => input.focus());
    return run;
  },

  settings(el) {
    const themeSel = select([['auto', 'Theo máy'], ['light', 'Sáng'], ['dark', 'Tối']], settings.theme || 'auto', async v => { await db.setSetting('theme', v); applyTheme(); }, 'Giao diện');
    const storageInfo = h('p', { class: 'muted small' }, 'Đang đo…');
    (async () => {
      try {
        const est = await navigator.storage?.estimate?.();
        const persisted = await navigator.storage?.persisted?.();
        storageInfo.textContent = (est ? `Đã dùng ${(est.usage / 1024 / 1024).toFixed(2)} MB. ` : '') +
          (persisted ? 'Trình duyệt đã cấp lưu trữ bền vững (không tự xoá khi thiếu dung lượng).' : 'Chưa được cấp lưu trữ bền vững: trình duyệt có thể xoá dữ liệu khi máy thiếu dung lượng. Cài app lên màn hình chính để tăng khả năng được cấp.');
      } catch { storageInfo.textContent = ''; }
    })();
    const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: e => importFile(e.target.files[0]) });
    const last = settings.lastExportAt;
    el.append(h('div', { class: 'view-pad settings' },
      section('Giao diện', null, field('Chế độ màu', themeSel)),
      section('Sao lưu', null,
        h('p', { class: 'small' }, 'Dữ liệu chỉ nằm trong trình duyệt của máy này. Xoá dữ liệu Chrome hoặc gỡ app là mất, nên hãy xuất file JSON định kỳ và cất lên Drive/máy khác. Đồng bộ Google Drive tự động sẽ có ở đợt 2.'),
        h('p', { class: 'muted small' }, last ? `Lần xuất gần nhất: ${fmtDateTime(last)}` : 'Chưa xuất lần nào.'),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn primary', type: 'button', onclick: exportFile }, 'Xuất JSON'),
          h('button', { class: 'btn', type: 'button', onclick: () => fileInput.click() }, 'Nhập JSON'), fileInput),
        h('p', { class: 'muted small' }, 'Nhập là gộp: bản ghi nào mới hơn thì giữ, không xoá gì đang có.')),
      section('Dữ liệu', null,
        h('div', { class: 'btn-row' }, h('a', { class: 'btn', href: '#/archive' }, 'Mục đã lưu trữ'), h('a', { class: 'btn', href: '#/trash' }, 'Thùng rác')),
        storageInfo),
      section('Phím tắt (Windows)', null, h('p', { class: 'small' }, 'Alt+N: ghi nhanh · Ctrl+K hoặc /: tìm kiếm · Ctrl+Enter: lưu ghi nhanh thành Note · Ctrl+Shift+Enter: lưu thành Task')),
      section('Thông tin', null, h('p', { class: 'muted small' }, `Personal Hub ${APP_VERSION} · Đợt 1 (offline) · Mã thiết bị ${settings.deviceId.slice(0, 8)}`)),
    ));
  },

  trash(el) {
    const items = allRecs().filter(r => !r.purged && r.deletedAt).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
    const cutoff = new Date(Date.now() - 30 * 864e5).toISOString();
    const old = items.filter(r => r.deletedAt < cutoff);
    el.append(h('div', { class: 'view-pad' },
      h('p', { class: 'small' }, 'Mục đã xoá nằm đây cho tới khi bạn xoá vĩnh viễn. App không tự dọn. Progress Log của việc bị xoá vĩnh viễn vẫn được giữ.'),
      old.length > 0 && h('button', { class: 'btn danger', type: 'button', onclick: async () => {
        if (await confirmBox('Dọn Thùng rác', `Xoá vĩnh viễn ${old.length} mục đã nằm trong Thùng rác quá 30 ngày? Không hoàn tác được.`, 'Xoá vĩnh viễn', true)) {
          for (const r of old) await db.purge(r.type, r.id);
          toast(`Đã xoá vĩnh viễn ${old.length} mục`);
        }
      } }, `Dọn ${old.length} mục quá 30 ngày`),
      h('div', { class: 'rows' }, items.length ? items.map(r => h('div', { class: 'row static' },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title' }, h('span', { class: 'type-tag t-' + r.type }, TYPE_LABEL[r.type]), recTitle(r)),
          h('div', { class: 'row-meta muted small' }, 'Xoá lúc ' + fmtDateTime(r.deletedAt))),
        h('div', { class: 'row-actions' },
          h('button', { class: 'btn small', type: 'button', onclick: async () => { await db.restore(r.type, r.id); toast('Đã khôi phục'); } }, 'Khôi phục'),
          h('button', { class: 'btn small danger', type: 'button', onclick: async () => {
            if (await confirmBox('Xoá vĩnh viễn', `“${recTitle(r)}” sẽ bị xoá vĩnh viễn, không hoàn tác được.`, 'Xoá vĩnh viễn', true)) { await db.purge(r.type, r.id); toast('Đã xoá vĩnh viễn'); }
          } }, 'Xoá vĩnh viễn'))))
        : empty('Thùng rác trống.'))));
  },

  archive(el) {
    const items = allRecs().filter(r => alive(r) && r.archivedAt).sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
    el.append(h('div', { class: 'view-pad' },
      h('p', { class: 'small' }, 'Mục lưu trữ không hiện trong danh sách thường nhưng vẫn tìm thấy bằng Tìm kiếm.'),
      h('div', { class: 'rows' }, items.length ? items.map(r => h('div', { class: 'row static' },
        h('div', { class: 'row-main', onclick: () => openRec(r) },
          h('div', { class: 'row-title' }, h('span', { class: 'type-tag t-' + r.type }, TYPE_LABEL[r.type]), recTitle(r)),
          h('div', { class: 'row-meta muted small' }, 'Lưu trữ lúc ' + fmtDateTime(r.archivedAt))),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn small', type: 'button', onclick: async () => { await db.unarchive(r.type, r.id); toast('Đã bỏ lưu trữ'); } }, 'Bỏ lưu trữ'))))
        : empty('Chưa lưu trữ mục nào.'))));
  },
};

// Bỏ ký hiệu Markdown khi hiện đoạn trích
const plain = s => (s || '').split('\n').map(l => l.replace(/^\s*(>\s?)*(\[!\w+\]\s*)?(#{1,3}\s+|[-*+]\s+(\[[ xX]\]\s*)?|\d+[.)]\s+)?/, '').replace(/^\s*([-*_])(\s*\1){2,}\s*$/, '')).filter(Boolean).join(' · ').replace(/\*+|~~|`/g, '');
const allRecs = () => [...S.notes.values(), ...S.tasks.values(), ...S.projects.values()];
const isInboxNote = n => !n.projectId && !(n.tags || []).length;
const PRIO_ORDER = { high: 0, medium: 1, low: 2 };
const byPrio = (a, b) => (PRIO_ORDER[a.priority] ?? 1) - (PRIO_ORDER[b.priority] ?? 1);
const byDue = (a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999');

function logResult(l, q) {
  const t = get('task', l.taskId);
  return h('div', { class: 'row', role: 'link', tabindex: '0', onclick: () => t && openRec(t) },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, t ? t.title || '(Việc chưa đặt tên)' : '(Việc đã xoá vĩnh viễn)'),
      h('div', { class: 'row-snippet' }, snippet([l.done, l.remaining, l.blockers].filter(Boolean).join(' · '), q)),
      h('div', { class: 'row-meta muted small' }, fmtDateTime(l.at))));
}

function backupBanner() {
  const n = db.counts();
  if (!n) return null;
  const last = settings.lastExportAt;
  const days = last ? (Date.now() - new Date(last).getTime()) / 864e5 : Infinity;
  if (days < 7) return null;
  return h('div', { class: 'banner' }, h('span', null, last ? `Đã ${Math.floor(days)} ngày chưa sao lưu.` : 'Bạn chưa sao lưu lần nào.', ' Dữ liệu chỉ nằm trên máy này.'),
    h('button', { class: 'btn small primary', type: 'button', onclick: exportFile }, 'Xuất JSON'));
}

async function newNote(fields = {}) {
  const n = await db.create('note', { projectId: state.view === 'notes' ? state.noteFilter.project || null : null, ...fields });
  openRec(n);
  requestAnimationFrame(() => els.detail.querySelector('.note-title')?.focus());
}
async function newTask(fields = {}) {
  const t = await db.create('task', { projectId: state.view === 'tasks' ? state.taskFilter.project || null : null, ...fields });
  openRec(t);
  requestAnimationFrame(() => els.detail.querySelector('.task-title')?.focus());
}
async function newProject() {
  const name = await modal({
    title: 'Project mới',
    body: close => {
      const i = h('input', { type: 'text', placeholder: 'Tên project', autofocus: true, onkeydown: e => { if (e.key === 'Enter' && i.value.trim()) close(i.value.trim()); } });
      return h('div', null, i, h('div', { class: 'modal-actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => close(null) }, 'Huỷ'),
        h('button', { class: 'btn primary', type: 'button', onclick: () => i.value.trim() && close(i.value.trim()) }, 'Tạo')));
    },
  });
  if (!name) return;
  const p = await db.create('project', { name, startDate: localDate() });
  openRec(p);
}

// ---------- Màn chi tiết ----------
const DETAIL_VIEWS = {
  note(el, n) {
    const save = draftSaver('note', n.id);
    let mode = n.body.trim() ? 'view' : 'edit';
    const title = h('input', { type: 'text', class: 'note-title big-input', placeholder: 'Tiêu đề (không bắt buộc)', value: n.title, 'aria-label': 'Tiêu đề',
      oninput: () => save({ title: title.value }) });
    const bodyWrap = h('div', { class: 'note-body' });
    let ta;
    const showBody = () => {
      document.documentElement.classList.remove('kb-edit');
      clear(bodyWrap);
      const cur = get('note', n.id);
      const body = ta ? ta.value : cur.body;
      if (mode === 'edit') {
        ta = autoGrow(h('textarea', { class: 'body-input', placeholder: 'Nội dung… Dùng thanh công cụ bên dưới để đậm, gạch đầu dòng, checklist…', 'aria-label': 'Nội dung' }));
        ta.value = body;
        ta.addEventListener('input', () => save({ body: ta.value }));
        bodyWrap.append(ta, attachEditor(ta));
      } else {
        ta = null;
        const md = renderMarkdown(body, { onToggle: (idx, done) => { const nb = toggleLine(get('note', n.id).body, idx, done); db.update('note', n.id, { body: nb }); } });
        md.addEventListener('click', e => {
          if (e.target.closest('a, input, label')) return;
          if (window.getSelection().toString()) return;
          mode = 'edit'; showBody(); ta.focus();
        });
        bodyWrap.append(body.trim() ? md : h('p', { class: 'muted' }, 'Chạm để viết…'));
      }
      modeBtn.textContent = mode === 'edit' ? 'Xem' : 'Sửa';
    };
    const modeBtn = h('button', { class: 'btn small ghost', type: 'button', onclick: () => { flushAll(); mode = mode === 'edit' ? 'view' : 'edit'; showBody(); if (ta) ta.focus(); } });
    const toTask = async () => {
      flushAll();
      const cur = get('note', n.id);
      let sel = '';
      if (ta && ta.selectionEnd > ta.selectionStart) sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      else if (!ta) { const s = window.getSelection(); if (s && bodyWrap.contains(s.anchorNode)) sel = s.toString(); }
      sel = sel.trim();
      const src = sel || [cur.title, cur.body].filter(Boolean).join('\n');
      if (!src.trim()) { toast('Ghi chú đang trống'); return; }
      const lines = src.split('\n').map(x => x.replace(/^\s*([-*]\s+(\[[ xX]\]\s*)?|\d+[.)]\s+)/, '').trim()).filter(Boolean);
      const t = await db.create('task', { title: (sel ? lines[0] : (cur.title || lines[0])).slice(0, 300), description: sel ? lines.slice(1).join('\n') : cur.body, projectId: cur.projectId });
      await db.link('note', n.id, 'task', t.id);
      toast(sel ? 'Đã tạo Task từ đoạn đã chọn' : 'Đã tạo Task từ ghi chú', { label: 'Mở', run: () => openRec(t) });
    };
    const tagsInput = h('input', { type: 'text', class: 'tags-input', placeholder: 'tag1, tag2', value: (n.tags || []).join(', '), list: 'tag-list', 'aria-label': 'Tag',
      onchange: () => db.update('note', n.id, { tags: [...new Set(tagsInput.value.split(',').map(s => s.trim().replace(/^#/, '')).filter(Boolean))] }) });
    const allTags = [...new Set([...S.notes.values()].filter(alive).flatMap(x => x.tags || []))];
    el.append(
      detailHeader(n, [
        h('button', { class: 'icon-btn' + (n.pinned ? ' on' : ''), type: 'button', 'aria-label': n.pinned ? 'Bỏ ghim' : 'Ghim', title: n.pinned ? 'Bỏ ghim' : 'Ghim', onclick: () => db.update('note', n.id, { pinned: !n.pinned }) }, svg(ICON.pin)),
        h('button', { class: 'btn small', type: 'button', title: 'Chọn một đoạn rồi bấm để tạo Task từ đoạn đó', onclick: toTask }, svg(ICON.toTask), 'Tạo Task'),
        moreMenu(n)]),
      h('div', { class: 'view-pad' },
        title,
        h('div', { class: 'meta-grid' },
          field('Project', projectSelect(n.projectId, v => db.update('note', n.id, { projectId: v || null }))),
          field('Tag', tagsInput, h('datalist', { id: 'tag-list' }, allTags.map(t => h('option', { value: t }))))),
        h('div', { class: 'body-head' }, h('span', { class: 'muted small' }, 'Nội dung'), h('div', { class: 'spacer' }), modeBtn),
        bodyWrap,
        h('p', { class: 'muted small' }, 'Mẹo: bôi đen một đoạn rồi bấm “Tạo Task” để chỉ chuyển đoạn đó.'),
        linksBlock(n),
        h('p', { class: 'muted small meta-foot' }, `Tạo ${fmtDateTime(n.createdAt)} · Sửa ${fmtDateTime(n.updatedAt)}`, n.source === 'share' ? ' · Chia sẻ từ app khác' : ''),
      ));
    showBody();
  },

  task(el, t) {
    const save = draftSaver('task', t.id);
    const title = autoGrow(h('textarea', { class: 'task-title big-input', rows: 1, placeholder: 'Tên việc', 'aria-label': 'Tên việc' }));
    title.value = t.title;
    title.addEventListener('input', () => save({ title: title.value.replace(/\n/g, ' ') }));
    title.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } });
    const desc = autoGrow(h('textarea', { class: 'body-input', placeholder: 'Mô tả, ghi chú thêm…', 'aria-label': 'Mô tả' }));
    desc.value = t.description || '';
    desc.addEventListener('input', () => save({ description: desc.value }));
    const prioSeg = h('div', { class: 'segs small' }, ['high', 'medium', 'low'].map(p => h('button', { type: 'button', class: 'seg' + (t.priority === p ? ' on' : ''), onclick: () => db.update('task', t.id, { priority: p }) }, PRIORITY_LABEL[p])));
    const dateInput = (key) => h('input', { type: 'date', value: t[key] || '', onchange: e => db.update('task', t.id, { [key]: e.target.value || null }) });
    const assignees = [...new Set([...S.tasks.values()].filter(alive).map(x => x.assignee).filter(Boolean))];
    const assignee = h('input', { type: 'text', value: t.assignee || '', placeholder: 'Tên (không bắt buộc)', list: 'assignee-list', oninput: e => save({ assignee: e.target.value.trim() }) });
    const checklist = t.checklist || [];
    const setChecklist = cl => db.update('task', t.id, { checklist: cl });
    const newItem = h('input', { type: 'text', placeholder: 'Thêm mục…', 'aria-label': 'Thêm mục checklist', onkeydown: e => {
      if (e.key === 'Enter' && newItem.value.trim()) { setChecklist([...checklist, { text: newItem.value.trim(), done: false }]).then(() => els.detail.querySelector('.cl-new')?.focus()); }
    } });
    newItem.classList.add('cl-new');
    const logs = db.logsOf(t.id);
    const clDone = checklist.filter(c => c.done).length;
    el.append(
      detailHeader(t, [moreMenu(t)]),
      h('div', { class: 'view-pad' },
        title,
        h('div', { class: 'status-line' },
          h('button', { type: 'button', class: 'status-btn ' + STATUS_DOT[t.status], onclick: () => chooseStatus(t) }, h('span', { class: 'dot ' + STATUS_DOT[t.status] }), STATUS_LABEL[t.status], ' ▾'),
          dueChip(t),
          !isClosed(t) && h('button', { class: 'btn small', type: 'button', onclick: () => completeTask(t) }, svg(ICON.check), 'Hoàn thành')),
        h('div', { class: 'progress-box' },
          h('div', { class: 'progress-top' }, h('b', null, t.progress + '%'), h('span', { class: 'muted small' }, 'tiến độ'), h('div', { class: 'spacer' }),
            h('button', { class: 'btn small primary', type: 'button', onclick: () => progressForm(t) }, 'Cập nhật tiến độ')),
          h('div', { class: 'bar' }, h('i', { style: { width: t.progress + '%' } }))),
        h('div', { class: 'meta-grid' },
          field('Ưu tiên', prioSeg),
          field('Project', projectSelect(t.projectId, v => db.update('task', t.id, { projectId: v || null }))),
          field('Bắt đầu', dateInput('startDate')),
          field('Hạn', dateInput('dueDate')),
          field('Người phụ trách', assignee, h('datalist', { id: 'assignee-list' }, assignees.map(a => h('option', { value: a }))))),
        field('Mô tả', desc),
        section('Checklist', checklist.length ? `${clDone}/${checklist.length}` : null,
          h('ul', { class: 'cl' }, checklist.map((c, i) => h('li', { class: c.done ? 'done' : '' },
            h('label', null, h('input', { type: 'checkbox', checked: c.done, onchange: e => setChecklist(checklist.map((x, j) => j === i ? { ...x, done: e.target.checked } : x)) }), h('span', null, c.text)),
            h('button', { class: 'icon-btn small', type: 'button', 'aria-label': 'Xoá mục', onclick: () => setChecklist(checklist.filter((_, j) => j !== i)) }, svg(ICON.x))))),
          newItem),
        section('Progress Log', logs.length || null,
          logs.length ? h('ol', { class: 'timeline' }, logs.map(l => h('li', null,
            h('div', { class: 'tl-head' }, h('b', null, fmtDateTime(l.at)),
              l.statusFrom !== l.statusTo && h('span', null, `${STATUS_LABEL[l.statusFrom]} → ${STATUS_LABEL[l.statusTo]}`),
              l.progressFrom !== l.progressTo && h('span', null, `${l.progressFrom}% → ${l.progressTo}%`)),
            l.done && h('p', null, h('span', { class: 'tl-k' }, 'Đã làm: '), l.done),
            l.remaining && h('p', null, h('span', { class: 'tl-k' }, 'Còn lại: '), l.remaining),
            l.blockers && h('p', { class: 'blocker' }, h('span', { class: 'tl-k' }, 'Vướng mắc: '), l.blockers))))
            : h('p', { class: 'muted small' }, 'Mỗi lần đổi trạng thái, % hoặc bấm “Cập nhật tiến độ” sẽ thêm một dòng ở đây. Log không sửa, không xoá.')),
        linksBlock(t),
        h('p', { class: 'muted small meta-foot' }, `Tạo ${fmtDateTime(t.createdAt)} · Sửa ${fmtDateTime(t.updatedAt)}`),
      ));
  },

  project(el, p) {
    const save = draftSaver('project', p.id);
    const name = h('input', { type: 'text', class: 'big-input', value: p.name, placeholder: 'Tên project', oninput: e => save({ name: e.target.value }) });
    const goal = autoGrow(h('textarea', { class: 'body-input', placeholder: 'Mục tiêu của project…' }));
    goal.value = p.goal || '';
    goal.addEventListener('input', () => save({ goal: goal.value }));
    const st = projectStats(p);
    const tasks = [...S.tasks.values()].filter(t => alive(t) && t.projectId === p.id);
    const notes = [...S.notes.values()].filter(n => alive(n) && n.projectId === p.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const byStatus = STATUSES.map(s => [s, tasks.filter(t => t.status === s).sort(byDue)]).filter(([, l]) => l.length);
    el.append(
      detailHeader(p, [moreMenu(p)]),
      h('div', { class: 'view-pad' },
        name,
        h('div', { class: 'progress-box' },
          h('div', { class: 'progress-top' }, h('b', null, st.pct + '%'), h('span', { class: 'muted small' }, `${st.done}/${st.total} việc hoàn thành (không tính việc đã huỷ)`)),
          h('div', { class: 'bar' }, h('i', { style: { width: st.pct + '%' } }))),
        h('div', { class: 'meta-grid' },
          field('Trạng thái', select(Object.entries(PROJECT_STATUS_LABEL), p.status, v => db.update('project', p.id, { status: v }), 'Trạng thái')),
          field('Bắt đầu', h('input', { type: 'date', value: p.startDate || '', onchange: e => db.update('project', p.id, { startDate: e.target.value || null }) })),
          field('Kết thúc', h('input', { type: 'date', value: p.endDate || '', onchange: e => db.update('project', p.id, { endDate: e.target.value || null }) }))),
        field('Mục tiêu', goal),
        h('section', { class: 'group' },
          h('h2', { class: 'group-title' }, 'Tasks', h('span', { class: 'count' }, tasks.length || null),
            h('button', { class: 'btn small ghost', type: 'button', onclick: () => newTask({ projectId: p.id }) }, svg(ICON.plus), 'Task')),
          byStatus.length ? byStatus.map(([s, l]) => h('div', { class: 'sub-group' }, h('h3', null, STATUS_LABEL[s], ' · ', l.length), l.map(t => taskRow(t))))
            : h('p', { class: 'muted small' }, 'Chưa có việc nào.')),
        h('section', { class: 'group' },
          h('h2', { class: 'group-title' }, 'Notes', h('span', { class: 'count' }, notes.length || null),
            h('button', { class: 'btn small ghost', type: 'button', onclick: () => newNote({ projectId: p.id }) }, svg(ICON.plus), 'Note')),
          notes.length ? notes.map(n => noteRow(n)) : h('p', { class: 'muted small' }, 'Chưa có ghi chú nào.')),
        linksBlock(p),
      ));
  },
};

function progressForm(t) {
  return modal({
    title: 'Cập nhật tiến độ', sheet: true,
    body: close => {
      const status = select(STATUSES.map(s => [s, STATUS_LABEL[s]]), t.status, v => { if (v === 'COMPLETED') { range.value = 100; num.value = 100; } }, 'Trạng thái');
      const num = h('input', { type: 'number', min: 0, max: 100, step: 5, value: t.progress, class: 'num', 'aria-label': '% tiến độ', oninput: () => { range.value = num.value; } });
      const range = h('input', { type: 'range', min: 0, max: 100, step: 5, value: t.progress, 'aria-label': '% tiến độ', oninput: () => { num.value = range.value; } });
      const ta = (ph) => autoGrow(h('textarea', { rows: 2, placeholder: ph }));
      const done = ta('Đã làm được gì?'), remaining = ta('Còn lại gì?'), blockers = ta('Vướng mắc gì? (nếu có)');
      return h('div', { class: 'form' },
        field('Trạng thái', status),
        field('Tiến độ (%)', h('div', { class: 'range-row' }, range, num)),
        field('Đã làm', done), field('Còn lại', remaining), field('Vướng mắc', blockers),
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn', type: 'button', onclick: () => close(null) }, 'Huỷ'),
          h('button', { class: 'btn primary', type: 'button', onclick: async () => {
            await db.updateTaskProgress(t.id, { status: status.value, progress: Number(num.value) || 0, done: done.value, remaining: remaining.value, blockers: blockers.value });
            close(true); toast('Đã ghi tiến độ');
          } }, 'Lưu')));
    },
  });
}

// ---------- Sao lưu ----------
async function exportFile() {
  flushAll();
  const data = db.exportData();
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const name = `personal-hub-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  await db.setSetting('lastExportAt', new Date().toISOString());
  toast('Đã xuất ' + name);
  renderList();
}
async function importFile(file) {
  if (!file) return;
  try {
    const json = JSON.parse(await file.text());
    const plan = db.planImport(json);
    if (!plan.added && !plan.updated) { toast('Không có gì mới trong file này'); return; }
    const ok = await confirmBox('Nhập dữ liệu', `File sao lưu ngày ${fmtDateTime(json.exportedAt)}: thêm ${plan.added}, cập nhật ${plan.updated} bản ghi (mới hơn bản đang có), bỏ qua ${plan.skipped}. Không xoá gì đang có.`, 'Nhập');
    if (!ok) return;
    await db.applyImport(plan);
    toast(`Đã nhập: thêm ${plan.added}, cập nhật ${plan.updated}`);
  } catch (e) {
    modal({ title: 'Không nhập được', body: h('p', null, e.message || String(e)), actions: [{ label: 'Đóng' }] });
  }
}

// ---------- Khởi động ----------
const THEME_NEXT = { auto: 'light', light: 'dark', dark: 'auto' };
const THEME_LABEL = { auto: 'Theo máy', light: 'Sáng', dark: 'Tối' };
async function cycleTheme() {
  const next = THEME_NEXT[settings.theme || 'auto'];
  await db.setSetting('theme', next);
  applyTheme();
  toast('Giao diện: ' + THEME_LABEL[next]);
  if (state.view === 'settings') render();
}
function updateThemeBtn() {
  const b = els.themeBtn; if (!b) return;
  const t = settings.theme || 'auto';
  const lbl = `Giao diện: ${THEME_LABEL[t]} (bấm để đổi)`;
  b.setAttribute('aria-label', lbl); b.title = lbl;
  clear(b).appendChild(svg(t === 'light' ? ICON.sun : t === 'dark' ? ICON.moon : ICON.auto));
}
function applyTheme() {
  updateThemeBtn();
  const t = settings.theme || 'auto';
  if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="theme-color"]').setAttribute('content', dark ? '#14161a' : '#f6f5f1');
}

async function handleShare() {
  const p = new URLSearchParams(location.search);
  if (!p.has('text') && !p.has('title') && !p.has('url')) return;
  history.replaceState(null, '', location.pathname + '#/notes');
  const text = [p.get('text'), p.get('url')].filter(Boolean).join('\n');
  const n = await db.create('note', { title: (p.get('title') || '').slice(0, 300), body: text, source: 'share' });
  history.replaceState(null, '', location.pathname + '#/notes/' + n.id);
  toast('Đã lưu nội dung chia sẻ vào Inbox');
}

async function start() {
  try { await db.open(); } catch (e) {
    document.getElementById('app').textContent = 'Không mở được dữ liệu: ' + (e.message || e);
    return;
  }
  applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  await recoverDrafts();
  buildShell();
  await handleShare();
  window.addEventListener('hashchange', render);
  WIDE.addEventListener('change', render);
  window.addEventListener('pagehide', flushAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushAll(); else { updateBadges(); renderList(); } });
  document.addEventListener('keydown', e => {
    const typing = isEditing(document.activeElement) || document.activeElement?.tagName === 'SELECT';
    if (e.altKey && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); openCapture(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); go('#/search'); }
    else if (e.key === '/' && !typing && !document.querySelector('.overlay, .capture')) { e.preventDefault(); go('#/search'); }
  });
  render();
  if (navigator.storage?.persist) navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
    let had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (had) toast('Đã có bản cập nhật', { label: 'Tải lại', run: () => { flushAll(); location.reload(); } });
      had = true;
    });
  }
  window.__ph = { db, S, search }; // phục vụ kiểm thử
}
start();

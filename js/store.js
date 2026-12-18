// Lớp dữ liệu: IndexedDB là bản chính, giữ một bản sao trong bộ nhớ để danh sách và tìm kiếm chạy nhanh.
import { uuid, nowIso, fold } from './util.js';

const DB_NAME = 'personal-hub';
const DB_VERSION = 1;
export const STORES = ['notes', 'tasks', 'progressLogs', 'projects', 'links'];
export const SCHEMA_VERSION = 1;

export const STATUSES = ['INBOX', 'PLANNED', 'IN_PROGRESS', 'WAITING', 'COMPLETED', 'CANCELLED'];
export const STATUS_LABEL = {
  INBOX: 'Inbox', PLANNED: 'Đã lên kế hoạch', IN_PROGRESS: 'Đang làm',
  WAITING: 'Đang chờ', COMPLETED: 'Hoàn thành', CANCELLED: 'Đã huỷ',
};
export const PRIORITY_LABEL = { high: 'Cao', medium: 'TB', low: 'Thấp' };
export const PROJECT_STATUS_LABEL = { active: 'Đang chạy', on_hold: 'Tạm dừng', done: 'Xong' };
export const isClosed = t => t.status === 'COMPLETED' || t.status === 'CANCELLED';

export const S = { notes: new Map(), tasks: new Map(), progressLogs: new Map(), projects: new Map(), links: new Map() };
export const settings = {};

let db;
const listeners = new Set();
export const onChange = fn => listeners.add(fn);
const emit = (type) => listeners.forEach(fn => fn(type));

function req2p(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
function txDone(tx) { return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('abort')); }); }

export async function open() {
  db = await new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
      if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings', { keyPath: 'key' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('Cơ sở dữ liệu đang bị tab khác giữ. Đóng các tab Personal Hub khác rồi mở lại.'));
  });
  db.onversionchange = () => { db.close(); location.reload(); };
  const tx = db.transaction([...STORES, 'settings'], 'readonly');
  const all = await Promise.all([...STORES, 'settings'].map(s => req2p(tx.objectStore(s).getAll())));
  STORES.forEach((s, i) => { for (const r of all[i]) S[s].set(r.id, r); });
  for (const { key, value } of all[STORES.length]) settings[key] = value;
  if (!settings.deviceId) await setSetting('deviceId', uuid());
}

export async function setSetting(key, value) {
  settings[key] = value;
  const tx = db.transaction('settings', 'readwrite', { durability: 'strict' });
  tx.objectStore('settings').put({ key, value });
  await txDone(tx);
}

async function writeMany(store, recs) {
  const tx = db.transaction(store, 'readwrite', { durability: 'strict' });
  const os = tx.objectStore(store);
  for (const r of recs) os.put(r);
  await txDone(tx);
}

// Cache chuỗi đã bỏ dấu cho tìm kiếm
const foldCache = new Map();
export function folded(rec) {
  const c = foldCache.get(rec.id);
  if (c && c.u === rec.updatedAt) return c.t;
  const t = fold(searchText(rec));
  foldCache.set(rec.id, { u: rec.updatedAt, t });
  return t;
}
function searchText(r) {
  switch (r.type) {
    case 'note': return [r.title, r.body, (r.tags || []).join(' ')].join('\n');
    case 'task': return [r.title, r.description, r.assignee, (r.checklist || []).map(c => c.text).join('\n')].join('\n');
    case 'project': return [r.name, r.goal].join('\n');
    case 'log': return [r.done, r.remaining, r.blockers].join('\n');
    default: return '';
  }
}

function base(type) {
  const t = nowIso();
  return { id: uuid(), type, createdAt: t, updatedAt: t, deviceId: settings.deviceId, deletedAt: null, archivedAt: null };
}
const nfc = s => (typeof s === 'string' ? s.normalize('NFC') : s);
function clean(changes) {
  const o = {};
  for (const [k, v] of Object.entries(changes)) o[k] = Array.isArray(v) ? v.map(x => (typeof x === 'string' ? nfc(x) : x)) : nfc(v);
  return o;
}
const STORE_OF = { note: 'notes', task: 'tasks', project: 'projects', log: 'progressLogs', link: 'links' };
export const storeOf = type => STORE_OF[type];
export const get = (type, id) => S[STORE_OF[type]].get(id);

export async function create(type, fields) {
  const rec = { ...base(type), ...defaults(type), ...clean(fields) };
  S[STORE_OF[type]].set(rec.id, rec);
  await writeMany(STORE_OF[type], [rec]);
  emit(type);
  return rec;
}
function defaults(type) {
  switch (type) {
    case 'note': return { title: '', body: '', tags: [], pinned: false, projectId: null, source: 'manual' };
    case 'task': return { title: '', description: '', status: 'INBOX', priority: 'medium', startDate: null, dueDate: null, progress: 0, assignee: '', projectId: null, checklist: [] };
    case 'project': return { name: '', goal: '', startDate: null, endDate: null, status: 'active' };
    default: return {};
  }
}

export async function update(type, id, changes, { silent = false } = {}) {
  const store = STORE_OF[type];
  const old = S[store].get(id);
  if (!old) return null;
  const rec = { ...old, ...clean(changes), updatedAt: nowIso(), deviceId: settings.deviceId };
  S[store].set(id, rec);
  await writeMany(store, [rec]);
  if (!silent) emit(type);
  return rec;
}

// Đổi trạng thái / % / cập nhật tiến độ: luôn sinh 1 dòng Progress Log (chỉ thêm, không sửa/xoá)
export async function updateTaskProgress(id, { status, progress, done = '', remaining = '', blockers = '' }) {
  const t = S.tasks.get(id);
  if (!t) return;
  const changes = {};
  if (status && status !== t.status) changes.status = status;
  if (changes.status === 'COMPLETED') progress = 100;
  if (progress != null && progress !== t.progress) changes.progress = Math.max(0, Math.min(100, Math.round(progress)));
  const hasText = (done + remaining + blockers).trim();
  if (!Object.keys(changes).length && !hasText) return;
  const log = {
    ...base('log'), taskId: id, at: nowIso(),
    statusFrom: t.status, statusTo: changes.status || t.status,
    progressFrom: t.progress, progressTo: changes.progress ?? t.progress,
    done: nfc(done.trim()), remaining: nfc(remaining.trim()), blockers: nfc(blockers.trim()),
  };
  S.progressLogs.set(log.id, log);
  await writeMany('progressLogs', [log]);
  if (Object.keys(changes).length) await update('task', id, changes, { silent: true });
  emit('task');
}

export const logsOf = taskId => [...S.progressLogs.values()].filter(l => l.taskId === taskId).sort((a, b) => b.at.localeCompare(a.at));

// Xoá mềm vào Thùng rác / lưu trữ / khôi phục
export const trash = (type, id) => update(type, id, { deletedAt: nowIso() });
export const restore = (type, id) => update(type, id, { deletedAt: null });
export const archive = (type, id) => update(type, id, { archivedAt: nowIso() });
export const unarchive = (type, id) => update(type, id, { archivedAt: null });

// Xoá vĩnh viễn: thay bằng tombstone để bản sao lưu cũ không làm bản ghi sống lại. Progress Log được giữ.
export async function purge(type, id) {
  const store = STORE_OF[type];
  const old = S[store].get(id);
  if (!old) return;
  const t = nowIso();
  const tomb = { id, type, purged: true, createdAt: old.createdAt, updatedAt: t, deletedAt: old.deletedAt || t, deviceId: settings.deviceId };
  S[store].set(id, tomb);
  const linkTombs = [];
  for (const l of S.links.values()) {
    if (!l.deletedAt && (l.fromId === id || l.toId === id)) {
      const nl = { ...l, deletedAt: t, updatedAt: t };
      S.links.set(l.id, nl); linkTombs.push(nl);
    }
  }
  await writeMany(store, [tomb]);
  if (linkTombs.length) await writeMany('links', linkTombs);
  emit(type);
}

export const alive = r => r && !r.purged && !r.deletedAt;
export const active = r => alive(r) && !r.archivedAt;

// Liên kết hai chiều
export async function link(fromType, fromId, toType, toId) {
  if (fromId === toId) return;
  if (linksOf(fromId).some(x => x.id === toId)) return;
  await create('link', { fromType, fromId, toType, toId });
}
export async function unlink(aId, bId) {
  for (const l of S.links.values()) {
    if (!l.deletedAt && ((l.fromId === aId && l.toId === bId) || (l.fromId === bId && l.toId === aId))) await update('link', l.id, { deletedAt: nowIso() });
  }
}
export function linksOf(id) {
  const out = [];
  for (const l of S.links.values()) {
    if (l.deletedAt) continue;
    if (l.fromId === id) out.push({ type: l.toType, id: l.toId });
    else if (l.toId === id) out.push({ type: l.fromType, id: l.fromId });
  }
  return out.filter(x => alive(get(x.type, x.id)));
}

// Xuất / nhập JSON
export function exportData() {
  const data = {};
  for (const s of STORES) data[s] = [...S[s].values()];
  return { app: 'personal-hub', schemaVersion: SCHEMA_VERSION, exportedAt: nowIso(), deviceId: settings.deviceId, data };
}

export function planImport(json) {
  if (!json || json.app !== 'personal-hub' || !json.data) throw new Error('File không phải bản sao lưu Personal Hub.');
  if (json.schemaVersion > SCHEMA_VERSION) throw new Error('Bản sao lưu từ phiên bản app mới hơn. Hãy cập nhật app trước.');
  const plan = { put: {}, added: 0, updated: 0, skipped: 0 };
  for (const s of STORES) {
    plan.put[s] = [];
    for (const r of json.data[s] || []) {
      if (!r || typeof r.id !== 'string' || typeof r.updatedAt !== 'string') { plan.skipped++; continue; }
      const cur = S[s].get(r.id);
      if (!cur) { plan.put[s].push(r); plan.added++; }
      else if (s !== 'progressLogs' && r.updatedAt > cur.updatedAt) { plan.put[s].push(r); plan.updated++; }
      else plan.skipped++;
    }
  }
  return plan;
}
export async function applyImport(plan) {
  for (const s of STORES) {
    if (!plan.put[s].length) continue;
    await writeMany(s, plan.put[s]);
    for (const r of plan.put[s]) S[s].set(r.id, r);
  }
  emit('all');
}

export function counts() {
  let n = 0;
  for (const s of ['notes', 'tasks', 'projects']) for (const r of S[s].values()) if (alive(r)) n++;
  return n;
}

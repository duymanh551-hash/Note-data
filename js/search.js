// Tìm kiếm toàn hệ thống, không phân biệt dấu. Quét tuyến tính trên chuỗi đã bỏ dấu (đã cache): vài nghìn bản ghi vẫn < 50 ms.
import { S, alive, folded, get } from './store.js';
import { fold, foldAligned, h } from './util.js';

export function search(q, { limit = 50, types } = {}) {
  const terms = fold(q).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const want = types ? new Set(types) : null;
  const res = [];
  const consider = (rec, titleOf) => {
    if (!alive(rec)) return;
    if (want && !want.has(rec.type)) return;
    const txt = folded(rec);
    for (const t of terms) if (!txt.includes(t)) return;
    const title = fold(titleOf(rec));
    let score = 0;
    for (const t of terms) if (title.includes(t)) score += 10;
    if (rec.archivedAt) score -= 5;
    res.push({ rec, score });
  };
  for (const r of S.notes.values()) consider(r, n => n.title || n.body.slice(0, 80));
  for (const r of S.tasks.values()) consider(r, t => t.title);
  for (const r of S.projects.values()) consider(r, p => p.name);
  for (const r of S.progressLogs.values()) {
    const task = get('task', r.taskId);
    if (task && !alive(task)) continue;
    consider(r, () => '');
  }
  res.sort((a, b) => b.score - a.score || b.rec.updatedAt.localeCompare(a.rec.updatedAt));
  return res.slice(0, limit).map(x => x.rec);
}

// Đoạn trích quanh từ khớp đầu tiên, có tô đậm
export function snippet(text, q, radius = 50) {
  text = (text || '').normalize('NFC');
  const terms = fold(q).split(/\s+/).filter(Boolean);
  const ft = foldAligned(text);
  let pos = -1;
  for (const t of terms) { const p = ft.indexOf(t); if (p >= 0 && (pos < 0 || p < pos)) pos = p; }
  let start = 0, end = Math.min(text.length, radius * 2);
  if (pos > radius) { start = pos - radius; end = Math.min(text.length, pos + radius); }
  const part = text.slice(start, end).replace(/\s+/g, ' ');
  return [start > 0 ? '…' : '', highlight(part, q), end < text.length ? '…' : ''];
}

export function highlight(text, q) {
  text = (text || '').normalize('NFC');
  const terms = fold(q).split(/\s+/).filter(Boolean);
  if (!terms.length) return [text];
  const ft = foldAligned(text);
  const marks = new Array(text.length).fill(false);
  for (const t of terms) {
    let i = 0;
    while ((i = ft.indexOf(t, i)) >= 0) { for (let k = i; k < i + t.length; k++) marks[k] = true; i += t.length; }
  }
  const out = [];
  let buf = '', on = false;
  for (let i = 0; i < text.length; i++) {
    if (marks[i] !== on) { if (buf) out.push(on ? h('mark', null, buf) : buf); buf = ''; on = marks[i]; }
    buf += text[i];
  }
  if (buf) out.push(on ? h('mark', null, buf) : buf);
  return out;
}

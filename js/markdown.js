// Markdown tối giản, dựng DOM trực tiếp (không innerHTML): tiêu đề, đậm, nghiêng, code, list, checklist, link http(s).
import { h } from './util.js';

export function renderMarkdown(src, { onToggle } = {}) {
  const root = h('div', { class: 'md' });
  const lines = (src || '').split('\n');
  let list = null, listType = null, para = [];
  const flushPara = () => { if (para.length) { root.appendChild(h('p', null, inline(para.join('\n')))); para = []; } };
  const closeList = () => { list = null; listType = null; };
  lines.forEach((line, idx) => {
    let m;
    if (!line.trim()) { flushPara(); closeList(); return; }
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
      flushPara(); closeList();
      root.appendChild(h('h' + (m[1].length + 1), null, inline(m[2])));
      return;
    }
    if ((m = line.match(/^\s*[-*]\s+\[([ xX])\]\s?(.*)$/))) {
      flushPara();
      if (listType !== 'check') { list = h('ul', { class: 'checklist' }); listType = 'check'; root.appendChild(list); }
      const done = m[1] !== ' ';
      const cb = h('input', { type: 'checkbox', checked: done, 'aria-label': 'Đánh dấu xong' });
      cb.addEventListener('change', () => onToggle && onToggle(idx, cb.checked));
      list.appendChild(h('li', { class: done ? 'done' : '' }, h('label', null, cb, h('span', null, inline(m[2])))));
      return;
    }
    if ((m = line.match(/^\s*[-*]\s+(.*)$/))) {
      flushPara();
      if (listType !== 'ul') { list = h('ul'); listType = 'ul'; root.appendChild(list); }
      list.appendChild(h('li', null, inline(m[1])));
      return;
    }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
      flushPara();
      if (listType !== 'ol') { list = h('ol'); listType = 'ol'; root.appendChild(list); }
      list.appendChild(h('li', null, inline(m[1])));
      return;
    }
    closeList();
    para.push(line);
  });
  flushPara();
  return root;
}

// Đổi trạng thái checklist ở dòng idx trong mã nguồn
export function toggleLine(src, idx, done) {
  const lines = src.split('\n');
  lines[idx] = lines[idx].replace(/\[([ xX])\]/, done ? '[x]' : '[ ]');
  return lines.join('\n');
}

const TOKEN = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`|https?:\/\/[^\s<>()]+)/g;
function inline(text) {
  const out = [];
  let last = 0, m;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(text))) {
    if (m.index > last) pushText(out, text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**')) out.push(h('strong', null, t.slice(2, -2)));
    else if (t.startsWith('`')) out.push(h('code', null, t.slice(1, -1)));
    else if (t.startsWith('*')) out.push(h('em', null, t.slice(1, -1)));
    else out.push(h('a', { href: t, target: '_blank', rel: 'noopener noreferrer' }, t));
    last = m.index + t.length;
  }
  if (last < text.length) pushText(out, text.slice(last));
  return out;
}
function pushText(out, s) {
  const parts = s.split('\n');
  parts.forEach((p, i) => { if (i) out.push(h('br')); if (p) out.push(p); });
}

// Markdown tối giản, dựng DOM trực tiếp (không innerHTML).
// Hỗ trợ: tiêu đề #/##/###, đậm, nghiêng, gạch ngang ~~ ~~, code, link http(s),
// danh sách -, 1., checklist - [ ] lồng nhiều cấp (thụt 2 dấu cách hoặc Tab),
// trích dẫn >, khối nổi bật > [!NOTE] / [!TIP] / [!IMPORTANT] / [!WARNING] / [!CAUTION], đường kẻ ---.
import { h } from './util.js';

export const CALLOUTS = {
  NOTE: 'Ghi chú', TIP: 'Mẹo', IMPORTANT: 'Quan trọng', WARNING: 'Lưu ý', CAUTION: 'Cảnh báo',
};
const CALLOUT_ICON = { NOTE: 'i', TIP: '✓', IMPORTANT: '!', WARNING: '!', CAUTION: '×' };

const RE_HEAD = /^(#{1,3})\s+(.*)$/;
const RE_HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const RE_QUOTE = /^\s{0,3}>\s?(.*)$/;
// nhóm: 1 thụt lề, 2 ký hiệu, 3 số, 4 dấu checklist, 5 nội dung
const RE_ITEM = /^([ \t]*)([-*+]|(\d+)[.)])\s+(?:\[([ xX])\]\s?)?(.*)$/;

const indentWidth = s => s.replace(/\t/g, '    ').length;

export function renderMarkdown(src, { onToggle } = {}) {
  const root = h('div', { class: 'md' });
  const lines = (src || '').replace(/\r\n?/g, '\n').split('\n').map((text, idx) => ({ text, idx }));
  renderBlocks(root, lines, onToggle);
  return root;
}

function renderBlocks(root, lines, onToggle) {
  let para = [];
  let stack = []; // [{ indent, type, list, li }]
  const flushPara = () => { if (para.length) { root.appendChild(h('p', null, inline(para.join('\n')))); para = []; } };
  const closeList = () => { stack = []; };

  for (let i = 0; i < lines.length; i++) {
    const { text: line, idx } = lines[i];
    let m;
    if (!line.trim()) { flushPara(); closeList(); continue; }

    if ((m = line.match(RE_HEAD))) {
      flushPara(); closeList();
      root.appendChild(h('h' + (m[1].length + 1), null, inline(m[2])));
      continue;
    }
    if (RE_HR.test(line) && !(stack.length && /^\s*[-*]\s/.test(line))) {
      flushPara(); closeList();
      root.appendChild(h('hr'));
      continue;
    }
    if (RE_QUOTE.test(line)) {
      flushPara(); closeList();
      const inner = [];
      while (i < lines.length && (m = lines[i].text.match(RE_QUOTE))) { inner.push({ text: m[1], idx: lines[i].idx }); i++; }
      i--;
      root.appendChild(quoteBlock(inner, onToggle));
      continue;
    }
    if ((m = line.match(RE_ITEM))) {
      flushPara();
      const indent = indentWidth(m[1]);
      const type = m[4] != null ? 'check' : m[3] != null ? 'ol' : 'ul';
      while (stack.length && stack[stack.length - 1].indent > indent) stack.pop();
      let top = stack[stack.length - 1];
      if (top && top.indent === indent && top.type !== type) { stack.pop(); top = stack[stack.length - 1]; }
      if (!top || top.indent < indent) {
        const list = h(type === 'ol' ? 'ol' : 'ul', { class: type === 'check' ? 'checklist' : null });
        if (type === 'ol' && m[3] !== '1') list.setAttribute('start', String(parseInt(m[3], 10)));
        (top ? top.li : root).appendChild(list);
        top = { indent, type, list, li: null };
        stack.push(top);
      }
      let li;
      if (type === 'check') {
        const done = m[4] !== ' ';
        const cb = h('input', { type: 'checkbox', checked: done, 'aria-label': 'Đánh dấu xong' });
        cb.addEventListener('change', () => onToggle && onToggle(idx, cb.checked));
        li = h('li', { class: done ? 'done' : null }, h('label', null, cb, h('span', null, inline(m[5]))));
      } else {
        li = h('li', null, inline(m[5]));
      }
      top.list.appendChild(li);
      top.li = li;
      continue;
    }
    // Dòng thụt lề ngay dưới một mục danh sách: coi là phần tiếp của mục đó
    if (stack.length && /^\s+\S/.test(line)) {
      const li = stack[stack.length - 1].li;
      const target = li.querySelector(':scope > label > span') || li;
      target.append(h('br'), ...inline(line.trim()));
      continue;
    }
    closeList();
    para.push(line);
  }
  flushPara();
}

function quoteBlock(inner, onToggle) {
  const m = inner[0].text.match(/^\s*\[!(\w+)\]\s*(.*)$/);
  const kind = m && m[1].toUpperCase();
  if (kind && CALLOUTS[kind]) {
    const box = h('div', { class: 'callout callout-' + kind.toLowerCase(), role: 'note' },
      h('div', { class: 'callout-title' }, h('span', { class: 'callout-icon', 'aria-hidden': 'true' }, CALLOUT_ICON[kind]), inline(m[2] || CALLOUTS[kind])));
    const body = h('div', { class: 'callout-body' });
    renderBlocks(body, inner.slice(1), onToggle);
    if (body.firstChild) box.appendChild(body);
    return box;
  }
  const q = h('blockquote');
  renderBlocks(q, inner, onToggle);
  return q;
}

// Đổi trạng thái checklist ở dòng idx trong mã nguồn
export function toggleLine(src, idx, done) {
  const lines = src.split('\n');
  lines[idx] = lines[idx].replace(/\[([ xX])\]/, done ? '[x]' : '[ ]');
  return lines.join('\n');
}

const TOKEN = /(\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|`[^`\n]+`|https?:\/\/[^\s<>()]+)/g;
function inline(text) {
  const out = [];
  let last = 0, m;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(text))) {
    if (m.index > last) pushText(out, text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**')) out.push(h('strong', null, t.slice(2, -2)));
    else if (t.startsWith('~~')) out.push(h('s', null, t.slice(2, -2)));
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

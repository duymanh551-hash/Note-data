// Trợ giúp soạn Markdown trong textarea: thanh công cụ gần bàn phím + tự tiếp tục danh sách khi Enter.
// Chỉ chèn ký tự Markdown thuần, không đổi định dạng lưu.
import { h } from './util.js';

const ITEM = /^([ \t]*)([-*+] \[[ xX]\] |[-*+] |(\d+)([.)]) |> )/;
const IND = '  ';

// Thay đoạn [s, e) bằng text, giữ được Hoàn tác (Ctrl+Z) nếu trình duyệt hỗ trợ execCommand.
function replace(ta, s, e, text, selS, selE) {
  ta.focus();
  ta.setSelectionRange(s, e);
  let ok = false;
  try { ok = document.execCommand('insertText', false, text); } catch { ok = false; }
  if (!ok || ta.value.slice(s, s + text.length) !== text) {
    ta.setRangeText(text, s, e, 'end');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
  if (selS != null) ta.setSelectionRange(selS, selE ?? selS);
}

// Vùng các dòng đang chọn (từ đầu dòng đầu đến cuối dòng cuối)
function lineRange(ta) {
  const v = ta.value;
  const s = v.lastIndexOf('\n', ta.selectionStart - 1) + 1;
  let e = v.indexOf('\n', Math.max(ta.selectionEnd - (ta.selectionEnd > ta.selectionStart && v[ta.selectionEnd - 1] === '\n' ? 1 : 0), ta.selectionStart));
  if (e < 0) e = v.length;
  return { s, e, lines: v.slice(s, e).split('\n') };
}

// Đổi từng dòng đã chọn bằng fn, giữ con trỏ tương đối ở cuối
function mapLines(ta, fn) {
  const { s, e, lines } = lineRange(ta);
  const caret = ta.selectionStart, single = ta.selectionStart === ta.selectionEnd && lines.length === 1;
  const out = lines.map(fn).join('\n');
  if (single) {
    const delta = out.length - (e - s);
    replace(ta, s, e, out, Math.max(s, Math.min(s + out.length, caret + delta)));
  } else replace(ta, s, e, out, s, s + out.length);
}

function wrap(ta, mark) {
  const { selectionStart: s, selectionEnd: e, value: v } = ta;
  const sel = v.slice(s, e);
  if (sel.startsWith(mark) && sel.endsWith(mark) && sel.length >= mark.length * 2) {
    replace(ta, s, e, sel.slice(mark.length, -mark.length), s, e - mark.length * 2);
  } else if (v.slice(s - mark.length, s) === mark && v.slice(e, e + mark.length) === mark) {
    replace(ta, s - mark.length, e + mark.length, sel, s - mark.length, e - mark.length);
  } else {
    replace(ta, s, e, mark + sel + mark, s + mark.length, e + mark.length);
  }
}

const stripPrefix = l => l.replace(/^([ \t]*)(?:[-*+] \[[ xX]\] |[-*+] |\d+[.)] |> ?)/, '$1');

function setList(ta, kind) {
  const { lines } = lineRange(ta);
  const isKind = l => kind === 'ul' ? /^[ \t]*[-*+] (?!\[[ xX]\] )/.test(l)
    : kind === 'ol' ? /^[ \t]*\d+[.)] /.test(l)
    : kind === 'check' ? /^[ \t]*[-*+] \[[ xX]\] /.test(l)
    : /^[ \t]*> ?/.test(l);
  const nonEmpty = lines.filter(l => l.trim());
  const allOn = nonEmpty.length > 0 && nonEmpty.every(isKind);
  let n = 0;
  mapLines(ta, l => {
    if (allOn) return stripPrefix(l);
    if (!l.trim() && lines.length > 1) return l;
    const ind = l.match(/^[ \t]*/)[0];
    const body = stripPrefix(l).slice(ind.length);
    const mk = kind === 'ul' ? '- ' : kind === 'ol' ? `${++n}. ` : kind === 'check' ? '- [ ] ' : '> ';
    return ind + mk + body;
  });
}

function heading(ta) {
  mapLines(ta, l => {
    const m = l.match(/^(#{1,3}) /);
    const lvl = m ? m[1].length : 0;
    const body = l.replace(/^#{1,6} /, '');
    return lvl === 0 ? '## ' + body : lvl === 2 ? '### ' + body : lvl === 3 ? body : '## ' + body;
  });
}

function indent(ta, dir) {
  mapLines(ta, l => dir > 0 ? (l.trim() ? IND + l : l) : l.replace(/^( {1,2}|\t)/, ''));
}

function callout(ta) {
  const { s, e, lines } = lineRange(ta);
  const empty = lines.every(l => !l.trim());
  const text = empty ? '> [!NOTE] Lưu ý\n> ' : '> [!NOTE] Lưu ý\n' + lines.map(l => '> ' + l).join('\n');
  replace(ta, s, e, text, s + text.length);
}

// Enter trong danh sách: tạo mục mới cùng loại; mục rỗng thì thoát danh sách.
function onEnter(ta) {
  if (ta.selectionStart !== ta.selectionEnd) return false;
  const v = ta.value, pos = ta.selectionStart;
  const ls = v.lastIndexOf('\n', pos - 1) + 1;
  const line = v.slice(ls, pos);
  const m = line.match(ITEM);
  if (!m) return false;
  if (!line.slice(m[0].length).trim() && v.slice(pos, (v.indexOf('\n', pos) + 1 || v.length + 1) - 1).trim() === '') {
    // Mục rỗng: thụt lề thì lùi một cấp, không thì bỏ ký hiệu
    const le = v.indexOf('\n', pos) < 0 ? v.length : v.indexOf('\n', pos);
    if (m[1].length) { const ni = m[1].replace(/^( {1,2}|\t)/, ''); const t = ni + m[0].slice(m[1].length); replace(ta, ls, le, t, ls + t.length); }
    else replace(ta, ls, le, '', ls);
    return true;
  }
  let mk = m[0].slice(m[1].length);
  if (m[3]) mk = `${parseInt(m[3], 10) + 1}${m[4]} `;
  else mk = mk.replace(/\[[xX]\]/, '[ ]');
  const ins = '\n' + m[1] + mk;
  replace(ta, pos, pos, ins, pos + ins.length);
  return true;
}

const B = (label, title, run, cls = '') => {
  const b = h('button', { type: 'button', class: 'fmt-btn ' + cls, title, 'aria-label': title }, label);
  // Giữ focus ở ô soạn để bàn phím điện thoại không bị đóng
  b.addEventListener('mousedown', e => e.preventDefault());
  b._run = run;
  return b;
};

// Gắn trợ giúp cho textarea, trả về thanh công cụ để đặt ngay dưới ô soạn.
export function attachEditor(ta) {
  ta.addEventListener('beforeinput', e => {
    if ((e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') && !e.isComposing) {
      if (onEnter(ta)) e.preventDefault();
    }
  });
  // Khi đang soạn trên điện thoại: ẩn thanh điều hướng dưới để dành chỗ cho bàn phím + thanh công cụ
  ta.addEventListener('focus', () => document.documentElement.classList.add('kb-edit'));
  ta.addEventListener('blur', () => document.documentElement.classList.remove('kb-edit'));
  ta.addEventListener('keydown', e => {
    if (e.isComposing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && !e.altKey && (e.key === 'b' || e.key === 'B')) { e.preventDefault(); wrap(ta, '**'); }
    else if (mod && !e.shiftKey && !e.altKey && (e.key === 'i' || e.key === 'I')) { e.preventDefault(); wrap(ta, '*'); }
    else if (e.key === 'Tab' && !mod && !e.altKey) {
      // Tab chỉ thụt lề khi đang ở dòng danh sách, để không bẫy phím Tab khi điều hướng
      const { lines } = lineRange(ta);
      if (lines.some(l => ITEM.test(l))) { e.preventDefault(); indent(ta, e.shiftKey ? -1 : 1); }
    }
  });

  const btns = [
    B('B', 'Đậm (Ctrl+B)', () => wrap(ta, '**'), 'b'),
    B('I', 'Nghiêng (Ctrl+I)', () => wrap(ta, '*'), 'i'),
    B('H', 'Tiêu đề (bấm lại để đổi cỡ / bỏ)', () => heading(ta), 'hd'),
    B('•', 'Gạch đầu dòng', () => setList(ta, 'ul')),
    B('1.', 'Danh sách đánh số', () => setList(ta, 'ol')),
    B('☑', 'Checklist', () => setList(ta, 'check')),
    B('⇤', 'Lùi lề (Shift+Tab)', () => indent(ta, -1)),
    B('⇥', 'Thụt lề (Tab)', () => indent(ta, 1)),
    B('❝', 'Trích dẫn', () => setList(ta, 'quote')),
    B('!', 'Khối nổi bật', () => callout(ta), 'co'),
  ];
  const bar = h('div', { class: 'fmt-bar', role: 'toolbar', 'aria-label': 'Định dạng' }, btns);
  bar.addEventListener('click', e => {
    const b = e.target.closest('.fmt-btn');
    if (!b) return;
    b._run();
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  return bar;
}

// Dùng cho kiểm thử
export const _test = { onEnter, setList, indent, heading, wrap, callout };

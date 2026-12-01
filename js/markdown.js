// 의존성 없는 마크다운 파서.
// parseMarkdown(text) → { meta, html } 형태의 순수 함수로, DOM 없이 동작한다.
//
// 보안: 원문 텍스트는 모두 HTML 이스케이프한 뒤 변환하고,
// 링크·이미지 URL은 위험한 스킴을 차단한다.

const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const UNESCAPE_MAP = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
}

function unescapeBasic(value) {
  return value.replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => UNESCAPE_MAP[name]);
}

const BLOCKED_SCHEMES = /^(javascript|vbscript|data|file):/i;

// URL에서 위험한 스킴을 막는다. 제어문자·공백을 지운 뒤 검사해
// "java\tscript:" 같은 우회도 차단한다. 막히면 "#"을 돌려준다.
export function safeUrl(url) {
  const trimmed = String(url).trim();
  const compact = trimmed.replace(/[\u0000- \u007f]+/g, '');
  return BLOCKED_SCHEMES.test(compact) ? '#' : trimmed;
}

export function slugify(text) {
  return String(text)
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/* --------------------------------------------------------------------------
   Front matter
   -------------------------------------------------------------------------- */

function unquote(value) {
  const m = value.match(/^(["'])(.*)\1$/);
  return m ? m[2] : value;
}

function parseFrontMatter(text) {
  const match = text.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (!match) return { meta: {}, body: text };

  const meta = {};
  for (const line of match[1].split('\n')) {
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const key = line.slice(0, colon).trim();
    let value = line.slice(colon + 1).trim();
    if (value.startsWith('[') && value.endsWith(']')) {
      value = value
        .slice(1, -1)
        .split(',')
        .map((item) => unquote(item.trim()))
        .filter(Boolean);
    } else {
      value = unquote(value);
    }
    meta[key] = value;
  }
  return { meta, body: text.slice(match[0].length) };
}

/* --------------------------------------------------------------------------
   인라인 요소
   -------------------------------------------------------------------------- */

// 변환이 끝난 HTML 조각은 자리표시자(\u0000번호\u0000)로 빼 두었다가
// 마지막에 되돌린다. 그래야 코드나 URL 안의 *, _ 가 강조로 바뀌지 않는다.
const PLACEHOLDER = /\u0000(\d+)\u0000/g;

function emphasis(s) {
  return s
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\p{L}\p{N}_])__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}_])/gu, '$1<strong>$2</strong>')
    .replace(/\*(?=\S)([\s\S]*?\S)\*/g, '<em>$1</em>')
    .replace(/(^|[^\p{L}\p{N}_])_(?=\S)([\s\S]*?\S)_(?![\p{L}\p{N}_])/gu, '$1<em>$2</em>')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');
}

function titleAttr(title) {
  return title ? ` title="${title}"` : '';
}

function inline(text) {
  const store = [];
  const keep = (html) => `\u0000${store.push(html) - 1}\u0000`;
  let s = text;

  // 1. 코드 스팬: 안쪽은 그대로 이스케이프만 한다.
  s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, _ticks, code) =>
    keep(`<code>${escapeHtml(code.trim())}</code>`));

  // 2. 백슬래시 이스케이프 (\* → 문자 그대로의 *)
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, (_, ch) => keep(escapeHtml(ch)));

  // 3. 나머지 텍스트를 모두 HTML 이스케이프
  s = escapeHtml(s);

  // 4. 이미지 ![alt](src "title")
  s = s.replace(/!\[([^\]]*)\]\(\s*([^\s)]+)(?:\s+&quot;(.*?)&quot;)?\s*\)/g, (_, alt, src, title) =>
    keep(`<img src="${safeUrl(src)}" alt="${alt.replace(PLACEHOLDER, '')}"${titleAttr(title)} loading="lazy">`));

  // 5. 링크 [text](href "title")
  s = s.replace(/\[([^\]]+)\]\(\s*([^\s)]+)(?:\s+&quot;(.*?)&quot;)?\s*\)/g, (_, label, href, title) => {
    const url = safeUrl(href);
    const external = /^https?:\/\//i.test(url) ? ' target="_blank" rel="noopener noreferrer"' : '';
    return keep(`<a href="${url}"${titleAttr(title)}${external}>${emphasis(label)}</a>`);
  });

  // 6. 자동 링크 <https://...>
  s = s.replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, (_, url) =>
    keep(`<a href="${safeUrl(url)}" target="_blank" rel="noopener noreferrer">${url}</a>`));

  // 7. 강조, 취소선
  s = emphasis(s);

  // 8. 강제 줄바꿈: 줄 끝 공백 두 개 또는 백슬래시
  s = s.replace(/(?: {2,}|\\)\n/g, '<br>\n');

  // 자리표시자 복원 (링크 안의 코드처럼 중첩될 수 있어 반복)
  let prev;
  do {
    prev = s;
    s = s.replace(PLACEHOLDER, (_, i) => store[Number(i)]);
  } while (s !== prev);
  return s;
}

/* --------------------------------------------------------------------------
   블록 요소
   -------------------------------------------------------------------------- */

const RE = {
  fence: /^ {0,3}(`{3,}|~{3,})[ \t]*([^\s`]*)/,
  heading: /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/,
  hr: /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/,
  quote: /^ {0,3}> ?/,
  list: /^( *)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/,
  tableSep: /^ *\|? *:?-+:? *(?:\| *:?-+:? *)*\|? *$/,
  task: /^\[([ xX])\][ \t]+/,
};

const indentOf = (line) => line.match(/^ */)[0].length;
const isBlank = (line) => line.trim() === '';
const isOrderedMarker = (marker) => /\d/.test(marker);

function isTableStart(lines, i) {
  const next = lines[i + 1];
  return lines[i].includes('|') && next !== undefined && next.includes('|') && RE.tableSep.test(next);
}

function startsBlock(lines, i) {
  const line = lines[i];
  return (
    RE.fence.test(line) ||
    RE.heading.test(line) ||
    RE.hr.test(line) ||
    RE.quote.test(line) ||
    RE.list.test(line) ||
    isTableStart(lines, i)
  );
}

function isClosingFence(line, fence) {
  const t = line.trim();
  return t.length >= fence.length && t === fence[0].repeat(t.length);
}

function uniqueId(html, ctx) {
  const plain = unescapeBasic(html.replace(/<[^>]*>/g, ''));
  const base = slugify(plain) || 'section';
  const count = ctx.ids.get(base) || 0;
  ctx.ids.set(base, count + 1);
  return count ? `${base}-${count}` : base;
}

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

function parseTable(lines, start) {
  const header = splitRow(lines[start]);
  const aligns = splitRow(lines[start + 1]).map((c) => {
    if (c.startsWith(':') && c.endsWith(':')) return 'center';
    if (c.endsWith(':')) return 'right';
    if (c.startsWith(':')) return 'left';
    return '';
  });

  let i = start + 2;
  const rows = [];
  while (i < lines.length && !isBlank(lines[i]) && lines[i].includes('|')) {
    rows.push(splitRow(lines[i]));
    i++;
  }

  const cell = (tag, text, col) => {
    const align = aligns[col] ? ` style="text-align:${aligns[col]}"` : '';
    return `<${tag}${align}>${inline(text)}</${tag}>`;
  };
  const head = `<tr>${header.map((c, col) => cell('th', c, col)).join('')}</tr>`;
  const body = rows
    .map((row) => `<tr>${header.map((_, col) => cell('td', row[col] ?? '', col)).join('')}</tr>`)
    .join('\n');

  const html =
    `<div class="table-wrap"><table>\n<thead>${head}</thead>\n` +
    `<tbody>\n${body}\n</tbody>\n</table></div>`;
  return { html, next: i };
}

function isSiblingItem(line, baseIndent, ordered) {
  const m = line.match(RE.list);
  return Boolean(
    m && m[1].length === baseIndent && isOrderedMarker(m[2]) === ordered && !RE.hr.test(line),
  );
}

function parseList(lines, start, ctx) {
  const first = lines[start].match(RE.list);
  const baseIndent = first[1].length;
  const ordered = isOrderedMarker(first[2]);
  const startNum = ordered ? parseInt(first[2], 10) : 1;
  const items = [];
  let loose = false;
  let i = start;

  while (i < lines.length && isSiblingItem(lines[i], baseIndent, ordered)) {
    const m = lines[i].match(RE.list);
    const contentIndent = m[0].length - m[3].length;
    const itemLines = [m[3]];
    i++;

    while (i < lines.length) {
      const line = lines[i];

      if (isBlank(line)) {
        let j = i + 1;
        while (j < lines.length && isBlank(lines[j])) j++;
        if (j < lines.length && indentOf(lines[j]) > baseIndent) {
          // 빈 줄 뒤에도 들여쓴 내용이 이어지면 같은 항목이다.
          itemLines.push('');
          loose = true;
          i = j;
          continue;
        }
        if (j < lines.length && isSiblingItem(lines[j], baseIndent, ordered)) {
          loose = true;
          i = j;
        }
        break;
      }

      const indent = indentOf(line);
      if (indent > baseIndent) {
        itemLines.push(line.slice(Math.min(indent, contentIndent)));
        i++;
        continue;
      }
      if (startsBlock(lines, i)) break;

      // 들여쓰지 않고 이어 쓴 문단 줄
      itemLines.push(line.trimStart());
      i++;
    }

    items.push(itemLines);
  }

  const tag = ordered ? 'ol' : 'ul';
  const startAttr = ordered && startNum !== 1 ? ` start="${startNum}"` : '';
  const body = items
    .map((itemLines) => {
      const task = itemLines[0].match(RE.task);
      let checkbox = '';
      if (task) {
        checkbox = `<input type="checkbox" disabled${task[1] === ' ' ? '' : ' checked'}> `;
        itemLines[0] = itemLines[0].slice(task[0].length);
      }
      const content = parseBlocks(itemLines, ctx, !loose);
      return `<li${task ? ' class="task"' : ''}>${checkbox}${content}</li>`;
    })
    .join('\n');

  return { html: `<${tag}${startAttr}>\n${body}\n</${tag}>`, next: i };
}

// tight가 참이면 문단을 <p>로 감싸지 않는다 (촘촘한 목록 항목용).
function parseBlocks(lines, ctx, tight = false) {
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    let m;

    if (isBlank(line)) {
      i++;
      continue;
    }

    if ((m = line.match(RE.fence))) {
      const fence = m[1];
      const lang = m[2];
      const code = [];
      i++;
      while (i < lines.length && !isClosingFence(lines[i], fence)) {
        code.push(lines[i]);
        i++;
      }
      i++; // 닫는 펜스 건너뛰기
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : '';
      out.push(`<pre><code${cls}>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }

    if ((m = line.match(RE.heading))) {
      const level = m[1].length;
      const html = inline(m[2] || '');
      out.push(`<h${level} id="${uniqueId(html, ctx)}">${html}</h${level}>`);
      i++;
      continue;
    }

    if (RE.hr.test(line)) {
      out.push('<hr>');
      i++;
      continue;
    }

    if (RE.quote.test(line)) {
      const inner = [];
      while (i < lines.length && RE.quote.test(lines[i])) {
        inner.push(lines[i].replace(RE.quote, ''));
        i++;
      }
      out.push(`<blockquote>\n${parseBlocks(inner, ctx)}\n</blockquote>`);
      continue;
    }

    if (isTableStart(lines, i)) {
      const table = parseTable(lines, i);
      out.push(table.html);
      i = table.next;
      continue;
    }

    if (RE.list.test(line)) {
      const list = parseList(lines, i, ctx);
      out.push(list.html);
      i = list.next;
      continue;
    }

    // 문단: 빈 줄이나 다른 블록이 나올 때까지
    const para = [line.trimStart()];
    i++;
    while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines, i)) {
      para.push(lines[i].trimStart());
      i++;
    }
    const text = inline(para.join('\n').trimEnd());
    out.push(tight ? text : `<p>${text}</p>`);
  }

  return out.join('\n');
}

/* --------------------------------------------------------------------------
   공개 API
   -------------------------------------------------------------------------- */

export function parseMarkdown(source) {
  const text = String(source ?? '')
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '');
  const { meta, body } = parseFrontMatter(text);
  const lines = body.replace(/\t/g, '    ').split('\n');
  const ctx = { ids: new Map() };
  return { meta, html: parseBlocks(lines, ctx) };
}

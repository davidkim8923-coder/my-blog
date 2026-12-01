// 마크다운 → HTML 변환기 (외부 라이브러리 없이 직접 구현)
//
// parseMarkdown(text) → { meta, html }
// - DOM을 쓰지 않는 순수 함수이므로 Node.js에서도 그대로 테스트할 수 있다.
// - 원문의 모든 텍스트는 HTML 이스케이프한 뒤 출력한다. 원문 HTML은 지원하지 않는다.
// - 링크/이미지 주소는 허용된 스킴(http, https, mailto, tel)과 상대 경로만 통과시킨다.

const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
}

const SAFE_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

/** 위험한 스킴(javascript:, data:, vbscript: 등)을 막는다. 허용되지 않으면 null. */
export function sanitizeUrl(raw) {
  const url = String(raw).trim();
  // 브라우저는 스킴 안의 공백·제어 문자를 무시하므로(예: "java\tscript:") 제거한 뒤 검사한다.
  const compact = url.replace(/[\u0000- \u007f-\u009f]/g, '').toLowerCase();
  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(compact);
  if (scheme && !SAFE_SCHEMES.has(scheme[1])) return null;
  return url;
}

/* ------------------------------------------------------------------ */
/* front matter                                                        */
/* ------------------------------------------------------------------ */

function unquote(value) {
  const v = value.trim();
  if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v[v.length - 1] === v[0]) {
    return v.slice(1, -1);
  }
  return v;
}

function parseFrontMatter(text) {
  const match = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  if (!match) return { meta: {}, body: text };

  const meta = {};
  for (const line of match[1].split('\n')) {
    const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    const value = kv[2].trim();
    if (value.startsWith('[') && value.endsWith(']')) {
      meta[kv[1]] = value.slice(1, -1).split(',').map(unquote).filter(Boolean);
    } else {
      meta[kv[1]] = unquote(value);
    }
  }
  return { meta, body: text.slice(match[0].length) };
}

/* ------------------------------------------------------------------ */
/* 인라인 문법                                                          */
/* ------------------------------------------------------------------ */

const PUNCT = /[!-/:-@[-`{-~]/;
const WORD = /[\p{L}\p{N}]/u;

/** s[i]부터 같은 문자가 몇 개 연속되는지 */
function runLength(s, i) {
  let j = i;
  while (s[j] === s[i]) j++;
  return j - i;
}

/** 백틱 n개로 시작한 코드 스팬의 닫는 위치(닫는 백틱 시작 인덱스) 또는 -1 */
function findCodeClose(s, from, n) {
  let j = from;
  while (j < s.length) {
    if (s[j] === '`') {
      const len = runLength(s, j);
      if (len === n) return j;
      j += len;
    } else {
      j++;
    }
  }
  return -1;
}

/** 강조 구분자(delim)의 닫는 위치를 찾는다. 이스케이프와 코드 스팬은 건너뛴다. */
function findEmphasisClose(s, from, delim) {
  const ch = delim[0];
  let j = from;
  while (j < s.length) {
    const c = s[j];
    if (c === '\\') { j += 2; continue; }
    if (c === '`') {
      const n = runLength(s, j);
      const close = findCodeClose(s, j + n, n);
      j = close === -1 ? j + n : close + n;
      continue;
    }
    if (c === ch) {
      const len = runLength(s, j);
      const before = s[j - 1];
      const after = s[j + len];
      const fits = delim.length === 1 ? len === 1 : len >= 2;
      const closes = j > from && before !== ' ' && before !== '\n'
        && (ch !== '_' || !after || !WORD.test(after));
      if (fits && closes) return j + len - delim.length;
      j += len;
      continue;
    }
    j++;
  }
  return -1;
}

/** s[i] === '[' 일 때 [text](url "title") 형태를 해석한다. */
function parseLinkAt(s, i) {
  let depth = 0;
  let j = i;
  for (; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') { j++; continue; }
    if (c === '`') {
      const n = runLength(s, j);
      const close = findCodeClose(s, j + n, n);
      if (close !== -1) { j = close + n - 1; continue; }
      j += n - 1;
      continue;
    }
    if (c === '[') depth++;
    else if (c === ']' && --depth === 0) break;
  }
  if (j >= s.length || s[j + 1] !== '(') return null;

  const textEnd = j;
  let k = j + 2;
  let parens = 1;
  for (; k < s.length; k++) {
    const c = s[k];
    if (c === '\\') { k++; continue; }
    if (c === '\n') return null;
    if (c === '(') parens++;
    else if (c === ')' && --parens === 0) break;
  }
  if (k >= s.length) return null;

  const inside = s.slice(textEnd + 2, k).trim();
  const dest = /^(<[^>]*>|\S+)(?:\s+(?:"([^"]*)"|'([^']*)'))?$/.exec(inside);
  if (!dest && inside !== '') return null;

  let url = dest ? dest[1] : '';
  if (url.startsWith('<')) url = url.slice(1, -1);
  url = url.replace(/\\([!-/:-@[-`{-~])/g, '$1');
  const title = dest ? (dest[2] ?? dest[3] ?? '') : '';
  return { text: s.slice(i + 1, textEnd), url, title, end: k + 1 };
}

function plainText(html) {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function linkAttrs(url) {
  const safe = sanitizeUrl(url);
  if (safe === null) return null;
  const external = /^https?:\/\//i.test(safe);
  return ` href="${escapeHtml(safe)}"${external ? ' rel="noopener noreferrer"' : ''}`;
}

function parseInline(s) {
  let out = '';
  let i = 0;

  while (i < s.length) {
    const c = s[i];

    // 백슬래시 이스케이프 / 줄 끝 백슬래시 줄바꿈
    if (c === '\\') {
      if (s[i + 1] === '\n') { out += '<br>\n'; i += 2; continue; }
      if (i + 1 < s.length && PUNCT.test(s[i + 1])) { out += escapeHtml(s[i + 1]); i += 2; continue; }
    }

    // 줄 끝 공백 두 개 이상 → 줄바꿈
    if (c === ' ') {
      const hard = /^ {2,}\n/.exec(s.slice(i, i + 64));
      if (hard) { out += '<br>\n'; i += hard[0].length; continue; }
    }

    // 인라인 코드
    if (c === '`') {
      const n = runLength(s, i);
      const close = findCodeClose(s, i + n, n);
      if (close === -1) { out += escapeHtml(s.slice(i, i + n)); i += n; continue; }
      let code = s.slice(i + n, close).replace(/\n/g, ' ');
      if (code.length > 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim()) {
        code = code.slice(1, -1);
      }
      out += `<code>${escapeHtml(code)}</code>`;
      i = close + n;
      continue;
    }

    // 자동 링크 <https://...>
    if (c === '<') {
      const auto = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/i.exec(s.slice(i));
      if (auto) {
        const attrs = linkAttrs(auto[1]);
        out += attrs ? `<a${attrs}>${escapeHtml(auto[1])}</a>` : escapeHtml(auto[0]);
        i += auto[0].length;
        continue;
      }
    }

    // 이미지 ![alt](src)
    if (c === '!' && s[i + 1] === '[') {
      const link = parseLinkAt(s, i + 1);
      if (link) {
        const safe = sanitizeUrl(link.url);
        const alt = plainText(parseInline(link.text));
        if (safe !== null && safe !== '') {
          const title = link.title ? ` title="${escapeHtml(link.title)}"` : '';
          out += `<img src="${escapeHtml(safe)}" alt="${escapeHtml(alt)}"${title} loading="lazy">`;
        } else {
          out += escapeHtml(alt);
        }
        i = link.end;
        continue;
      }
    }

    // 링크 [text](url)
    if (c === '[') {
      const link = parseLinkAt(s, i);
      if (link) {
        const inner = parseInline(link.text);
        const attrs = linkAttrs(link.url);
        const title = link.title ? ` title="${escapeHtml(link.title)}"` : '';
        out += attrs ? `<a${attrs}${title}>${inner}</a>` : inner;
        i = link.end;
        continue;
      }
    }

    // 굵게 / 기울임 / 취소선
    if (c === '*' || c === '_' || c === '~') {
      const n = runLength(s, i);
      const prev = s[i - 1];
      const next = s[i + n];
      const canOpen = next && !/\s/.test(next) && (c !== '_' || !prev || !WORD.test(prev));
      let delim = null;
      if (c === '~') delim = n === 2 ? '~~' : null;
      else if (n >= 2) delim = c + c;
      else delim = c;

      if (canOpen && delim) {
        const start = i + delim.length;
        const close = findEmphasisClose(s, start, delim);
        if (close > start) {
          const tag = c === '~' ? 'del' : delim.length === 2 ? 'strong' : 'em';
          out += `<${tag}>${parseInline(s.slice(start, close))}</${tag}>`;
          i = close + delim.length;
          continue;
        }
      }
      out += escapeHtml(s.slice(i, i + n));
      i += n;
      continue;
    }

    out += escapeHtml(c);
    i++;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 블록 문법                                                            */
/* ------------------------------------------------------------------ */

const FENCE_RE = /^( {0,3})(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/;
const HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const HR_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE_RE = /^ {0,3}> ?/;
const LIST_RE = /^( *)([-*+]|\d{1,9}[.)])(?:( +)(.*))?$/;
const TABLE_SEP_RE = /^ *\|? *:?-+:? *(?:\| *:?-+:? *)*\|? *$/;

const isBlank = (line) => line.trim() === '';
const indentOf = (line) => /^ */.exec(line)[0].length;

function isTableStart(lines, i) {
  return lines[i].includes('|') && i + 1 < lines.length
    && TABLE_SEP_RE.test(lines[i + 1]) && lines[i + 1].includes('-');
}

function startsBlock(lines, i) {
  const line = lines[i];
  return FENCE_RE.test(line) || HEADING_RE.test(line) || HR_RE.test(line)
    || QUOTE_RE.test(line) || LIST_RE.test(line) || isTableStart(lines, i);
}

function slugify(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-');
}

function uniqueId(ctx, text) {
  const base = slugify(text) || 'section';
  const count = ctx.ids.get(base) ?? 0;
  ctx.ids.set(base, count + 1);
  return count === 0 ? base : `${base}-${count}`;
}

/** 표의 한 줄을 셀로 나눈다. `\|`는 셀 구분자가 아니라 글자 |로 취급한다. */
function splitRow(line) {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
  const cells = [];
  let cell = '';
  for (let i = 0; i < row.length; i++) {
    if (row[i] === '\\' && row[i + 1] === '|') { cell += '|'; i++; continue; }
    if (row[i] === '|') { cells.push(cell.trim()); cell = ''; continue; }
    cell += row[i];
  }
  cells.push(cell.trim());
  return cells;
}

function parseTable(lines, start) {
  const header = splitRow(lines[start]);
  const aligns = splitRow(lines[start + 1]).map((spec) => {
    const left = spec.startsWith(':');
    const right = spec.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return '';
  });

  const cellHtml = (tag, text, col) => {
    const align = aligns[col] ? ` style="text-align: ${aligns[col]}"` : '';
    return `<${tag}${align}>${parseInline(text ?? '')}</${tag}>`;
  };

  let i = start + 2;
  const rows = [];
  while (i < lines.length && !isBlank(lines[i]) && lines[i].includes('|')) {
    rows.push(splitRow(lines[i]));
    i++;
  }

  const thead = `<thead><tr>${header.map((t, c) => cellHtml('th', t, c)).join('')}</tr></thead>`;
  const tbody = rows.length
    ? `<tbody>${rows.map((r) => `<tr>${header.map((_, c) => cellHtml('td', r[c], c)).join('')}</tr>`).join('')}</tbody>`
    : '';
  return { html: `<div class="table-wrap"><table>${thead}${tbody}</table></div>`, next: i };
}

function parseList(lines, start, ctx) {
  const first = LIST_RE.exec(lines[start]);
  const baseIndent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const startNum = ordered ? parseInt(first[2], 10) : 1;

  const items = [];
  let loose = false;
  let i = start;

  while (i < lines.length) {
    const m = LIST_RE.exec(lines[i]);
    if (!m) break;
    const indent = m[1].length;
    if (indent < baseIndent || indent > baseIndent + 1) break;
    if (/\d/.test(m[2]) !== ordered) break;

    const gap = m[3] ? m[3].length : 1;
    const offset = indent + m[2].length + (gap > 4 ? 1 : gap);
    const itemLines = [m[4] ?? ''];
    i++;

    while (i < lines.length) {
      const line = lines[i];
      if (isBlank(line)) {
        let j = i + 1;
        while (j < lines.length && isBlank(lines[j])) j++;
        if (j < lines.length && indentOf(lines[j]) >= offset) {
          for (; i < j; i++) itemLines.push('');
          continue;
        }
        break;
      }
      if (indentOf(line) >= offset) {
        itemLines.push(line.slice(offset));
        i++;
        continue;
      }
      // 게으른 연속 줄: 들여쓰지 않았어도 문단이 이어지는 경우
      if (!startsBlock(lines, i) && !isBlank(itemLines[itemLines.length - 1])) {
        itemLines.push(line.trim());
        i++;
        continue;
      }
      break;
    }

    if (itemLines.slice(1).some(isBlank)) loose = true;
    items.push(itemLines);

    if (i < lines.length && isBlank(lines[i])) {
      let j = i;
      while (j < lines.length && isBlank(lines[j])) j++;
      const nextItem = j < lines.length && LIST_RE.exec(lines[j]);
      if (nextItem && nextItem[1].length >= baseIndent && nextItem[1].length <= baseIndent + 1
        && /\d/.test(nextItem[2]) === ordered) {
        loose = true;
        i = j;
        continue;
      }
      break;
    }
  }

  let isTaskList = false;
  const lis = items.map((itemLines) => {
    const task = /^\[([ xX])\][ \t]+/.exec(itemLines[0]);
    let prefix = '';
    let cls = '';
    if (task) {
      isTaskList = true;
      itemLines[0] = itemLines[0].slice(task[0].length);
      const checked = task[1] !== ' ' ? ' checked' : '';
      prefix = `<input type="checkbox" disabled${checked}> `;
      cls = ' class="task-list-item"';
    }
    const inner = parseBlocks(itemLines, ctx, !loose);
    return `<li${cls}>${prefix}${inner}</li>`;
  });

  const tag = ordered ? 'ol' : 'ul';
  const startAttr = ordered && startNum !== 1 ? ` start="${startNum}"` : '';
  const cls = isTaskList ? ' class="task-list"' : '';
  return { html: `<${tag}${startAttr}${cls}>${lis.join('')}</${tag}>`, next: i };
}

/**
 * 줄 배열을 블록 단위로 해석한다.
 * tight가 true면(빈 줄 없는 목록 항목 안) 문단을 <p>로 감싸지 않는다.
 */
function parseBlocks(lines, ctx, tight = false) {
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (isBlank(line)) { i++; continue; }

    // 펜스 코드 블록
    const fence = FENCE_RE.exec(line);
    if (fence) {
      const fenceIndent = fence[1].length;
      const marker = fence[2];
      const lang = fence[3].replace(/[^\w+#.-]/g, '');
      const code = [];
      i++;
      while (i < lines.length) {
        const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(lines[i]);
        if (close && close[1][0] === marker[0] && close[1].length >= marker.length) { i++; break; }
        code.push(lines[i].replace(new RegExp(`^ {0,${fenceIndent}}`), ''));
        i++;
      }
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : '';
      out.push(`<pre><code${cls}>${escapeHtml(code.join('\n'))}${code.length ? '\n' : ''}</code></pre>`);
      continue;
    }

    // 제목
    const heading = HEADING_RE.exec(line);
    if (heading) {
      const level = heading[1].length;
      const inner = parseInline(heading[2] ?? '');
      const id = uniqueId(ctx, plainText(inner));
      out.push(`<h${level} id="${escapeHtml(id)}">${inner}</h${level}>`);
      i++;
      continue;
    }

    // 수평선
    if (HR_RE.test(line)) { out.push('<hr>'); i++; continue; }

    // 인용문
    if (QUOTE_RE.test(line)) {
      const inner = [];
      while (i < lines.length) {
        if (QUOTE_RE.test(lines[i])) {
          inner.push(lines[i].replace(QUOTE_RE, ''));
        } else if (!isBlank(lines[i]) && !startsBlock(lines, i) && !isBlank(inner[inner.length - 1])) {
          inner.push(lines[i]); // 게으른 연속 줄
        } else {
          break;
        }
        i++;
      }
      out.push(`<blockquote>${parseBlocks(inner, ctx)}</blockquote>`);
      continue;
    }

    // 목록
    if (LIST_RE.test(line)) {
      const list = parseList(lines, i, ctx);
      out.push(list.html);
      i = list.next;
      continue;
    }

    // 표
    if (isTableStart(lines, i)) {
      const table = parseTable(lines, i);
      out.push(table.html);
      i = table.next;
      continue;
    }

    // 문단
    const para = [line.replace(/^ +/, '')];
    i++;
    while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines, i)) {
      para.push(lines[i].replace(/^ +/, ''));
      i++;
    }
    const html = parseInline(para.join('\n').replace(/[ \t]+$/, ''));
    out.push(tight ? html : `<p>${html}</p>`);
  }

  return out.join(tight ? '\n' : '\n');
}

/* ------------------------------------------------------------------ */
/* 진입점                                                               */
/* ------------------------------------------------------------------ */

export function parseMarkdown(text) {
  const normalized = String(text ?? '')
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ');
  const { meta, body } = parseFrontMatter(normalized);
  const ctx = { ids: new Map() };
  const html = parseBlocks(body.split('\n'), ctx);
  return { meta, html };
}

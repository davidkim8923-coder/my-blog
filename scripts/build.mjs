// 빌드(검사) 스크립트 — 외부 패키지 없이 Node.js만 사용한다.
// 사이트는 정적 파일 그대로 배포되므로, 여기서는 "배포해도 되는 상태인지"를 검사한다.
//
//   node scripts/build.mjs
//
// 검사 항목
//   1. 필수 파일 존재 (index.html, css, js)
//   2. js/*.js 문법 (ES 모듈로 해석)
//   3. 마크다운 파서 동작과 보안 규칙(이스케이프, 위험한 URL 차단)
//   4. posts/index.json 형식 (slug, title, date, tags, description, 중복)
//   5. 목록과 글 파일의 짝 (목록에만 있는 글 / 목록에 없는 글 파일)
//   6. 글 front matter(title, date, tags)와 목록 정보 일치
//   7. 본문의 로컬 이미지 존재, 다른 글 링크(#/post/...) 대상 존재

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, normalize, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const warnings = [];
const fail = (msg) => errors.push(msg);
const warn = (msg) => warnings.push(msg);
const rel = (p) => relative(ROOT, p) || '.';

function section(title, fn) {
  const before = errors.length;
  fn();
  const ok = errors.length === before;
  console.log(`${ok ? '✓' : '✗'} ${title}`);
}

/* 1. 필수 파일 ---------------------------------------------------------- */
section('필수 파일', () => {
  for (const file of ['index.html', 'css/style.css', 'js/app.js', 'js/markdown.js', 'js/theme.js', 'posts/index.json']) {
    if (!existsSync(join(ROOT, file))) fail(`${file} 파일이 없습니다`);
  }
  const indexHtml = existsSync(join(ROOT, 'index.html')) ? readFileSync(join(ROOT, 'index.html'), 'utf8') : '';
  if (indexHtml && !/<meta\s+name="viewport"\s+content="width=device-width, initial-scale=1"/.test(indexHtml)) {
    fail('index.html에 viewport meta 태그가 없습니다');
  }
  if (/<script[^>]+src="https?:/i.test(indexHtml) || /<link[^>]+href="https?:/i.test(indexHtml)) {
    fail('index.html이 외부(CDN) 리소스를 불러옵니다 — 새 의존성은 추가하지 않습니다');
  }
});

/* 2. JS 문법 ------------------------------------------------------------ */
section('JavaScript 문법', () => {
  const jsDir = join(ROOT, 'js');
  const files = existsSync(jsDir) ? readdirSync(jsDir).filter((f) => f.endsWith('.js')) : [];
  for (const file of files) {
    const source = readFileSync(join(jsDir, file), 'utf8');
    const result = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: source, encoding: 'utf8' });
    if (result.status !== 0) {
      const detail = (result.stderr || '').split('\n').filter(Boolean).slice(0, 4).join('\n    ');
      fail(`js/${file} 문법 오류\n    ${detail}`);
    }
  }
});

/* 3. 마크다운 파서 --------------------------------------------------------- */
let parseMarkdown = null;
try {
  ({ parseMarkdown } = await import(pathToFileURL(join(ROOT, 'js/markdown.js')).href));
} catch (err) {
  fail(`js/markdown.js를 불러오지 못했습니다: ${err.message}`);
}

section('마크다운 파서', () => {
  if (!parseMarkdown) return;
  const cases = [
    ['HTML 이스케이프', '<script>alert(1)</script> & "q"', (o) => !o.includes('<script') && o.includes('&lt;script&gt;') && o.includes('&amp;')],
    ['javascript: 링크 차단', '[x](javascript:alert(1))', (o) => !/href=/.test(o)],
    ['대소문자 섞인 위험 스킴 차단', '[x](JaVaScRiPt:alert(1))', (o) => !/href=/.test(o)],
    ['data: 이미지 차단', '![x](data:text/html,hi)', (o) => !/<img/.test(o)],
    ['속성 탈출 차단', '[x](https://a.com/"onmouseover="alert(1))', (o) => !/"onmouseover=/.test(o)],
    ['제목 id', '## 글자 꾸미기', (o) => o.includes('<h2 id="글자-꾸미기">')],
    ['코드 블록 언어 클래스', '```js\nconst a = 1 < 2;\n```', (o) => o.includes('class="language-js"') && o.includes('1 &lt; 2')],
    ['중첩 목록', '- a\n  - b', (o) => /<ul><li>a\s*<ul><li>b<\/li><\/ul><\/li><\/ul>/.test(o)],
    ['표', '| a | b |\n| - | - |\n| 1 | 2 |', (o) => o.includes('<table>') && o.includes('<td>2</td>')],
  ];
  for (const [name, input, check] of cases) {
    let html = '';
    try {
      html = parseMarkdown(input).html;
    } catch (err) {
      fail(`파서 검사 "${name}" 중 예외: ${err.message}`);
      continue;
    }
    if (!check(html)) fail(`파서 검사 실패: ${name}\n    입력: ${JSON.stringify(input)}\n    출력: ${html}`);
  }
  const { meta } = parseMarkdown('---\ntitle: 제목\ntags: [a, b]\n---\n본문');
  if (meta.title !== '제목' || JSON.stringify(meta.tags) !== '["a","b"]') fail('front matter 파싱 실패');
});

/* 4~7. 글 ---------------------------------------------------------------- */
const postsDir = join(ROOT, 'posts');
let entries = [];

section('posts/index.json 형식', () => {
  const file = join(postsDir, 'index.json');
  if (!existsSync(file)) return;
  try {
    entries = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    fail(`posts/index.json JSON 파싱 오류: ${err.message}`);
    return;
  }
  if (!Array.isArray(entries)) {
    fail('posts/index.json은 배열이어야 합니다');
    entries = [];
    return;
  }
  const seen = new Set();
  entries.forEach((e, i) => {
    const where = `posts/index.json [${i}]${e?.slug ? ` (${e.slug})` : ''}`;
    if (!e || typeof e !== 'object') { fail(`${where}: 객체가 아닙니다`); return; }
    if (typeof e.slug !== 'string' || !/^[\p{L}\p{N}_-]+$/u.test(e.slug)) fail(`${where}: slug가 올바르지 않습니다 (영문·숫자·한글·-·_만)`);
    if (seen.has(e.slug)) fail(`${where}: slug가 중복됩니다`);
    seen.add(e.slug);
    if (typeof e.title !== 'string' || !e.title.trim()) fail(`${where}: title이 없습니다`);
    if (!isValidDate(e.date)) fail(`${where}: date는 YYYY-MM-DD 형식의 올바른 날짜여야 합니다`);
    if (!Array.isArray(e.tags) || !e.tags.every((t) => typeof t === 'string' && t.trim())) fail(`${where}: tags는 문자열 배열이어야 합니다`);
    if (e.description !== undefined && typeof e.description !== 'string') fail(`${where}: description은 문자열이어야 합니다`);
    else if (!e.description) warn(`${where}: description이 비어 있습니다`);
  });
});

section('글 파일과 목록 일치', () => {
  if (!existsSync(postsDir)) return;
  const files = readdirSync(postsDir).filter((f) => f.endsWith('.md'));
  const slugs = new Set(entries.map((e) => e?.slug));
  for (const f of files) {
    if (!slugs.has(f.slice(0, -3))) fail(`posts/${f}가 posts/index.json 목록에 없습니다`);
  }

  for (const e of entries) {
    if (!e || typeof e.slug !== 'string') continue;
    const mdPath = join(postsDir, `${e.slug}.md`);
    if (!existsSync(mdPath)) { fail(`posts/index.json의 "${e.slug}"에 해당하는 posts/${e.slug}.md 파일이 없습니다`); continue; }
    if (!parseMarkdown) continue;

    const source = readFileSync(mdPath, 'utf8');
    if (!/^﻿?---\r?\n/.test(source)) fail(`posts/${e.slug}.md: front matter(---)가 없습니다`);
    const { meta, html } = parseMarkdown(source);
    const where = `posts/${e.slug}.md`;

    if (meta.title !== e.title) fail(`${where}: title이 목록과 다릅니다 (글: ${JSON.stringify(meta.title)}, 목록: ${JSON.stringify(e.title)})`);
    if (meta.date !== e.date) fail(`${where}: date가 목록과 다릅니다 (글: ${meta.date}, 목록: ${e.date})`);
    if (JSON.stringify(meta.tags ?? []) !== JSON.stringify(e.tags ?? [])) {
      fail(`${where}: tags가 목록과 다릅니다 (글: ${JSON.stringify(meta.tags ?? [])}, 목록: ${JSON.stringify(e.tags ?? [])})`);
    }
    if ((meta.description ?? '') !== (e.description ?? '')) warn(`${where}: description이 목록과 다릅니다`);

    // 로컬 이미지 (경로는 index.html 기준)
    for (const [, src] of html.matchAll(/<img src="([^"]*)"/g)) {
      const url = decodeEntities(src);
      if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//')) continue;
      const clean = decodeURIComponent(url.split(/[?#]/)[0]);
      const target = normalize(join(ROOT, clean));
      if (!target.startsWith(ROOT)) fail(`${where}: 이미지 경로가 프로젝트 밖을 가리킵니다 (${url})`);
      else if (!existsSync(target)) fail(`${where}: 이미지 ${url} 파일이 없습니다 (${rel(target)})`);
    }

    // 다른 글로 가는 링크
    for (const [, href] of html.matchAll(/<a href="#\/post\/([^"]*)"/g)) {
      const slug = decodeURIComponent(decodeEntities(href));
      if (!slugs.has(slug)) fail(`${where}: 존재하지 않는 글로 링크합니다 (#/post/${slug})`);
    }

    // 같은 글 안의 #제목 링크
    const ids = new Set([...html.matchAll(/ id="([^"]*)"/g)].map((m) => decodeEntities(m[1])));
    for (const [, href] of html.matchAll(/<a href="#([^/"][^"]*)"/g)) {
      const id = decodeEntities(href);
      if (!ids.has(id)) warn(`${where}: 본문에 없는 제목으로 링크합니다 (#${id})`);
    }
  }
});

/* 결과 ------------------------------------------------------------------ */
function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function decodeEntities(s) {
  return s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

console.log('');
for (const w of warnings) console.log(`⚠ ${w}`);
if (errors.length) {
  for (const e of errors) console.error(`✗ ${e}`);
  console.error(`\n빌드 실패: 오류 ${errors.length}개${warnings.length ? `, 경고 ${warnings.length}개` : ''}`);
  process.exit(1);
}
console.log(`빌드 성공: 글 ${entries.length}개 검사 완료${warnings.length ? ` (경고 ${warnings.length}개)` : ''}`);

// 블로그 빌드(검사) 스크립트. 사이트 자체는 빌드 결과물이 없는 정적 파일이므로,
// "빌드"는 배포해도 되는 상태인지 확인하는 단계다. 외부 패키지 없이 Node.js만 쓴다.
//
// 사용법: node scripts/build.mjs
// 문제가 하나라도 있으면 종료 코드 1로 끝난다.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMarkdown } from '../js/markdown.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const fail = (message) => errors.push(message);
const step = (title) => console.log(`\n▶ ${title}`);

// 1. JavaScript 문법 검사
step('JavaScript 문법 검사');
for (const file of readdirSync(join(root, 'js')).filter((f) => f.endsWith('.js'))) {
  const result = spawnSync(process.execPath, ['--check', join(root, 'js', file)], { encoding: 'utf8' });
  if (result.status === 0) console.log(`  ✓ js/${file}`);
  else fail(`js/${file} 문법 오류:\n${result.stderr.trim()}`);
}

// 2. 글 목록(posts/index.json) 검사
step('글 목록 검사');
let manifest = [];
try {
  manifest = JSON.parse(readFileSync(join(root, 'posts/index.json'), 'utf8'));
  if (!Array.isArray(manifest)) throw new Error('최상위 값이 배열이 아닙니다');
  console.log(`  ✓ posts/index.json (${manifest.length}편)`);
} catch (err) {
  fail(`posts/index.json을 읽을 수 없습니다: ${err.message}`);
}

const slugs = new Set();
for (const entry of manifest) {
  const label = entry?.slug ?? JSON.stringify(entry);
  if (!/^[\w-]+$/.test(entry?.slug ?? '')) fail(`[${label}] slug는 영문, 숫자, -, _ 만 쓸 수 있습니다`);
  if (slugs.has(entry.slug)) fail(`[${label}] slug가 중복됩니다`);
  slugs.add(entry.slug);
  if (!entry.title) fail(`[${label}] title이 없습니다`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date ?? '')) fail(`[${label}] date는 YYYY-MM-DD 형식이어야 합니다`);
  if (entry.tags !== undefined && !Array.isArray(entry.tags)) fail(`[${label}] tags는 배열이어야 합니다`);
}

// 3. 글 파일 검사: 목록과 파일이 서로 맞는지, front matter와 목록 정보가 같은지
step('글 파일 검사');
const mdFiles = readdirSync(join(root, 'posts')).filter((f) => f.endsWith('.md'));
for (const file of mdFiles) {
  if (!slugs.has(file.slice(0, -3))) fail(`posts/${file}이 posts/index.json에 없습니다`);
}

const sameList = (a = [], b = []) => a.length === b.length && a.every((v, i) => v === b[i]);

for (const entry of manifest) {
  const path = join(root, 'posts', `${entry.slug}.md`);
  if (!existsSync(path)) {
    fail(`[${entry.slug}] posts/${entry.slug}.md 파일이 없습니다`);
    continue;
  }
  const { meta, html } = parseMarkdown(readFileSync(path, 'utf8'));
  const before = errors.length;

  if (meta.title !== entry.title) fail(`[${entry.slug}] 제목이 다릅니다: 글 "${meta.title}" / 목록 "${entry.title}"`);
  if (meta.date !== entry.date) fail(`[${entry.slug}] 날짜가 다릅니다: 글 ${meta.date} / 목록 ${entry.date}`);
  if (!sameList(meta.tags, entry.tags)) fail(`[${entry.slug}] 태그가 다릅니다: 글 [${meta.tags}] / 목록 [${entry.tags}]`);
  if (!html.trim()) fail(`[${entry.slug}] 본문이 비어 있습니다`);

  // 본문의 로컬 이미지가 실제로 있는지
  for (const [, src] of html.matchAll(/<img src="([^"]+)"/g)) {
    if (/^(https?:)?\/\//.test(src) || src === '#') continue;
    if (!existsSync(join(root, src))) fail(`[${entry.slug}] 이미지 파일이 없습니다: ${src}`);
  }

  if (errors.length === before) console.log(`  ✓ posts/${entry.slug}.md`);
}

// 결과
if (errors.length) {
  console.error(`\n✗ 빌드 실패: 문제 ${errors.length}개`);
  for (const message of errors) console.error(`  - ${message}`);
  process.exit(1);
}
console.log(`\n✓ 빌드 성공 (글 ${manifest.length}편)`);

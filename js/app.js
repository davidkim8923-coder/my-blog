// 라우팅, 데이터 로딩, 화면 렌더링.
//
// 라우트 (해시 기반):
//   #/             글 목록
//   #/post/<slug>  글 상세
//   #/tag/<tag>    태그별 글 목록

import { parseMarkdown } from './markdown.js';
import { initThemeToggle } from './theme.js';

const SITE_TITLE = '나의 블로그';
const SITE_DESCRIPTION = '마크다운으로 쓰는 생각과 기록';
const SLUG_PATTERN = /^[\w-]+$/;

// 글 제목에서 만든 id와 겹치지 않도록 id 대신 요소 참조를 한 번만 잡아 둔다.
const main = document.querySelector('main');

/* --------------------------------------------------------------------------
   DOM 헬퍼
   문자열 자식은 텍스트 노드로 들어가므로 자동으로 안전하다.
   innerHTML은 마크다운 파서 출력에만 쓴다.
   -------------------------------------------------------------------------- */

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child != null && child !== false) node.append(child);
  }
  return node;
}

const postHref = (slug) => `#/post/${encodeURIComponent(slug)}`;
const tagHref = (tag) => `#/tag/${encodeURIComponent(tag)}`;

function formatDate(value) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
}

function timeEl(value) {
  return value ? h('time', { datetime: value }, formatDate(value)) : null;
}

function tagList(tags) {
  if (!Array.isArray(tags) || tags.length === 0) return null;
  return h(
    'ul',
    { class: 'tags', 'aria-label': '태그' },
    tags.map((tag) => h('li', {}, h('a', { class: 'tag', href: tagHref(tag) }, `#${tag}`))),
  );
}

// 한글 기준 분당 약 500자로 읽는 시간을 어림한다.
function readingMinutes(html) {
  const chars = html.replace(/<[^>]*>/g, '').replace(/\s+/g, '').length;
  return Math.max(1, Math.round(chars / 500));
}

/* --------------------------------------------------------------------------
   데이터
   -------------------------------------------------------------------------- */

let postsPromise = null;

function loadPosts() {
  if (!postsPromise) {
    postsPromise = fetch('posts/index.json')
      .then((res) => {
        if (!res.ok) throw new Error(`posts/index.json을 불러오지 못했습니다 (${res.status})`);
        return res.json();
      })
      .then((list) => list.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))))
      .catch((err) => {
        postsPromise = null; // 다음 이동 때 다시 시도
        throw err;
      });
  }
  return postsPromise;
}

async function loadPostSource(slug) {
  const res = await fetch(`posts/${encodeURIComponent(slug)}.md`);
  if (!res.ok) return null;
  return res.text();
}

/* --------------------------------------------------------------------------
   화면
   -------------------------------------------------------------------------- */

function render(title, ...nodes) {
  document.title = title ? `${title} | ${SITE_TITLE}` : SITE_TITLE;
  main.replaceChildren(...nodes);
}

function postCard(post) {
  return h(
    'li',
    { class: 'post-card' },
    h('article', {},
      h('div', { class: 'meta' }, timeEl(post.date)),
      h('h2', { class: 'post-card__title' }, h('a', { href: postHref(post.slug) }, post.title)),
      post.description ? h('p', { class: 'post-card__desc' }, post.description) : null,
      tagList(post.tags),
    ),
  );
}

function showList(posts, { title, description, pageTitle }) {
  const intro = h(
    'section',
    { class: 'page-intro' },
    h('h1', { class: 'page-intro__title' }, title),
    h('p', { class: 'page-intro__desc' }, description),
  );
  const list = posts.length
    ? h('ul', { class: 'post-list' }, posts.map(postCard))
    : h('p', { class: 'empty' }, '아직 글이 없습니다.');
  render(pageTitle, intro, list);
}

function showHome(posts) {
  showList(posts, { title: SITE_TITLE, description: SITE_DESCRIPTION, pageTitle: '' });
}

function showTag(tag, posts) {
  const tagged = posts.filter((post) => Array.isArray(post.tags) && post.tags.includes(tag));
  showList(tagged, {
    title: `#${tag}`,
    description: `이 태그가 붙은 글 ${tagged.length}편`,
    pageTitle: `#${tag}`,
  });
}

function showNotFound(message = '요청한 페이지를 찾을 수 없습니다.') {
  render(
    '페이지를 찾을 수 없음',
    h('section', { class: 'page-intro' },
      h('h1', { class: 'page-intro__title' }, '404'),
      h('p', { class: 'page-intro__desc' }, message),
    ),
    h('a', { class: 'back-link', href: '#/' }, '← 글 목록으로'),
  );
}

function showError(err) {
  const hint = location.protocol === 'file:'
    ? '파일을 직접 열면 글을 불러올 수 없습니다. 로컬 서버(python3 -m http.server)로 실행해 주세요.'
    : '잠시 후 다시 시도해 주세요.';
  render(
    '오류',
    h('section', { class: 'page-intro' },
      h('h1', { class: 'page-intro__title' }, '글을 불러오지 못했습니다'),
      h('p', { class: 'page-intro__desc' }, hint),
    ),
  );
  console.error(err);
}

function postNav(posts, index) {
  // posts는 최신순이므로 index-1이 다음(더 최신) 글, index+1이 이전 글이다.
  const newer = posts[index - 1];
  const older = posts[index + 1];
  if (!newer && !older) return null;
  const link = (post, label, cls) =>
    h('a', { class: cls, href: postHref(post.slug) },
      h('span', { class: 'post-nav__label' }, label),
      h('span', { class: 'post-nav__title' }, post.title),
    );
  return h('nav', { class: 'post-nav', 'aria-label': '이전 글과 다음 글' },
    older ? link(older, '← 이전 글', 'post-nav__prev') : null,
    newer ? link(newer, '다음 글 →', 'post-nav__next') : null,
  );
}

async function showPost(slug, posts, isCurrent) {
  const index = posts.findIndex((post) => post.slug === slug);
  if (!SLUG_PATTERN.test(slug) || index === -1) {
    showNotFound('요청한 글을 찾을 수 없습니다.');
    return;
  }

  const source = await loadPostSource(slug);
  if (!isCurrent()) return;
  if (source == null) {
    showNotFound('요청한 글을 찾을 수 없습니다.');
    return;
  }

  const entry = posts[index];
  const { meta, html } = parseMarkdown(source);
  const title = meta.title || entry.title;
  const date = meta.date || entry.date;
  const tags = Array.isArray(meta.tags) ? meta.tags : entry.tags;

  const content = h('div', { class: 'prose' });
  content.innerHTML = html; // 파서가 이스케이프를 마친 결과

  render(
    title,
    h('article', { class: 'post' },
      h('a', { class: 'back-link', href: '#/' }, '← 글 목록'),
      h('header', { class: 'post__header' },
        h('h1', { class: 'post__title' }, title),
        h('div', { class: 'meta post__meta' },
          timeEl(date),
          date ? ' · ' : null,
          `${readingMinutes(html)}분 분량`,
        ),
        tagList(tags),
      ),
      content,
      postNav(posts, index),
    ),
  );
}

/* --------------------------------------------------------------------------
   라우터
   -------------------------------------------------------------------------- */

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  return raw
    .split('/')
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });
}

let routeToken = 0;
let firstRoute = true;

async function route() {
  const token = ++routeToken;
  const isCurrent = () => token === routeToken;
  const [section, param, ...rest] = parseHash();

  try {
    const posts = await loadPosts();
    if (!isCurrent()) return;

    if (!section) showHome(posts);
    else if (section === 'post' && param && rest.length === 0) await showPost(param, posts, isCurrent);
    else if (section === 'tag' && param && rest.length === 0) showTag(param, posts);
    else showNotFound();
  } catch (err) {
    if (isCurrent()) showError(err);
  }

  if (!isCurrent()) return;
  window.scrollTo(0, 0);
  // 화면이 바뀌면 스크린 리더가 새 내용부터 읽도록 포커스를 옮긴다.
  if (!firstRoute) main.focus({ preventScroll: true });
  firstRoute = false;
}

// 본문 안의 "#섹션" 링크는 라우트가 아니므로 해당 제목으로 스크롤만 한다.
main.addEventListener('click', (event) => {
  const link = event.target.closest('a[href^="#"]');
  if (!link) return;
  const href = link.getAttribute('href');
  if (href.startsWith('#/')) return;

  event.preventDefault();
  if (href === '#') return;
  let id = href.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {
    // 디코딩할 수 없으면 그대로 찾는다.
  }
  const target = main.querySelector(`#${CSS.escape(id)}`);
  target?.scrollIntoView({ block: 'start' });
});

initThemeToggle(document.querySelector('.theme-toggle'));
window.addEventListener('hashchange', route);
route();

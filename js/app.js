// 라우팅, 데이터 로딩, 화면 렌더링
//
// 해시 기반 라우팅:
//   #/            글 목록 (최신순)
//   #/post/<slug> 글 상세 (posts/<slug>.md)
//   #/tag/<tag>   태그별 글 목록
//
// 화면은 DOM API(textContent 등)로 만든다. innerHTML에 넣는 것은 마크다운 파서의 출력뿐이다.

import { parseMarkdown } from './markdown.js';

const SITE_TITLE = '내 블로그';
const SLUG_RE = /^[\p{L}\p{N}_-]+$/u;

const main = document.getElementById('main');
const appsSection = document.getElementById('apps');
let postsPromise = null;
let renderToken = 0;

/* ------------------------------------------------------------------ */
/* 유틸                                                                 */
/* ------------------------------------------------------------------ */

/** 작은 DOM 생성 도우미: h('a', { href: '#/' }, '텍스트', childNode) */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    if (key === 'class') el.className = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

/** "2026-12-01" → "2026년 12월 1일" (시간대 영향을 받지 않도록 직접 계산) */
function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m) return iso ?? '';
  return `${Number(m[1])}년 ${Number(m[2])}월 ${Number(m[3])}일`;
}

const postHref = (slug) => `#/post/${encodeURIComponent(slug)}`;
const tagHref = (tag) => `#/tag/${encodeURIComponent(tag)}`;

function setTitle(title) {
  document.title = title ? `${title} — ${SITE_TITLE}` : SITE_TITLE;
}

function show(...nodes) {
  main.replaceChildren(...nodes);
  main.removeAttribute('aria-busy');
  window.scrollTo(0, 0);
}

/* ------------------------------------------------------------------ */
/* 데이터                                                               */
/* ------------------------------------------------------------------ */

async function fetchPosts() {
  const res = await fetch('posts/index.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`글 목록을 불러오지 못했습니다 (${res.status})`);
  const list = await res.json();
  if (!Array.isArray(list)) throw new Error('posts/index.json 형식이 올바르지 않습니다');

  return list
    .filter((p) => p && typeof p.slug === 'string' && SLUG_RE.test(p.slug))
    .map((p) => ({
      slug: p.slug,
      title: String(p.title ?? p.slug),
      date: String(p.date ?? ''),
      tags: Array.isArray(p.tags) ? p.tags.map(String) : [],
      description: String(p.description ?? ''),
    }))
    .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, 'ko'));
}

function getPosts() {
  if (!postsPromise) {
    postsPromise = fetchPosts().catch((err) => {
      postsPromise = null; // 다음 이동 때 다시 시도
      throw err;
    });
  }
  return postsPromise;
}

/* ------------------------------------------------------------------ */
/* 공통 조각                                                            */
/* ------------------------------------------------------------------ */

function tagList(tags) {
  if (!tags.length) return null;
  return h('ul', { class: 'tag-list', 'aria-label': '태그' },
    tags.map((tag) => h('li', {}, h('a', { class: 'tag', href: tagHref(tag) }, h('span', {}, `#${tag}`)))));
}

function postMeta(post) {
  return h('div', { class: 'post-meta' },
    post.date ? h('time', { datetime: post.date }, formatDate(post.date)) : null,
    tagList(post.tags));
}

function postCard(post) {
  return h('li', { class: 'post-list__item' },
    h('article', { class: 'post-card' },
      h('h2', { class: 'post-card__title' }, h('a', { href: postHref(post.slug) }, post.title)),
      post.description ? h('p', { class: 'post-card__desc' }, post.description) : null,
      postMeta(post)));
}

function messageView(title, text) {
  return h('section', { class: 'status' },
    h('h1', { class: 'page-title' }, title),
    h('p', {}, text),
    h('a', { class: 'back-link', href: '#/' }, '← 글 목록으로'));
}

/* ------------------------------------------------------------------ */
/* 화면                                                                 */
/* ------------------------------------------------------------------ */

async function renderList(tag) {
  const posts = await getPosts();
  const items = tag ? posts.filter((p) => p.tags.includes(tag)) : posts;

  if (tag && !items.length) {
    setTitle('태그를 찾을 수 없음');
    return [messageView('태그를 찾을 수 없습니다', `#${tag} 태그가 붙은 글이 없습니다.`)];
  }

  setTitle(tag ? `#${tag}` : '');
  const heading = tag
    ? h('h1', { class: 'page-title' }, `#${tag}`, h('span', { class: 'page-title__sub' }, `글 ${items.length}개`))
    : h('h1', { class: 'page-title' }, '글 목록');

  return [
    h('section', { 'aria-labelledby': 'list-title' },
      Object.assign(heading, { id: 'list-title' }),
      items.length
        ? h('ul', { class: 'post-list' }, items.map(postCard))
        : h('p', { class: 'status' }, '아직 글이 없습니다.'),
      tag ? h('a', { class: 'back-link', href: '#/' }, '← 전체 글 보기') : null),
  ];
}

async function renderPost(slug) {
  const notFound = () => {
    setTitle('글을 찾을 수 없음');
    return [messageView('글을 찾을 수 없습니다', '주소가 바뀌었거나 삭제된 글일 수 있습니다.')];
  };
  if (!SLUG_RE.test(slug)) return notFound();

  const posts = await getPosts();
  const index = posts.findIndex((p) => p.slug === slug);
  const entry = posts[index];
  if (!entry) return notFound(); // 목록에 없는 글은 요청하지 않는다.

  const res = await fetch(`posts/${encodeURIComponent(slug)}.md`, { cache: 'no-cache' });
  if (res.status === 404) return notFound();
  if (!res.ok) throw new Error(`글을 불러오지 못했습니다 (${res.status})`);

  const { meta, html } = parseMarkdown(await res.text());
  const post = {
    title: meta.title || entry?.title || slug,
    date: meta.date || entry?.date || '',
    tags: Array.isArray(meta.tags) ? meta.tags : entry?.tags ?? [],
  };
  setTitle(post.title);

  const body = h('div', { class: 'prose' });
  body.innerHTML = html; // 파서 출력(이스케이프·URL 검사 완료)만 innerHTML로 넣는다.

  // 목록은 최신순이므로 index - 1이 더 최신(다음) 글, index + 1이 이전 글이다.
  const newer = index > 0 ? posts[index - 1] : null;
  const older = index >= 0 && index < posts.length - 1 ? posts[index + 1] : null;
  const navLink = (p, label, modifier) => h('a', { class: `post-nav__link post-nav__link--${modifier}`, href: postHref(p.slug) },
    h('span', { class: 'post-nav__label' }, label), p.title);

  return [
    h('article', { class: 'post' },
      h('header', { class: 'post__header' },
        h('a', { class: 'back-link', href: '#/' }, '← 글 목록'),
        h('h1', { class: 'post__title' }, post.title),
        postMeta(post)),
      body,
      (older || newer) ? h('nav', { class: 'post-nav', 'aria-label': '이전 글과 다음 글' },
        older ? navLink(older, '← 이전 글', 'prev') : null,
        newer ? navLink(newer, '다음 글 →', 'next') : null) : null),
  ];
}

/* ------------------------------------------------------------------ */
/* 라우터                                                               */
/* ------------------------------------------------------------------ */

function parseRoute(hash) {
  const path = hash.replace(/^#/, '');
  if (path === '' || path === '/' || !path.startsWith('/')) return { name: 'list' };

  const [, section, ...rest] = path.split('/');
  let param = '';
  try {
    param = decodeURIComponent(rest.join('/'));
  } catch {
    return { name: 'notFound' };
  }
  if (section === 'post' && param) return { name: 'post', slug: param };
  if (section === 'tag' && param) return { name: 'tag', tag: param };
  return { name: 'notFound' };
}

async function route() {
  const token = ++renderToken;
  const r = parseRoute(location.hash);
  main.setAttribute('aria-busy', 'true');

  let nodes;
  try {
    if (r.name === 'list') nodes = await renderList();
    else if (r.name === 'tag') nodes = await renderList(r.tag);
    else if (r.name === 'post') nodes = await renderPost(r.slug);
    else {
      setTitle('페이지를 찾을 수 없음');
      nodes = [messageView('페이지를 찾을 수 없습니다', '주소를 다시 확인해 주세요.')];
    }
  } catch (err) {
    console.error(err);
    setTitle('오류');
    nodes = [messageView('문제가 생겼습니다', err instanceof Error ? err.message : String(err))];
  }

  if (token !== renderToken) return; // 그사이 다른 화면으로 이동했다면 버린다.
  show(...nodes);
  if (appsSection) appsSection.hidden = r.name !== 'list';
  main.focus({ preventScroll: true });
}

// 글 안의 #제목 링크는 라우터 대신 같은 페이지의 제목으로 스크롤한다.
main.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest('a[href^="#"]');
  if (!link) return;
  const href = link.getAttribute('href');
  if (href.startsWith('#/')) return;

  event.preventDefault();
  let id = href.slice(1);
  try { id = decodeURIComponent(id); } catch { /* 그대로 사용 */ }
  const target = document.getElementById(id);
  if (!target) return;

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
});

window.addEventListener('hashchange', route);
route();

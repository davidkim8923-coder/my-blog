# CLAUDE.md

이 파일은 이 저장소에서 작업하는 Claude Code에게 프로젝트의 목적, 구조, 규칙을 알려줍니다.

## 프로젝트 개요

마크다운(`.md`) 파일로 작성한 글을 읽어서 블로그 웹사이트로 보여주는 프로젝트입니다.

- **순수 HTML, CSS, JavaScript만 사용합니다.** React, Vue, Svelte 같은 프레임워크, Tailwind/Bootstrap 같은 CSS 프레임워크, 번들러(Webpack, Vite 등), npm 패키지를 쓰지 않습니다.
- 마크다운 파서도 외부 라이브러리(marked, markdown-it 등) 없이 직접 구현합니다.
- 빌드 단계가 없는 정적 사이트입니다. 파일을 그대로 정적 호스팅(GitHub Pages 등)에 올리면 동작해야 합니다.

## 디자인 원칙

- **깔끔하고 읽기 좋게**: 본문 가독성이 최우선입니다. 장식보다 여백과 타이포그래피로 구성합니다.
  - 본문 폭은 약 `65ch`~`720px`로 제한합니다.
  - 본문 글자 크기 `1.0625rem`~`1.125rem`, 줄간격 `1.7`~`1.8`.
  - 한글 가독성을 고려해 `word-break: keep-all`을 적용합니다.
  - 폰트는 시스템 폰트 스택을 기본으로 합니다 (`-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Pretendard", "Noto Sans KR", sans-serif`). 코드는 고정폭 폰트 스택을 씁니다.
  - 제목 계층(h1~h4), 인용문, 목록, 표, 코드 블록, 이미지가 본문 안에서 일관된 간격을 갖도록 합니다.
- **다크 모드 지원**:
  - 모든 색상은 `:root`의 CSS 변수(`--bg`, `--text`, `--muted`, `--accent`, `--border`, `--code-bg` 등)로 정의하고, 컴포넌트에서 색상 값을 직접 쓰지 않습니다.
  - 기본값은 시스템 설정(`prefers-color-scheme`)을 따릅니다.
  - 헤더의 토글 버튼으로 라이트/다크를 수동 전환할 수 있고, 선택값은 `localStorage`에 저장합니다. 수동 선택은 `<html data-theme="light|dark">`로 적용합니다.
  - 페이지 로드 시 테마 깜빡임(FOUC)을 막기 위해 테마를 결정하는 짧은 인라인 스크립트를 `<head>`에 둡니다.
  - 두 테마 모두 본문 텍스트 대비가 WCAG AA(4.5:1) 이상이어야 합니다.
- **모바일 대응 (모바일 퍼스트)**:
  - 기본 스타일을 모바일 기준으로 작성하고 `min-width` 미디어 쿼리로 넓은 화면을 보강합니다.
  - 좌우 여백 최소 `16px`, 가로 스크롤이 생기지 않아야 합니다. 단, 코드 블록과 표는 자체적으로 가로 스크롤(`overflow-x: auto`)합니다.
  - 이미지는 `max-width: 100%; height: auto;`.
  - 터치 대상(버튼, 링크)은 최소 44×44px.
  - `<meta name="viewport" content="width=device-width, initial-scale=1">`를 반드시 포함합니다.

## 디렉터리 구조

```
my-blog/
├── index.html          # 단일 진입점 (글 목록 + 글 상세를 모두 렌더링)
├── css/
│   └── style.css       # 전체 스타일 (CSS 변수, 라이트/다크 테마, 반응형)
├── js/
│   ├── app.js          # 라우팅, 데이터 로딩, 화면 렌더링
│   ├── markdown.js     # 마크다운 → HTML 파서 (직접 구현)
│   └── theme.js        # 다크 모드 토글
├── posts/
│   ├── index.json      # 글 목록 매니페스트
│   └── *.md            # 블로그 글 (파일명 = slug)
├── images/             # 글에서 사용하는 이미지
└── scripts/
    └── build.mjs       # 빌드(검사) 스크립트 — 사이트에는 포함되지 않는 개발 도구
```

## 동작 방식

1. `index.html`이 로드되면 `js/app.js`가 `posts/index.json`을 `fetch`로 불러와 글 목록을 만듭니다.
2. 라우팅은 해시 기반입니다 (서버 설정 없이 정적 호스팅에서 동작하도록).
   - `#/` → 글 목록 (최신 날짜순)
   - `#/post/<slug>` → `posts/<slug>.md`를 불러와 렌더링
   - `#/tag/<tag>` → 해당 태그의 글 목록
   - 존재하지 않는 글은 404 메시지를 보여줍니다.
3. 브라우저는 `posts/` 폴더 목록을 읽을 수 없으므로, 새 글을 추가하면 **`posts/index.json`에도 항목을 추가해야 합니다.**
4. 화면 전환 시 `document.title`을 갱신하고, 스크롤을 맨 위로 올립니다.

### 글 형식 (front matter)

각 마크다운 파일은 맨 위에 YAML 스타일 front matter를 가집니다. 파서는 단순한 `key: value` 형식과 `[a, b]` 형태의 배열만 지원하면 됩니다.

```markdown
---
title: 첫 번째 글
date: 2026-12-01
tags: [일상, 개발]
description: 목록에 보여줄 한 줄 요약
---

본문 내용...
```

### `posts/index.json` 형식

```json
[
  {
    "slug": "first-post",
    "title": "첫 번째 글",
    "date": "2026-12-01",
    "tags": ["일상", "개발"],
    "description": "목록에 보여줄 한 줄 요약"
  }
]
```

## 마크다운 파서 (`js/markdown.js`)

외부 라이브러리 없이 구현하며, 아래 문법을 지원합니다.

- 블록: 제목(`#`~`######`), 문단, 인용문(`>`), 순서/비순서 목록(중첩 포함), 펜스 코드 블록(```` ```lang ````), 수평선(`---`), 표(GFM 스타일)
- 인라인: 굵게(`**`), 기울임(`*`/`_`), 인라인 코드(`` ` ``), 링크(`[text](url)`), 이미지(`![alt](src)`), 취소선(`~~`)
- 코드 블록에는 `class="language-<lang>"`를 붙입니다. 문법 하이라이팅은 필수가 아닙니다.
- 제목에는 slug 형태의 `id`를 붙여 앵커 링크가 가능하게 합니다.

**보안 규칙**: 마크다운 원문의 텍스트는 반드시 HTML 이스케이프(`&`, `<`, `>`, `"`, `'`)한 뒤 변환합니다. 링크/이미지 URL은 `javascript:` 등 위험한 스킴을 차단합니다. 렌더링 결과를 `innerHTML`에 넣는 곳은 파서 출력뿐이어야 합니다.

파서는 순수 함수(`parseMarkdown(text) → { meta, html }`)로 유지해 DOM 없이도 테스트할 수 있게 합니다.

## 로컬 실행

`fetch`는 `file://`에서 동작하지 않으므로 로컬 정적 서버로 실행합니다.

```bash
python3 -m http.server 8000
```

그 다음 브라우저에서 `http://localhost:8000`을 엽니다.

## 빌드 (변경사항을 적용할 때 반드시 실행)

**파일을 하나라도 바꿨다면, 작업을 마쳤다고 보고하기 전에 반드시 빌드를 실행합니다.** 사이트는 빌드 결과물이 없는 정적 파일이므로, 여기서 "빌드"는 배포해도 되는 상태인지 확인하는 검사 단계입니다.

```bash
node scripts/build.mjs
```

- `scripts/build.mjs`는 외부 패키지 없이 Node.js만으로 다음을 검사합니다: `js/` 문법, `posts/index.json` 형식, 목록에 없는 글 파일, 글 파일의 front matter(제목·날짜·태그)와 목록 정보 일치, 본문의 로컬 이미지 존재.
- 빌드가 실패하면(종료 코드 1) 원인을 고친 뒤 다시 실행해 성공할 때까지 반복합니다. 실패한 채로 작업을 끝내지 않습니다.
- 빌드 성공 후 브라우저에서 새로고침해 화면을 확인하고, 사용자에게 빌드 결과를 함께 알립니다.
- 새로운 검사 규칙이 필요해지면 이 스크립트에 추가합니다.

## 코딩 규칙

- JavaScript: ES 모듈(`<script type="module">`), `const`/`let`, `async/await` 사용. 전역 변수를 만들지 않습니다.
- 시맨틱 HTML 사용: `<header>`, `<main>`, `<article>`, `<nav>`, `<footer>`, `<time datetime="...">`.
- 접근성: 이미지 `alt`, 버튼 `aria-label`(특히 테마 토글), 키보드 포커스 표시(`:focus-visible`)를 유지합니다.
- CSS: 클래스 이름은 짧고 의미 있게(BEM 스타일 권장). `!important`는 쓰지 않습니다.
- 애니메이션은 `prefers-reduced-motion`을 존중합니다.
- 새 의존성(CDN 스크립트 포함)을 추가하지 않습니다.

## 변경 후 확인할 것

- `node scripts/build.mjs`가 성공하는지 (위 "빌드" 참고)
- 라이트/다크 두 테마에서 목록 화면과 글 화면이 모두 정상적으로 보이는지
- 모바일 폭(375px)에서 가로 스크롤이 생기지 않는지, 코드 블록/표만 내부 스크롤되는지
- 새 글을 추가했다면 `posts/index.json`에 항목이 있고 front matter와 내용이 일치하는지
- 브라우저 콘솔에 오류가 없는지

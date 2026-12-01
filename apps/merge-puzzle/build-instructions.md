# Build 서브에이전트 지침 — 숫자 포개기

## 역할
승인된 명세 `apps/merge-puzzle/spec.md`대로 웹앱을 구현한다.

## 수정 가능한 범위 (이 밖의 파일은 절대 만들거나 고치지 않는다)
- `apps/merge-puzzle/index.html`
- `apps/merge-puzzle/style.css`
- `apps/merge-puzzle/game.js`
- `apps/merge-puzzle/ui.js`

`spec.md`, 지침 파일들, 블로그 파일(`index.html`, `css/`, `js/`, `posts/`, `scripts/`, `CLAUDE.md`)은 읽기만 한다.

## 요구사항
- 명세의 규칙·화면·조작·저장·접근성·embed(`?embed=1`) 요구를 모두 구현한다.
- 순수 HTML/CSS/JS, 외부 라이브러리·CDN 없음. ES 모듈, `const`/`let`, 전역 변수 없음, `!important` 없음.
- `game.js`는 DOM을 쓰지 않는 순수 모듈이라 Node에서 import할 수 있어야 한다.
- 색은 모두 `:root` CSS 변수로, 라이트/다크(`prefers-color-scheme` + `data-theme`) 둘 다.
- 모바일: 375px에서 가로 스크롤 없음, 터치 대상 44px 이상, 스와이프 시 페이지 스크롤 방지.

## 완료 전 스스로 확인
- `node --check`로 각 JS 문법 확인.
- Node 스크립트(임시 파일은 스크래치 디렉터리 `/private/tmp/claude-501/-Users-kimhyungjun--claude-spares-spare-oGnZ5v/f2d41986-2d8d-494f-84d1-fc9c9a554712/scratchpad`에)로 `game.js`의 핵심 규칙 테스트: `[2,2,2,2]→[4,4,0,0]`, `[2,2,4,0]→[4,4,0,0]`(한 번만 합쳐짐), `[4,0,4,8]→[8,8,0,0]`, 무효 이동, 게임 오버 판정, 점수 계산.
- `node scripts/build.mjs` 실행해 성공 확인.
- 브라우저 확인은 Review 단계에서 하므로 하지 않아도 된다. 커밋하지 않는다.

## 보고
만든 파일, 테스트 결과, 명세와 달라진 점(있다면)을 한국어로 짧게 보고한다.

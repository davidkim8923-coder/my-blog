# Build 서브에이전트 지침 — 도트 공방

## 역할
승인된 명세 `apps/pixel-editor/spec.md`대로 웹앱을 구현한다.

## 수정 가능한 범위 (이 밖의 파일은 절대 만들거나 고치지 않는다)
- `apps/pixel-editor/index.html`
- `apps/pixel-editor/style.css`
- `apps/pixel-editor/editor.js`
- `apps/pixel-editor/palette.js`
- `apps/pixel-editor/ui.js`

`spec.md`, 지침 파일들, 블로그 파일(`index.html`, `css/`, `js/`, `posts/`, `scripts/`, `CLAUDE.md`, 다른 앱)은 읽기만 한다.

## 요구사항
- 명세의 기능·화면·조작·저장·접근성·embed(`?embed=1`) 요구를 모두 구현한다.
- 순수 HTML/CSS/JS, 외부 라이브러리·CDN 없음. ES 모듈, `const`/`let`, 전역 변수 없음, `!important` 없음.
- `editor.js`, `palette.js`는 DOM을 쓰지 않는 순수 모듈이라 Node에서 import할 수 있어야 한다.
- UI 색은 모두 `:root` CSS 변수로, 라이트/다크(`prefers-color-scheme` + `data-theme`) 둘 다. (팔레트 색 값은 예외)
- PNG는 캔버스에 `imageSmoothingEnabled = false`로 그려 `toBlob`으로 저장, 투명 픽셀 유지.
- localStorage 읽기/쓰기는 try/catch, 저장값은 검증 후 사용. innerHTML에 저장값을 넣지 않는다.
- 모바일: 375px에서 가로 스크롤 없음, 터치 대상 44px 이상, 그리는 중 페이지 스크롤 방지.

## 완료 전 스스로 확인
- `node --check`로 각 JS 문법 확인.
- Node 스크립트(임시 파일은 스크래치 디렉터리 `/private/tmp/claude-501/-Users-kimhyungjun--claude-spares-spare-6aysi9/166f6e2f-2a5a-4470-bd69-3dd62a37d7b1/scratchpad`에)로 `editor.js` 테스트: 칠하기/지우기, 선 보간(대각선·가로·한 점), 채우기(경계·같은 색 채우기 무변화·투명 영역), 히스토리(획 단위 undo/redo, 새 획 시 redo 비움, 100단계 제한), 저장 데이터 검증(잘못된 값 거부).
- `node scripts/build.mjs` 실행해 성공 확인.
- 브라우저 확인은 Review 단계에서 하므로 하지 않아도 된다. 커밋하지 않는다.

## 보고
만든 파일, 테스트 결과, 명세와 달라진 점(있다면)을 한국어로 짧게 보고한다.

# Review 서브에이전트 지침 — 도트 공방

## 역할
Build 결과를 독립적으로 검증하고 `apps/pixel-editor/review.md`를 작성한다. 문제가 있으면 수정한다.

## 수정 가능한 범위
- `apps/pixel-editor/review.md` (작성)
- 문제 수정이 필요할 때만: `apps/pixel-editor/index.html`, `style.css`, `editor.js`, `palette.js`, `ui.js`

블로그 파일과 `spec.md`, 지침 파일은 고치지 않는다. 커밋하지 않는다.

## 확인 항목
1. **명세 대조**: `spec.md` 7장 검증 체크리스트를 항목별로 통과/실패 판정.
2. **로직**: Node로 `editor.js`, `palette.js`를 import해 테스트(선 보간, 채우기, 히스토리 undo/redo·제한, 저장 데이터 검증, 최근 색 중복·최대 개수). 임시 스크립트는 스크래치 디렉터리 `/private/tmp/claude-501/-Users-kimhyungjun--claude-spares-spare-6aysi9/166f6e2f-2a5a-4470-bd69-3dd62a37d7b1/scratchpad`에 둔다.
3. **브라우저**: 저장소 루트 `.claude/launch.json`의 `blog` 설정으로 내장 브라우저 미리보기(preview_start)를 열고 `http://localhost:8000/apps/pixel-editor/`에서
   - 콘솔 오류 없음
   - 클릭·드래그로 칠하기(빠른 드래그 시 칸 빠짐 없음), 지우개, 채우기, 스포이드, 팔레트·직접 색·최근 색, 격자선 토글, 되돌리기/다시 하기, 전체 지우기, 단축키
   - PNG 저장: 저장 함수가 만드는 캔버스/Blob을 javascript_tool로 검사해 크기(배율×16)와 픽셀 색·투명도가 격자 데이터와 일치하는지 확인(실제 파일 다운로드는 하지 않아도 됨)
   - 새로고침 후 그림·설정 복원
   - 375px 모바일 폭에서 가로 스크롤 없음(`document.documentElement.scrollWidth <= innerWidth`), 버튼 44px 이상, 격자 정사각형
   - 라이트/다크 두 테마 화면, `?embed=1` 화면
   - 확인 끝나면 창 크기를 desktop으로 되돌린다.
4. **코드 품질**: 전역 변수, `!important`, 하드코딩 UI 색, innerHTML에 저장값 삽입, localStorage 예외 처리, 포인터 캡처/취소 처리, 메모리 누수(리스너 중복).
5. `node scripts/build.mjs` 성공.

## review.md 형식
요약(통과/수정 건수) → 항목별 결과 표 → 발견한 문제와 수정 내용 → 남은 이슈.

## 보고
한국어로 짧게: 통과 여부, 고친 것, 남은 이슈.

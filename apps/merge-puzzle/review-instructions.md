# Review 서브에이전트 지침 — 숫자 포개기

## 역할
Build 결과를 독립적으로 검증하고 `apps/merge-puzzle/review.md`를 작성한다. 문제가 있으면 수정한다.

## 수정 가능한 범위
- `apps/merge-puzzle/review.md` (작성)
- 문제 수정이 필요할 때만: `apps/merge-puzzle/index.html`, `style.css`, `game.js`, `ui.js`

블로그 파일과 `spec.md`, 지침 파일은 고치지 않는다. 커밋하지 않는다.

## 확인 항목
1. **명세 대조**: `spec.md` 7장 검증 체크리스트를 항목별로 통과/실패 판정.
2. **로직**: Node로 `game.js`를 import해 규칙 테스트(합치기 1회 제한, 앞쪽 쌍 우선, 무효 이동, 승리/게임오버, 점수, 되돌리기 상태). 임시 스크립트는 스크래치 디렉터리 `/private/tmp/claude-501/-Users-kimhyungjun--claude-spares-spare-oGnZ5v/f2d41986-2d8d-494f-84d1-fc9c9a554712/scratchpad`에 둔다.
3. **브라우저**: 저장소 루트의 `.claude/launch.json` 설정(없으면 `python3 -m http.server 8000` 대응 설정)으로 내장 브라우저 미리보기(preview_start)를 열고 `http://localhost:8000/apps/merge-puzzle/`에서
   - 콘솔 오류 없음
   - 키 입력으로 타일 이동·합치기·점수 갱신, 새 게임, 되돌리기, 새로고침 후 상태/최고점 유지
   - 375px 모바일 폭에서 가로 스크롤 없음(`document.documentElement.scrollWidth <= innerWidth`), 버튼 44px 이상
   - 라이트/다크 두 테마 화면, `?embed=1` 화면
   - 타일 글자/배경 대비를 계산해 4.5:1 이상인지(큰 글자는 3:1) 확인
   - 확인 끝나면 창 크기를 desktop으로 되돌린다.
4. **코드 품질**: 전역 변수, `!important`, 하드코딩 색, innerHTML에 사용자 입력/저장값 삽입, localStorage 예외 처리, `prefers-reduced-motion`.
5. `node scripts/build.mjs` 성공.

## review.md 형식
요약(통과/수정 건수) → 항목별 결과 표 → 발견한 문제와 수정 내용 → 남은 이슈.

## 보고
한국어로 짧게: 통과 여부, 고친 것, 남은 이슈.

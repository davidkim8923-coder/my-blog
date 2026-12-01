# Gemini 교차 리뷰 — merge-puzzle

## 요약
핵심 게임 규칙과 기본 데스크톱 동작은 깔끔하게 구현되어 있으나, `localStorage` 저장 데이터 검증의 32비트 비트연산 오버플로 허점과 멀티 탭(`embed` + 새 창)에서의 최고 점수 덮어쓰기 버그 등 실질적인 결함이 남아 있다. 또한 한글 IME 상태에서의 단축키 미동작, 오버레이의 대화상자 접근성 부재, 모바일 멀티터치 스와이프 오작동, 6자리 타일·큰 점수·텍스트 확대 시 레이아웃 깨짐을 추가로 발견했다.

## 추가 발견 문제

### 1. [높음] `isTileValue` 32비트 비트연산 오버플로 및 저장 데이터 검증 허점
- 위치: `apps/merge-puzzle/game.js:220-239`, `apps/merge-puzzle/game.js:253-269`, `apps/merge-puzzle/ui.js:85-88`
- 문제:
  - `isTileValue(v)`(`game.js:221`)가 `(v & (v - 1)) === 0`으로 2의 거듭제곱을 검사한다. JavaScript의 `&` 연산자는 피연산자를 부호 있는 32비트 정수(`ToInt32`)로 절삭하므로, `4294967298`(`2^32 + 2`), `12884901888`(`3 * 2^32`), `1e20`처럼 2의 거듭제곱이 아닌 정수가 모두 `true`를 반환해 `isValidSaved`를 통과한다.
  - `isCount(v)`(`game.js:225`)도 `Number.isInteger(v)`만 검사해 `Number.MAX_SAFE_INTEGER` 초과값(`1e308`)을 허용한다.
  - `fromSaved`(`game.js:263-265`)는 `data.won`과 `data.keepPlaying`의 타입·일관성을 검사하지 않고 `Boolean(...)`으로 변환한다. `grid`에 2048 이상 타일이 없는데 `won: true`가 들어 있으면 로드 즉시 "목표 도달!" 오버레이가 뜨며, `keepPlaying: "false"` 같은 문자열도 `true`로 해석된다.
  - `loadBest()`(`ui.js:86-87`)는 `Number.parseInt`와 `Number.isInteger`만 확인하므로 `"123abc"`나 `"1e+27"`(정밀도 손실 정수) 같은 오염된 문자열을 정상 최고 점수로 수용한다.
  - 재현 방법: `localStorage.setItem('pogae:state', JSON.stringify({grid:[4294967298,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0],score:0,moves:0,won:true,keepPlaying:false}))` 실행 후 새로고침하면 비정상 타일이 그려지고 목표 도달 오버레이가 표시된다.
- 수정 제안:
  - 4×4 판의 이론상 최대 타일은 `2^17 = 131072`이므로 `isTileValue`에서 `Number.isSafeInteger(v)`와 상한(`v <= 131072` 또는 `BigInt` 비트 연산 `(BigInt(v) & (BigInt(v) - 1n)) === 0n`)을 함께 검사한다.
  - `isCount`는 `Number.isSafeInteger(v) && v >= 0`으로 제한하고, `fromSaved`에서는 타일 값이 단조 증가하므로 `won`은 `hasWon(grid)`로 계산하며 `keepPlaying`은 `data.keepPlaying === true && won`으로 제한한다.
  - `loadBest()`는 `/^\d+$/.test(raw)` 확인 후 `Number(raw)`가 `Number.isSafeInteger`인지 검증한다.

### 2. [높음] 멀티 탭(embed + 새 창) 및 상태 복원 시 최고 점수(`pogae:best`) 덮어쓰기·증발
- 위치: `apps/merge-puzzle/ui.js:100-105`, `apps/merge-puzzle/ui.js:449-454`, `apps/merge-puzzle/ui.js:466-476`
- 문제:
  - **멀티 탭 덮어쓰기**: `spec.md:174`에 따라 블로그의 `?embed=1` iframe과 "새 창에서 열기" 탭이 동시에 열려 있는 상황이 자연스럽게 발생한다. 탭 B에서 최고 점수 2000을 달성해 `pogae:best`에 저장한 뒤 탭 A로 돌아와 한 수 움직이거나 "새 게임"을 누르면, 탭 A의 `save()`(`ui.js:101-102`)가 저장소의 최신 값을 읽지 않고 메모리 변수 `best`(예: 100)로 `localStorage`를 덮어써 최고 점수가 영구 손실된다. `storage` 이벤트 리스너(`ui.js:449-454`)도 `STORAGE.theme`만 처리한다.
  - **복원 시 미동기화**: `init()`(`ui.js:466-471`)에서 `pogae:best`가 비어 있거나 `restored.score`보다 작은 상태로 복원되면, `renderInfo()`(`ui.js:223`)는 `Math.max(best, current.score)`로 화면에 `restored.score`를 최고 점수로 보여주지만 메모리 `best`는 갱신하지 않는다. 이 상태에서 이동 없이 바로 "새 게임"을 누르면 `current.score`가 0이 되며 최고 점수가 갑자기 0(또는 이전 값)으로 증발한다.
- 수정 제안:
  - `save()`에서 저장 직전 `best = Math.max(best, loadBest(), current.score)`로 병합한다.
  - `init()`에서 `restored` 복원 시 `best = Math.max(best, restored.score)`를 반영하고 필요 시 `STORAGE.best`에 저장한다.
  - `storage` 이벤트 리스너에서 `event.key === STORAGE.best` 또는 `event.key === null`(`localStorage.clear()`)일 때 `best = Math.max(loadBest(), current.score)`와 화면 표시를 동기화한다.

### 3. [중간] 한글 입력(IME) 상태에서 WASD·N·U·Ctrl/Cmd+Z 단축키 미동작
- 위치: `apps/merge-puzzle/ui.js:347-376`
- 문제:
  - `onKeyDown`은 `event.key`의 영문 소문자(`w`, `a`, `s`, `d`, `n`, `u`, `z`)만 비교한다(`ui.js:349-375`).
  - 한국어 UI 앱(`lang="ko"`)에서 사용자가 한글 입력기(두벌식 등) 상태로 `W/A/S/D`, `N`, `U`, `Ctrl/Cmd+Z`를 누르면 `event.key`가 `'ㅈ'`, `'ㅁ'`, `'ㄴ'`, `'ㅇ'`, `'ㅜ'`, `'ㅕ'`, `'ㅋ'` (또는 환경에 따라 `'Process'` / `event.isComposing === true`)으로 전달되어 방향키를 제외한 모든 키보드 단축키가 동작하지 않는다.
  - 재현 방법: OS 입력 소스를 한글로 전환한 상태에서 게임 판에 포커스를 두고 `W/A/S/D`, `N`, `U`, `Cmd/Ctrl+Z` 입력 시 아무 반응이 없다.
- 수정 제안:
  - 영문 비-QWERTY 레이아웃 호환을 위해 `event.key` 매칭을 우선 유지하되, `event.key`가 ASCII 영문자가 아닌 경우(한글 자모 등)에는 `event.code`(`KeyW`, `KeyA`, `KeyS`, `KeyD`, `KeyN`, `KeyU`, `KeyZ`)로 폴백한다. 또한 입력 필드가 아닌 곳에서는 `event.isComposing`이더라도 물리 키 코드로 단축키를 허용할지 분기한다.

### 4. [중간] 오버레이의 대화상자 접근성(ARIA) 누락 및 뒤쪽 게임 판 포커스 이탈
- 위치: `apps/merge-puzzle/index.html:59-68`, `apps/merge-puzzle/ui.js:243-274`
- 문제:
  - `.overlay`(`index.html:64-68`)가 게임 판을 가리고 포커스를 강제로 내부 버튼으로 이동시키지만(`ui.js:273`), `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `aria-describedby`가 전혀 지정되어 있지 않다.
  - "목표 도달!" 상태에서 페이지를 새로고침하면 `init()` → `renderFresh()` → `renderOverlay()`가 `announce()` 없이 바로 "계속하기" 버튼에 포커스를 옮기므로, 스크린리더 사용자는 제목("목표 도달!")과 내용("2048 타일을 만들었어요.") 없이 "계속하기, 버튼"만 듣게 된다.
  - 오버레이가 표시 중일 때도 뒤쪽 `.board__grid`(`tabindex="0"`)가 비활성화되지 않아 `Shift+Tab`으로 가려진 게임 판에 포커스가 진입한다.
- 수정 제안:
  - `.overlay`에 `role="dialog"`, `aria-modal="true"`, `aria-labelledby="overlay-title"`, `aria-describedby="overlay-text"`를 추가하고 `.overlay__title`, `.overlay__text`에 대응 `id`를 부여한다.
  - 오버레이가 열릴 때 `el.grid.inert = true`(또는 `tabindex="-1"` 및 `aria-hidden="true"`)를 적용하고 닫힐 때 복원한다.

### 5. [중간] 멀티터치(두 손가락 제스처) 및 포인터 캡처 해제 시 스와이프 오작동
- 위치: `apps/merge-puzzle/ui.js:382-419`, `apps/merge-puzzle/ui.js:481-483`
- 문제:
  - **멀티터치 오인**: `onPointerDown`(`ui.js:385`)에서 `!event.isPrimary`이면 진행 중인 `gesture`를 취소하지 않고 바로 `return`한다. 모바일에서 첫 손가락이 판에 닿은 뒤 두 번째 손가락을 대어 핀치 등 멀티터치 제스처를 하다가 첫 손가락을 떼면 `onPointerUp`이 단일 스와이프로 판정해 타일이 움직인다.
  - **포인터 캡처 해제 미처리**: `setPointerCapture`가 실패(`ui.js:391`)하거나 iframe 경계·시스템 팝업 등으로 캡처가 풀렸을 때 `lostpointercapture`를 처리하지 않아 `pointerup`을 받지 못한 `gesture`가 남는다. 마우스 `pointerId`는 고정(보통 `1`)이므로 1초 이내에 판 밖에서 눌러 판 위에서 떼면 잔존한 이전 `gesture` 좌표와 계산되어 의도치 않은 이동이 발생할 수 있다.
- 수정 제안:
  - `onPointerDown`에서 `!event.isPrimary`일 때 진행 중인 `gesture = null`로 무효화(또는 활성 `pointerId` `Set`을 관리해 2개 이상이면 제스처 취소)한다.
  - `el.board.addEventListener('lostpointercapture', onPointerCancel)`을 등록해 캡처 유실 시 `gesture`를 정리한다.

### 6. [중간] 6자리 타일(`131072`)에서 글자 크기 규칙 누락으로 타일 넘침
- 위치: `apps/merge-puzzle/style.css:328`, `apps/merge-puzzle/style.css:337-339`, `apps/merge-puzzle/ui.js:127`
- 문제:
  - `ui.js:127`은 자리수를 그대로 `data-digits`에 기록하지만, `style.css:337-339`는 `data-digits="3"`, `"4"`, `"5"`까지만 정의되어 있다.
  - 4×4 판에서 이론상 가능한 최대 타일은 6자리인 `131072`(`2^17`)다. `data-digits="6"`이 되면 축소 규칙에 매칭되지 않아 1~2자리용 기본 크기(`clamp(1rem, 11cqi, 2.75rem)`)로 되돌아가므로 숫자가 타일 폭을 크게 벗어나며, `spec.md:55`("4자리 이상은 더 작게")와도 어긋난다.
  - 재현 방법: `localStorage`에 `131072` 타일을 넣어 복원하거나 도달하면 6자리 숫자가 기본 크기(최대 44px)로 렌더링되어 인접 타일을 침범한다.
- 수정 제안:
  - `style.css`에 `.tile[data-digits="6"] { font-size: clamp(0.6875rem, 4.6cqi, 1.125rem); }` 규칙을 추가하고, `ui.js:127`에서 `Math.min(6, String(tile.value).length)`로 상한을 두어 6자리 이상 모두 축소 규칙이 적용되도록 한다.

### 7. [중간] 좁은 화면(320px) 및 텍스트 확대 시 점수판 깨짐과 버튼 줄바꿈 불가
- 위치: `apps/merge-puzzle/style.css:129`, `apps/merge-puzzle/style.css:202-235`
- 문제:
  - `.score`는 `grid-template-columns: repeat(3, 1fr)`이지만 `.score__item`에 `min-width: 0`이 없고 `body`의 `overflow-wrap: break-word`(`style.css:129`)를 상속받는다. 320px 폭에서 각 칸의 내부 폭은 약 72px이어서, 2048 이후 계속 진행해 점수가 6자리(예: `123456`) 이상이 되거나 브라우저 글꼴이 커지면 `1.25rem` 볼드 숫자가 중간에서 줄바꿈되거나 해당 칸만 늘어나 3칸 균형과 전체 높이가 깨진다(`embed` 620px 높이 여유 21px도 소진될 수 있음).
  - `.controls`(`style.css:231-235`)에 `flex-wrap: wrap`이 없어, 텍스트를 200% 확대(WCAG 1.4.4)하거나 320px 화면에서 큰 시스템 글꼴을 사용할 때 "새 게임"과 "되돌리기" 버튼이 한 줄에서 넘쳐 가로 스크롤이나 잘림이 발생한다.
- 수정 제안:
  - `.score__item`에 `min-width: 0;`을 추가하고 `.score__value`에 `font-size: clamp(1rem, 4.5vw, 1.25rem); overflow-wrap: normal;`을 적용한다.
  - `.controls`에 `flex-wrap: wrap;`을 추가한다.

### 8. [낮음] 오버레이 표시 중·무효 상태에서도 `preventDefault()` 호출
- 위치: `apps/merge-puzzle/ui.js:352-366`
- 문제:
  - `spec.md:88`은 "처리한 키는 `preventDefault()`로 페이지 스크롤 방지"라고 명시한다.
  - 그러나 `ui.js:363-364`는 오버레이("목표 도달!" / "게임 오버")가 열려 `doMove(dir)`가 즉시 반환되는 상태에서도 무조건 `event.preventDefault()`를 먼저 호출해 방향키 페이지 스크롤을 차단한다.
  - 또한 `Ctrl/Cmd+Z`(`ui.js:352-355`)는 `previous === null`(되돌릴 수 없는 상태)이거나 `isTypingTarget`인 경우에도 검사 없이 `event.preventDefault()`를 호출한다.
- 수정 제안:
  - 방향키/WASD는 `!overlayVisible()`일 때만 처리·`preventDefault()`를 호출하고, `Ctrl/Cmd+Z`는 `previous !== null && !isTypingTarget(event.target)` 조건에서만 가로채도록 변경한다.

### 9. [낮음] `embed` 모드 판 크기 계산의 최소 하한 부재 및 `100vh` 사용
- 위치: `apps/merge-puzzle/style.css:475-478`
- 문제:
  - `.is-embed .board`의 폭이 `min(100%, 440px, 100vh - 210px)`로 계산된다.
  - `100vh - 210px`에 최소 크기 하한이 없어 iframe 높이가 작거나 모바일 가로 모드 등에서 뷰포트 높이가 300px 이하가 되면 판이 90px 이하로 찌그러지거나 210px 이하에서 0px로 사라진다.
  - 또한 `body`에는 `100dvh`를 사용하면서(`style.css:121`) 여기에는 `100vh`만 사용해 모바일 동적 주소창 환경에서 높이가 어긋난다.
- 수정 제안:
  - `width: min(100%, 440px, max(200px, 100dvh - 210px));` (폴백으로 `100vh` 선행 선언)처럼 최소 크기를 보장한다.

### 10. [낮음] `addRandomTile()`에 `tiles` 없는 상태 전달 시 `grid`와 `tiles` 불일치
- 위치: `apps/merge-puzzle/game.js:106-123`
- 문제:
  - `spec.md:111-115`는 `tiles`를 선택적 애니메이션 필드로 기술하고 있으며 `move()`(`game.js:150-153`)도 `tiles`가 없는 상태 객체(`{ grid, score, moves, ... }`)를 받으면 `tilesFromGrid`로 보정한다.
  - 반면 공개 함수인 `addRandomTile()`(`game.js:114-122`)은 `(state.tiles ?? []).concat(...)`만 수행해 기존 `grid`의 타일을 누락한 `tiles` 배열(새 타일 1개만 포함)을 반환한다. 또한 `state.tiles`는 존재하지만 `state.nextId`가 없는 입력에서는 `nextId ?? 1`을 사용해 기존 타일 `id: 1`과 ID가 충돌한다.
- 수정 제안:
  - `addRandomTile()`에서도 `move()`와 동일하게 `!Array.isArray(state.tiles)`이면 `tilesFromGrid(state.grid, state.nextId ?? 1)`로 초기화하고, `state.nextId`가 없으면 기존 `tiles`의 최대 `id + 1`을 사용하도록 통일한다.

## review.md 평가에 대한 의견
- **"수정: 0건 / 통과" 판정 (`review.md:5-6, 94`)**: 기본 로직 단위 테스트와 영문·단일 탭 기준 UI 검증은 꼼꼼했으나, `isTileValue` 32비트 오버플로, 멀티 탭 최고 점수 덮어쓰기, 한글 IME 단축키 미동작, 오버레이 ARIA 누락 등 실사용 결함이 남아 있어 무결함 통과 판정은 보완이 필요하다.
- **저장본 검증 통과 (`review.md:23, 89`)**: 값 `3`과 길이 `15` 같은 단순 오류만 확인하여 32비트 초과 비-거듭제곱 정수(`4294967298` 등), `won`/`keepPlaying` 불일치, `loadBest()`의 `parseInt` 허점을 놓쳤다.
- **`overscroll-behavior: contain` 확인 (`review.md:30`)**: `.board`는 스크롤 컨테이너(`overflow: auto/scroll`)가 아니므로 `.board`에 선언된 `overscroll-behavior: contain`은 CSS 명세상 동작하지 않는다(실제 모바일 당겨서 새로고침 방지는 `touch-action: none`에 의존함). 코드에 속성이 존재한다는 근거만으로 통과 처리한 점은 보완이 필요하다.
- **라이트 32 타일 WCAG 큰 글자 근거 (`review.md:66`)**: 320px 판에서 실측 약 30px이라 "32" 타일이 큰 글자(bold 14pt ≈ 18.67px 이상)에 해당하는 것은 맞으나, "굵게(700) 최소 16px"은 18.67px 미만이므로 최소값 16px을 큰 글자 근거로 든 서술은 부정확하다.
- **embed·반응형 검증 범위 (`review.md:41, 68-79`)**: 초기 작은 점수(0~66)와 18~20px 글꼴까지만 측정되어 6자리 이상 점수, 200% 텍스트 확대, 작은 뷰포트 높이(300px 이하)에서의 깨짐이 드러나지 않았다.

---

## Claude 반영 결과 (2026-12-01)
코드 대조와 브라우저 확인(320px, 한글 자모 키 입력, 저장본 변조, 최고 점수 병합, 오버레이 포커스)을 거쳐 정리했다.

| # | 판단 | 조치 |
|---|---|---|
| 1 | 타당 (변조된 저장본 한정이라 실제 영향은 낮음) | 타일 상한 131072, `isSafeInteger`, `won`은 판에서 재계산, `keepPlaying === true`, `loadBest` 숫자 문자열 검사 |
| 2 | 타당 | `save()`에서 저장소 값과 병합, 복원 시 최고 점수 갱신, `storage` 이벤트로 동기화 |
| 3 | 타당 | `event.key`가 ASCII가 아니면 `event.code`(KeyW 등)로 판단 |
| 4 | 타당 | 오버레이에 `role="dialog"`·`aria-modal`·labelledby/describedby, 열려 있는 동안 판 `inert` |
| 5 | 타당 | 두 번째 손가락이 닿으면 스와이프 취소, `lostpointercapture` 처리 |
| 6 | 타당 | `data-digits="6"` 글자 크기 규칙 추가, 자리수 상한 6 |
| 7 | 타당 (예방) | `.score__item { min-width: 0 }`, 점수 글자 크기 clamp, `.controls` 줄바꿈 허용 |
| 8 | 반영 안 함 | 오버레이 중 방향키 스크롤 차단은 게임 화면에서 오히려 자연스럽고, 앱에 입력 필드가 없어 Ctrl+Z 가로채기의 실제 피해가 없음 |
| 9 | 반영 안 함 | 블로그 iframe 높이가 620px로 고정되어 판 폭이 410px로 계산됨. 작은 높이 시나리오가 발생하지 않음 |
| 10 | 반영 안 함 | `addRandomTile` 호출부는 모두 `tiles`가 있는 상태를 넘김. 외부 공개 API가 아님 |

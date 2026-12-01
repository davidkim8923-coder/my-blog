# Gemini 교차 리뷰 — pixel-editor

## 요약
전반적인 구조 분리(`editor.js`·`palette.js`·`ui.js`), 불변성, XSS 방어(`innerHTML` 미사용), localStorage 검증은 탄탄하다. 다만 포인터 캡처 실패 시 획 상태 꼬임, `Ctrl/Cmd+S` 키 반복 시 중복 저장, 375px 폭 도구 버튼 오버플로 및 스크롤바 환경 터치 영역 미달, DPR 변화 미반영 등 실사용에서 드러나는 추가 문제 10건을 발견했다. 심각한 보안 취약점은 없으며 대부분 중간·낮음 수준의 상태 처리·레이아웃·접근성 보완 사항이다.

## 추가 발견 문제

### 1. [중간] `setPointerCapture` 실패 시 획(stroke)이 끝나지 않아 호버만으로 그려지고 히스토리가 유실됨
- 위치: `apps/pixel-editor/ui.js:407-415`, `apps/pixel-editor/ui.js:457-484`, `apps/pixel-editor/ui.js:668-670`
- 문제: `onPointerDown`은 `setPointerCapture` 실패를 `try/catch`로 감싸고 그리기를 계속한다(`ui.js:457-462`). 그러나 `pointerup`/`pointercancel` 리스너가 `board`에만 등록되어 있어(`ui.js:668-670`), 캡처가 실패한 상태로 캔버스 밖으로 나가 버튼을 떼면 `commitStroke()`가 호출되지 않고 `state.stroke`가 유지된다. 이후 버튼을 누르지 않고 마우스를 캔버스 위로 다시 움직이면 `onPointerMove`가 `e.buttons === 0`을 검사하지 않고 `e.pointerId === s.pointerId`(마우스는 항상 `1`)만 확인하므로 호버만으로 그림이 그려진다. 이어 다시 클릭하면 `beginStroke()`가 기존 `state.stroke`를 `commitStroke()` 없이 덮어써(`ui.js:408`) 이전 획의 되돌리기 히스토리와 자동 저장이 유실된다.
- 수정 제안: `onPointerDown`에서 새 동작(`fillAt`/`pickAt`/`beginStroke`) 전에 `if (state.stroke) commitStroke();`를 호출한다. `onPointerMove`에서는 `if (e.buttons === 0) { commitStroke(); return; }`로 이미 떼어진 포인터를 정리한다. 또한 `setPointerCapture` `catch` 블록에서 `window`에 `{ once: true }` `pointerup`·`pointercancel` 리스너를 등록해 캔버스 밖에서 떼어도 획이 확정되게 한다.

### 2. [중간] `Ctrl/Cmd+S` 키 반복(`e.repeat`) 및 `Shift` 조합 미차단으로 중복 PNG 저장 발생
- 위치: `apps/pixel-editor/ui.js:631-635`
- 문제: 글자 단축키(`ui.js:649`)와 캔버스 `Space`/`Enter`(`ui.js:536`)에는 `e.repeat` 가드가 있지만, `Ctrl/Cmd+S` 분기(`if (mod && e.code === 'KeyS')`)에는 `e.repeat` 검사가 없다. `Ctrl+S` 또는 `Cmd+S`를 0.5초 이상 누르고 있으면 키 반복으로 `savePng()`가 연속 호출되어 PNG 다운로드와 Blob URL이 여러 번 생성된다. 또한 `!e.shiftKey` 확인이 없어 `Ctrl/Cmd+Shift+S` 입력도 PNG 저장으로 가로챈다.
- 수정 제안: `if (mod && !e.shiftKey && e.code === 'KeyS') { e.preventDefault(); if (!e.repeat) savePng(); return; }`로 수정한다.

### 3. [중간] 375px 모바일 폭에서 `스포이드` 버튼 내부 오버플로 및 스크롤바 존재 시 44px 터치 영역 미달
- 위치: `apps/pixel-editor/style.css:91`, `apps/pixel-editor/style.css:227-241`, `apps/pixel-editor/style.css:338-347`, `apps/pixel-editor/style.css:432-441`
- 문제: `body` 좌우 패딩 `16px`과 `.tool-bar` 4열(`gap: 6px`) 기준, `375px` 폭에서 각 `.tool-btn` 폭은 `(375 - 16 - 18) / 4 = 85.25px`다. 그러나 `.tool-btn svg { display: none; }`은 `@media (max-width: 374px)`에서만 적용되므로, 명세의 기준 폭인 `375px`에서는 `20px` SVG + `6px` gap + 좌우 패딩 `8px` + 테두리 `2px` + `white-space: nowrap`인 `"스포이드"`(14px × 4자 ≈ 52~56px, 선택 시 bold로 더 넓어짐)가 합계 약 88~94px가 되어 `85.25px` 버튼 테두리 밖으로 삐져나온다. 또한 CSS 미디어 쿼리는 스크롤바 폭을 포함해 평가되므로, `?embed=1` iframe처럼 세로 스크롤바(Windows/Linux 약 15px)가 생기는 `375px` 환경에서는 실제 내부 폭이 `344px`로 줄어 `.presets` 8열 각 `.swatch` 폭이 `43px`로 44px 기준에 미달하고 `.tool-btn`도 `81.5px`로 더 좁아진다.
- 수정 제안: `.panel--tools`와 `.panel--colors`에 `container-type: inline-size`를 적용하고 `@container (max-width: 352px)`로 팔레트 줄바꿈을 전환하면 스크롤바 유무와 관계없이 44px 이상을 보장할 수 있다. `.tool-btn`은 좁은 폭(예: `@container (max-width: 390px)`)에서 아이콘을 숨기거나 `flex-direction: column; gap: 2px; font-size: .75rem;`으로 세로 배치해 텍스트가 넘치지 않게 한다.

### 4. [중간] `URL.revokeObjectURL` 1초 지연이 짧아 모바일 브라우저에서 PNG 다운로드 실패 가능
- 위치: `apps/pixel-editor/ui.js:610-619`
- 문제: `savePng()`가 `a.click()` 직후 `setTimeout(() => URL.revokeObjectURL(url), 1000);`으로 1초 만에 Blob URL을 해제한다. iOS Safari 등 모바일 브라우저는 `<a download>` 클릭 시 다운로드 확인 시트를 먼저 띄우고 사용자가 확인을 탭한 뒤 Blob을 읽는데, 확인까지 1초를 넘기면 URL이 이미 해제되어 다운로드가 실패할 수 있다.
- 수정 제안: 해제 지연 시간을 `30000`~`60000`ms(30~60초)로 늘린다.

### 5. [중간] 브라우저 줌 또는 모니터 이동으로 `devicePixelRatio` 변경 시 캔버스 해상도가 갱신되지 않음
- 위치: `apps/pixel-editor/ui.js:178-186`, `apps/pixel-editor/ui.js:732-736`
- 문제: `window.addEventListener('resize', resizeCanvas)`가 `ResizeObserver` 미지원 분기(`else`)에만 들어 있다(`ui.js:732-736`). 데스크톱(`≥760px`)에서 `.board`의 CSS 크기는 `512px`로 고정되므로, 사용자가 브라우저 확대/축소(`Ctrl/Cmd +`/`-`)를 하거나 1×↔2× 모니터로 창을 옮겨 `devicePixelRatio`가 바뀌어도 `ResizeObserver`는 호출되지 않는다. 결과적으로 `spec.md` 2절("내부 해상도 = 표시 크기 × `devicePixelRatio`")과 달리 확대 상태에서 캔버스가 저해상도로 흐리게 그려진다.
- 수정 제안: `window.addEventListener('resize', resizeCanvas)`를 `if/else` 밖으로 꺼내 항상 등록하고, `matchMedia(\`(resolution: ${window.devicePixelRatio}dppx)\`)`의 `change` 이벤트로 모니터 간 이동 시 DPR 변경도 감지해 `resizeCanvas()`를 재호출한다.

### 6. [중간] 우클릭 드래그 지우기 중 호버 미리보기가 현재 색(반투명)으로 덮여 그려짐
- 위치: `apps/pixel-editor/ui.js:234-247`, `apps/pixel-editor/ui.js:447`, `apps/pixel-editor/ui.js:467-474`
- 문제: 연필이나 채우기 도구가 선택된 상태에서 마우스 오른쪽 버튼으로 드래그하면 지우개로 동작해 칸을 `null`(투명)로 바꾼다(`ui.js:447`). 그러나 `onPointerMove`의 호버 미리보기 판별은 `const erase = state.tool === 'eraser' || state.tool === 'picker';`(`ui.js:468`)만 확인해 `false`가 된다. 그 결과 `render()`가 방금 지운 투명 칸 위에 현재 색을 `globalAlpha = 0.5`로 덮어 그려, 커서를 다른 칸으로 옮기기 전까지 칸이 지워졌는지 시각적으로 구분하기 어렵다. 우클릭 `pointerdown` 직후에도 기존 `state.hover.erase`가 갱신되지 않는다.
- 수정 제안: `onPointerMove`에서 `const erase = state.stroke ? state.stroke.color === null : (state.tool === 'eraser' || state.tool === 'picker');`로 계산하고, `onPointerDown` 시작 시와 `commitStroke()` 종료 시에도 `state.hover`의 `erase` 값을 동기화한다.

### 7. [낮음] 부모 블로그나 다른 탭에서 `theme` 변경 시 실시간 동기화가 되지 않음
- 위치: `apps/pixel-editor/ui.js:718-725`
- 문제: `spec.md`에 따라 `theme` localStorage 키를 블로그와 공유하며 `?embed=1` iframe으로 삽입되지만, `ui.js`는 `window`의 `storage` 이벤트를 구독하지 않는다. 사용자가 블로그의 테마 버튼을 눌러 `theme` 값을 바꿔도 이미 로드된 임베드 iframe(또는 다른 탭)은 새로고침 전까지 이전 테마와 이전 캔버스 체커·격자선 색으로 남아 있다.
- 수정 제안: `window.addEventListener('storage', (e) => { ... })`를 추가해 `e.key === THEME_KEY`가 바뀌면 `e.newValue`가 `'light'`/`'dark'`일 때 `data-theme`을 설정(그 외에는 속성 제거)하고 `onThemeChanged()`를 호출한다.

### 8. [낮음] 키보드 커서 표시 상태에서 픽셀 변화 없는 클릭 시 커서 테두리가 화면에 남음
- 위치: `apps/pixel-editor/ui.js:445-462`
- 문제: 키보드로 `#board`에 포커스해 커서가 보이는 상태(`state.cursorVisible = true`)에서 마우스로 캔버스를 클릭하면 `ui.js:445`가 `state.cursorVisible = false`로 바꾸지만 `requestRender()`를 호출하지 않는다. 클릭한 동작이 픽셀 변화를 만들지 않는 경우(예: 이미 같은 색인 칸 클릭, 지우개로 투명 칸 클릭, 채우기로 같은 색 클릭, 스포이드로 투명 칸 클릭)에는 후속 렌더도 일어나지 않아 키보드 커서 사각형이 캔버스에 그대로 남는다.
- 수정 제안: `ui.js:445`를 `if (state.cursorVisible) { state.cursorVisible = false; requestRender(); }`로 수정한다.

### 9. [낮음] 키보드·스크린리더 상태 안내 누락(캔버스 포커스 좌표, 자동 도구 전환, 무변화 입력)
- 위치: `apps/pixel-editor/ui.js:344-347`, `apps/pixel-editor/ui.js:513`, `apps/pixel-editor/ui.js:674-685`
- 문제:
  1. `Tab`으로 `#board`에 진입하면 시각적으로는 커서 사각형을 표시하지만(`ui.js:681-684`) `announceCursor()`를 호출하지 않아 스크린리더 사용자가 방향키를 누르기 전까지 현재 커서 위치를 알 수 없다.
  2. 지우개·스포이드 상태에서 색을 선택하면 `setTool('pencil', { silent: true })`로 연필로 전환하지만(`ui.js:344`), `announce`는 현재 색만 알려 도구 전환 사실이 전달되지 않는다.
  3. 캔버스에서 `Space`/`Enter`를 눌렀을 때 채우기는 같은 색이면 `'이미 같은 색입니다'`를 알리지만, 연필(같은 색)·지우개(이미 투명)는 `if (!r.changed) return;`으로 침묵한다(`ui.js:513`).
- 수정 제안: `#board` 키보드 포커스 시 커서 좌표를 안내하고, `setColor`에서 도구 전환이 일어났을 때 알림 문구에 `'연필 도구로 전환'`을 덧붙이며, `applyAtCursor`의 무변화 분기에도 간단한 상태 안내를 추가한다.

### 10. [낮음] `validatePixels`가 희소 배열(sparse array)을 유효한 배열로 통과시킴
- 위치: `apps/pixel-editor/editor.js:125-128`
- 문제: `validatePixels`가 `arr.every((v) => v === null || isValidColor(v))`를 사용한다. `Array.prototype.every`는 희소 배열의 빈 슬롯(hole)을 건너뛰므로 `validatePixels(new Array(256))`처럼 원소가 비어 있는 배열을 넘겨도 `true`를 반환한다. `JSON.parse` 출력에서는 발생하지 않지만 `editor.js`는 외부에서 직접 import해 쓰는 순수 검증 함수다.
- 수정 제안: `for (let i = 0; i < arr.length; i += 1)` 루프로 `const v = arr[i]; if (v !== null && !isValidColor(v)) return false;`를 검사해 빈 슬롯(`undefined`)을 명시적으로 거부한다.

## review.md 평가에 대한 의견
- **포인터 캡처 실패 처리 "통과" 판정 보완 필요 (`review.md:63`)**: `setPointerCapture` 호출을 `try/catch`로 감싼 것만 보고 통과로 평가했으나, 실제로 캡처가 실패해 캔버스 밖에서 포인터가 해제되면 `state.stroke`가 풀리지 않고 호버 드로잉·히스토리 유실이 발생한다(위 1번).
- **`Ctrl/Cmd+S` 수정 검증 보완 필요 (`review.md:67-69`)**: 입력 필드 포커스 시 브라우저 저장이 뜨는 문제는 잘 수정했으나, 해당 분기에 `e.repeat` 및 `!e.shiftKey` 체크가 빠져 있어 키를 길게 누를 때 중복 다운로드 문제가 남아 있다(위 2번).
- **375px 레이아웃·44px 터치 영역 "통과" 판정 보완 필요 (`review.md:47-48`)**: 오버레이 스크롤바(0px) 기준의 페이지 `scrollWidth`와 요소 박스 크기만 확인했다. `375px`에서 `스포이드` 버튼 내부 콘텐츠가 버튼 폭(`85.25px`)을 넘고, 스크롤바가 노출되는 환경(특히 높이 초과로 스크롤이 생기는 `?embed=1` iframe)에서는 8열 팔레트 견본이 44px 미만(`43px`)으로 줄어든다(위 3번).
- **테마 공유 확인 범위 보완 필요 (`review.md:50`)**: 앱 내부 토글만 확인했으며, `theme` 키를 공유하는 부모 블로그에서 테마를 전환했을 때 `storage` 이벤트로 동기화되지 않는 점은 누락되었다(위 7번).

---

## Claude 반영 결과 (2026-12-01)
코드 대조와 브라우저 확인(375px 실측, 합성 포인터 이벤트로 획 처리·우클릭 지우기 미리보기, Ctrl/Cmd+S 키 반복)을 거쳐 정리했다.

| # | 판단 | 조치 |
|---|---|---|
| 1 | 타당 | 새 포인터 입력 전에 남은 획 확정, 마우스 `buttons === 0`이면 획 종료 |
| 2 | 타당 | `e.repeat`이면 저장하지 않음 (Shift 조합은 브라우저 기본 단축키와 겹치지 않아 그대로 둠) |
| 3 | 재현 안 됨 | 375px에서 `스포이드` 버튼 내용이 선택(굵게) 상태에서도 버튼 안에 들어감, 팔레트 견본 45px. 15px 스크롤바 환경은 가정에 기반해 보류 |
| 4 | 타당 | Blob URL 해제를 60초 뒤로 |
| 5 | 타당 | `resize`를 항상 등록하고 `matchMedia(resolution)`으로 DPR 변화 감지 |
| 6 | 타당 | 획 진행 중에는 획 색이 투명이면 지우개 미리보기 |
| 7 | 타당 | `storage` 이벤트로 블로그·다른 탭의 테마 변경 반영 |
| 8 | 타당 | 키보드 커서 숨길 때 다시 그림 |
| 9 | 타당 | 캔버스 키보드 포커스 시 좌표 안내, 도구 자동 전환 안내, 무변화 입력 시 좌표 안내 |
| 10 | 반영 안 함 | `validatePixels`는 `JSON.parse` 결과에만 쓰이고, JSON은 빈 슬롯을 만들 수 없음 |

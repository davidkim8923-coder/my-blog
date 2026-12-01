// 숫자 포개기 — 화면, 입력(키보드·스와이프), 저장, 스크린리더 안내, 테마 토글

import { SIZE, TARGET, createGame, move, continueGame, fromSaved, toSaved, maxTile } from './game.js';

const STORAGE = {
  theme: 'theme',
  best: 'pogae:best',
  state: 'pogae:state',
};

const DIR_NAMES = { up: '위쪽', down: '아래쪽', left: '왼쪽', right: '오른쪽' };
const KEY_DIRS = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
};
const SLIDE_MS = 110;
const ANIMATION_MS = SLIDE_MS + 170;

const root = document.documentElement;
const el = {
  board: document.querySelector('.board'),
  grid: document.querySelector('.board__grid'),
  cells: document.querySelector('.board__cells'),
  tiles: document.querySelector('.board__tiles'),
  overlay: document.querySelector('.overlay'),
  overlayTitle: document.querySelector('.overlay__title'),
  overlayText: document.querySelector('.overlay__text'),
  overlayActions: document.querySelector('.overlay__actions'),
  score: document.querySelector('[data-score="score"]'),
  best: document.querySelector('[data-score="best"]'),
  moves: document.querySelector('[data-score="moves"]'),
  newGame: document.querySelector('[data-action="new"]'),
  undo: document.querySelector('[data-action="undo"]'),
  status: document.querySelector('[data-status]'),
  themeToggle: document.querySelector('.theme-toggle'),
};

/* --------------------------------------------------------------------------
   상태
   -------------------------------------------------------------------------- */

let current = null;
let previous = null;
let best = 0;

const tileEls = new Map(); // id → element
let dying = [];
let animating = false;
let animationTimer = 0;

/* --------------------------------------------------------------------------
   저장 (모든 접근은 실패해도 게임이 동작하도록)
   -------------------------------------------------------------------------- */

function storageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // 저장할 수 없어도 계속 진행
  }
}

function storageRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // 무시
  }
}

function loadBest() {
  const raw = storageGet(STORAGE.best) ?? '';
  if (!/^\d+$/.test(raw)) return 0;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : 0;
}

function loadState() {
  const raw = storageGet(STORAGE.state);
  if (!raw) return null;
  try {
    return fromSaved(JSON.parse(raw));
  } catch {
    return null;
  }
}

function save() {
  // 다른 탭(블로그 iframe과 새 창 등)이 더 높은 기록을 저장했을 수 있으니 합친다
  best = Math.max(best, loadBest(), current.score);
  storageSet(STORAGE.best, String(best));
  if (current.over) storageRemove(STORAGE.state);
  else storageSet(STORAGE.state, JSON.stringify(toSaved(current)));
}

/* --------------------------------------------------------------------------
   렌더링
   -------------------------------------------------------------------------- */

function buildCells() {
  for (let i = 0; i < SIZE * SIZE; i += 1) {
    const cell = document.createElement('div');
    cell.className = 'board__cell';
    el.cells.append(cell);
  }
}

function levelOf(value) {
  return Math.min(11, Math.max(1, Math.round(Math.log2(value))));
}

function paintTile(node, tile) {
  node.style.setProperty('--x', String(tile.col));
  node.style.setProperty('--y', String(tile.row));
  node.textContent = String(tile.value);
  node.dataset.digits = String(Math.min(6, String(tile.value).length));
  node.className = `tile tile--lv-${levelOf(tile.value)}`;
}

function createTileEl(tile) {
  const node = document.createElement('div');
  paintTile(node, tile);
  el.tiles.append(node);
  tileEls.set(tile.id, node);
  return node;
}

/** 진행 중인 애니메이션을 끝 상태로 건너뛴다 */
function finishAnimations() {
  clearTimeout(animationTimer);
  for (const node of dying) node.remove();
  dying = [];
  if (!animating) return;
  animating = false;
  el.tiles.classList.add('is-snapping');
  for (const node of tileEls.values()) node.classList.remove('tile--new', 'tile--merged');
  void el.tiles.offsetWidth; // 강제 리플로로 전환 없이 끝 위치에 배치
  el.tiles.classList.remove('is-snapping');
}

/** 판을 새로 그린다(새 게임·되돌리기·불러오기). 이동 애니메이션 없음 */
function renderFresh() {
  finishAnimations();
  el.tiles.replaceChildren();
  tileEls.clear();
  for (const tile of current.tiles) {
    const node = createTileEl(tile);
    if (tile.isNew) node.classList.add('tile--new');
  }
  renderInfo();
}

/** 이동 결과를 그린다. 같은 id의 타일은 재사용해 미끄러지게 한다 */
function renderMove() {
  finishAnimations();
  const keep = new Set();

  for (const tile of current.tiles) {
    keep.add(tile.id);
    let node = tileEls.get(tile.id);
    if (node) paintTile(node, tile);
    else node = createTileEl(tile);

    if (tile.isNew) node.classList.add('tile--new');
    if (tile.mergedFrom) {
      node.classList.add('tile--merged');
      for (const goneId of tile.mergedFrom) {
        const gone = tileEls.get(goneId);
        if (!gone) continue;
        gone.style.setProperty('--x', String(tile.col));
        gone.style.setProperty('--y', String(tile.row));
        gone.classList.add('tile--gone');
        tileEls.delete(goneId);
        dying.push(gone);
      }
    }
  }

  for (const [id, node] of tileEls) {
    if (!keep.has(id)) {
      node.remove();
      tileEls.delete(id);
    }
  }

  animating = true;
  animationTimer = setTimeout(() => {
    for (const node of dying) node.remove();
    dying = [];
    animating = false;
    for (const node of tileEls.values()) node.classList.remove('tile--new', 'tile--merged');
  }, ANIMATION_MS);

  renderInfo();
}

function boardLabel() {
  const rows = [];
  for (let r = 0; r < SIZE; r += 1) {
    const values = [];
    for (let c = 0; c < SIZE; c += 1) {
      const v = current.grid[r * SIZE + c];
      values.push(v ? String(v) : '빈칸');
    }
    rows.push(`${r + 1}행: ${values.join(', ')}`);
  }
  return `게임 판. ${rows.join('. ')}.`;
}

function renderInfo() {
  el.score.textContent = String(current.score);
  el.best.textContent = String(Math.max(best, current.score));
  el.moves.textContent = String(current.moves);
  el.undo.disabled = previous === null;
  el.grid.setAttribute('aria-label', boardLabel());
  renderOverlay();
}

function overlayVisible() {
  return !el.overlay.hidden;
}

function makeButton(label, onClick, primary) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = primary ? 'btn btn--primary' : 'btn';
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}

function renderOverlay() {
  let kind = null;
  if (current.over) kind = 'over';
  else if (current.won && !current.keepPlaying) kind = 'won';

  if (kind === el.overlay.dataset.kind) return;
  const hadFocus = el.overlay.contains(document.activeElement);

  if (!kind) {
    el.overlay.hidden = true;
    el.grid.inert = false;
    delete el.overlay.dataset.kind;
    el.overlayActions.replaceChildren();
    if (hadFocus) el.grid.focus();
    return;
  }

  el.overlay.dataset.kind = kind;
  if (kind === 'won') {
    el.overlayTitle.textContent = '목표 도달!';
    el.overlayText.textContent = `${TARGET} 타일을 만들었어요.`;
    el.overlayActions.replaceChildren(
      makeButton('계속하기', keepGoing, true),
      makeButton('새 게임', newGame, false),
    );
  } else {
    el.overlayTitle.textContent = '게임 오버';
    el.overlayText.textContent = `최종 점수 ${current.score}`;
    el.overlayActions.replaceChildren(makeButton('다시하기', newGame, true));
  }
  el.overlay.hidden = false;
  // 오버레이에 가려진 판에는 Tab으로 들어가지 않게 한다
  el.grid.inert = true;
  el.overlayActions.querySelector('button').focus({ preventScroll: true });
}

/* --------------------------------------------------------------------------
   스크린리더 안내
   -------------------------------------------------------------------------- */

function announce(message) {
  el.status.textContent = '';
  requestAnimationFrame(() => {
    el.status.textContent = message;
  });
}

/* --------------------------------------------------------------------------
   동작
   -------------------------------------------------------------------------- */

function doMove(dir) {
  if (overlayVisible()) return;
  const result = move(current, dir);
  if (!result.moved) {
    announce(`${DIR_NAMES[dir]}으로는 움직일 수 없습니다.`);
    return;
  }

  const wasWon = current.won;
  previous = current;
  current = result.state;
  save();
  renderMove();

  let message = `${DIR_NAMES[dir]} 이동. `;
  if (result.gained > 0) message += `합쳐서 +${result.gained}점, `;
  message += `점수 ${current.score}. 가장 큰 타일 ${maxTile(current.grid)}.`;
  if (current.won && !wasWon) message += ` 목표 도달! ${TARGET} 타일을 만들었습니다.`;
  if (current.over) message += ` 게임 오버. 더 이상 움직일 수 없습니다. 최종 점수 ${current.score}.`;
  announce(message);
}

function newGame() {
  current = createGame();
  previous = null;
  save();
  renderFresh();
  announce('새 게임을 시작했습니다.');
  if (document.activeElement === document.body || !document.activeElement) el.grid.focus();
}

function undo() {
  if (!previous) return;
  current = previous;
  previous = null;
  save();
  renderFresh();
  announce(`한 수 되돌렸습니다. 점수 ${current.score}.`);
}

function keepGoing() {
  current = continueGame(current);
  save();
  renderInfo();
  el.grid.focus();
  announce('계속 진행합니다.');
}

/* --------------------------------------------------------------------------
   입력: 키보드
   -------------------------------------------------------------------------- */

function isTypingTarget(target) {
  return target instanceof HTMLElement && Boolean(target.closest('button, input, textarea, select, [contenteditable]'));
}

function onKeyDown(event) {
  if (event.isComposing) return;
  let key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  // 한글 입력 상태에서는 event.key가 'ㅈ' 같은 자모로 오므로 물리 키(event.code)로 대신 판단한다
  if (key.length === 1 && !/^[\x20-\x7e]$/.test(key) && /^Key[A-Z]$/.test(event.code)) {
    key = event.code.slice(3).toLowerCase();
  }

  // 되돌리기: Ctrl/Cmd+Z
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && key === 'z') {
    event.preventDefault();
    undo();
    return;
  }
  if (event.altKey || event.ctrlKey || event.metaKey) return;

  const dir = KEY_DIRS[key];
  if (dir) {
    // WASD는 입력 필드에서는 글자 입력이므로 건드리지 않는다
    if (key.length === 1 && event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return;
    event.preventDefault();
    doMove(dir);
    return;
  }

  if (isTypingTarget(event.target)) return;
  if (key === 'n') {
    event.preventDefault();
    newGame();
  } else if (key === 'u') {
    event.preventDefault();
    undo();
  }
}

/* --------------------------------------------------------------------------
   입력: 스와이프 (Pointer Events)
   -------------------------------------------------------------------------- */

let gesture = null;

function onPointerDown(event) {
  if (!event.isPrimary) {
    // 두 번째 손가락이 닿으면 핀치 등으로 보고 진행 중인 스와이프를 취소한다
    gesture = null;
    return;
  }
  if (overlayVisible()) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (event.target instanceof HTMLElement && event.target.closest('button')) return;
  gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, t: performance.now() };
  try {
    el.board.setPointerCapture(event.pointerId);
  } catch {
    // 캡처 실패해도 pointerup은 대부분 판에서 받는다
  }
}

function onPointerUp(event) {
  if (!gesture || event.pointerId !== gesture.id) return;
  const g = gesture;
  gesture = null;
  if (performance.now() - g.t > 1000) return;

  const dx = event.clientX - g.x;
  const dy = event.clientY - g.y;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const major = Math.max(ax, ay);
  const minor = Math.min(ax, ay);
  const threshold = Math.max(24, el.board.getBoundingClientRect().width * 0.06);

  if (major < threshold) return;
  if (minor > 0 && major / minor < 1.5) return;

  const dir = ax > ay ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
  doMove(dir);
}

function onPointerCancel(event) {
  if (gesture && event.pointerId === gesture.id) gesture = null;
}

/* --------------------------------------------------------------------------
   테마 토글 (블로그와 같은 'theme' 키 공유)
   -------------------------------------------------------------------------- */

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

function currentTheme() {
  const manual = root.getAttribute('data-theme');
  if (manual === 'light' || manual === 'dark') return manual;
  return systemDark.matches ? 'dark' : 'light';
}

function syncThemeButton() {
  const theme = currentTheme();
  el.themeToggle.dataset.current = theme;
  el.themeToggle.setAttribute('aria-label', theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환');
}

function initTheme() {
  syncThemeButton();
  el.themeToggle.addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    storageSet(STORAGE.theme, next);
    syncThemeButton();
  });
  systemDark.addEventListener('change', syncThemeButton);
  // 블로그(부모 페이지)나 다른 탭에서 테마를 바꾸면 따라간다.
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE.best || event.key === null) {
      best = Math.max(best, loadBest());
      el.best.textContent = String(Math.max(best, current.score));
    }
    if (event.key !== STORAGE.theme) return;
    if (event.newValue === 'light' || event.newValue === 'dark') root.setAttribute('data-theme', event.newValue);
    else root.removeAttribute('data-theme');
    syncThemeButton();
  });
}

/* --------------------------------------------------------------------------
   시작
   -------------------------------------------------------------------------- */

function init() {
  if (new URLSearchParams(location.search).get('embed') === '1') root.classList.add('is-embed');

  initTheme();
  buildCells();
  best = loadBest();

  const restored = loadState();
  if (restored) {
    current = restored;
    if (restored.score > best) {
      best = restored.score;
      storageSet(STORAGE.best, String(best));
    }
    renderFresh();
  } else {
    current = createGame();
    save();
    renderFresh();
  }

  el.newGame.addEventListener('click', newGame);
  el.undo.addEventListener('click', undo);
  document.addEventListener('keydown', onKeyDown);
  el.board.addEventListener('pointerdown', onPointerDown);
  el.board.addEventListener('pointerup', onPointerUp);
  el.board.addEventListener('pointercancel', onPointerCancel);
  el.board.addEventListener('lostpointercapture', onPointerCancel);
}

init();

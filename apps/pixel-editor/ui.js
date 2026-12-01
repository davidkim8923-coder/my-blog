// 도트 공방 — DOM·캔버스 렌더, 입력 처리, PNG 저장, 자동 저장, 테마 토글.
import {
  SIZE, createPixels, setPixel, linePoints, floodFill,
  createHistory, pushStep, undo, redo, canUndo, canRedo,
  isValidColor, validatePixels, countFilled, formatFileName,
} from './editor.js';
import { PRESETS, RECENT_MAX, pushRecent, presetName } from './palette.js';

const PIXELS_KEY = 'dotbang:pixels';
const PREFS_KEY = 'dotbang:prefs';
const THEME_KEY = 'theme';
const TOOLS = ['pencil', 'eraser', 'fill', 'picker'];
const SCALES = [1, 4, 8, 16, 32];
const DEFAULT_COLOR = '#2f6fdb';
const TOOL_NAMES = { pencil: '연필', eraser: '지우개', fill: '채우기', picker: '스포이드' };
const SAVE_DELAY = 300;

// 앱 상태(모듈 스코프 객체 1개).
const state = {
  pixels: createPixels(),
  tool: 'pencil',
  prevTool: 'pencil', // 스포이드 사용 후 돌아갈 그리기 도구(연필/채우기)
  color: DEFAULT_COLOR,
  grid: true,
  recent: [],
  scale: 16,
  history: createHistory(),
  stroke: null, // { pointerId, color, last: {x,y}, changes: Map }
  hover: null, // 마우스 오버 칸 {x,y, erase}
  cursor: { x: 0, y: 0 },
  cursorVisible: false,
  theme: {},
  renderQueued: false,
  saveTimer: 0,
  announceTimer: 0,
};

const $ = (id) => document.getElementById(id);
const els = {
  board: $('board'),
  status: $('status'),
  undoBtn: $('undo-btn'),
  redoBtn: $('redo-btn'),
  gridBtn: $('grid-btn'),
  clearBtn: $('clear-btn'),
  themeBtn: $('theme-toggle'),
  presets: $('presets'),
  recentList: $('recent-list'),
  recentEmpty: $('recent-empty'),
  currentSwatch: $('current-swatch'),
  currentHex: $('current-hex'),
  customColor: $('custom-color'),
  scaleSelect: $('scale-select'),
  saveBtn: $('save-btn'),
  toolBtns: Array.from(document.querySelectorAll('[data-tool]')),
};
const ctx = els.board.getContext('2d');

/* 저장소 ---------------------------------------------------------------- */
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
    // 저장소를 쓸 수 없어도 앱은 계속 동작한다.
  }
}

function parseJSON(text) {
  if (typeof text !== 'string') return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function loadSaved() {
  const pixels = parseJSON(storageGet(PIXELS_KEY));
  if (validatePixels(pixels)) state.pixels = pixels.map((v) => (v === null ? null : v.toLowerCase()));

  const prefs = parseJSON(storageGet(PREFS_KEY));
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) return;
  if (isValidColor(prefs.color)) state.color = prefs.color.toLowerCase();
  if (TOOLS.includes(prefs.tool)) state.tool = prefs.tool;
  if (prefs.tool === 'fill') state.prevTool = 'fill';
  if (typeof prefs.grid === 'boolean') state.grid = prefs.grid;
  if (SCALES.includes(prefs.scale)) state.scale = prefs.scale;
  if (Array.isArray(prefs.recent)) {
    let recent = [];
    for (const c of prefs.recent.filter(isValidColor).reverse()) recent = pushRecent(recent, c);
    state.recent = recent.slice(0, RECENT_MAX);
  }
}

function saveNow() {
  clearTimeout(state.saveTimer);
  state.saveTimer = 0;
  storageSet(PIXELS_KEY, JSON.stringify(state.pixels));
  storageSet(PREFS_KEY, JSON.stringify({
    color: state.color,
    tool: state.tool,
    grid: state.grid,
    recent: state.recent,
    scale: state.scale,
  }));
}

function scheduleSave() {
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(saveNow, SAVE_DELAY);
}

/* 알림 ------------------------------------------------------------------ */
function announce(message) {
  clearTimeout(state.announceTimer);
  els.status.textContent = '';
  // 같은 문장도 다시 읽히도록 비웠다가 채운다.
  state.announceTimer = setTimeout(() => {
    els.status.textContent = message;
  }, 30);
}

function colorLabel(color) {
  const name = presetName(color);
  return name ? `${name} ${color}` : color;
}

/* 테마 ------------------------------------------------------------------ */
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function effectiveTheme() {
  const set = document.documentElement.getAttribute('data-theme');
  if (set === 'light' || set === 'dark') return set;
  return darkQuery.matches ? 'dark' : 'light';
}

function readThemeColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name) => cs.getPropertyValue(name).trim();
  state.theme = {
    checkerA: v('--checker-a'),
    checkerB: v('--checker-b'),
    gridLine: v('--grid-line'),
    ring: v('--swatch-ring'),
    focus: v('--focus'),
  };
}

function updateThemeButton() {
  const next = effectiveTheme() === 'dark' ? '라이트' : '다크';
  els.themeBtn.setAttribute('aria-label', `${next} 모드로 전환`);
}

function onThemeChanged() {
  readThemeColors();
  updateThemeButton();
  requestRender();
}

/* 렌더 ------------------------------------------------------------------ */
function requestRender() {
  if (state.renderQueued) return;
  state.renderQueued = true;
  requestAnimationFrame(() => {
    state.renderQueued = false;
    render();
  });
}

function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  const size = Math.max(SIZE, Math.round(els.board.clientWidth * dpr));
  if (els.board.width !== size || els.board.height !== size) {
    els.board.width = size;
    els.board.height = size;
  }
  render();
}

function render() {
  const w = els.board.width;
  const dpr = window.devicePixelRatio || 1;
  const edge = (k) => Math.round((k * w) / SIZE);
  const t = state.theme;
  ctx.clearRect(0, 0, w, w);

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const x0 = edge(x);
      const y0 = edge(y);
      const cw = edge(x + 1) - x0;
      const ch = edge(y + 1) - y0;
      const color = state.pixels[y * SIZE + x];
      if (color) {
        ctx.fillStyle = color;
        ctx.fillRect(x0, y0, cw, ch);
      } else {
        // 투명 칸: 칸마다 2×2 체커보드
        const hw = Math.round(cw / 2);
        const hh = Math.round(ch / 2);
        ctx.fillStyle = t.checkerA;
        ctx.fillRect(x0, y0, cw, ch);
        ctx.fillStyle = t.checkerB;
        ctx.fillRect(x0 + hw, y0, cw - hw, hh);
        ctx.fillRect(x0, y0 + hh, hw, ch - hh);
      }
    }
  }

  if (state.grid) {
    const lw = Math.max(1, Math.round(dpr));
    ctx.fillStyle = t.gridLine;
    for (let k = 1; k < SIZE; k += 1) {
      const p = edge(k) - Math.floor(lw / 2);
      ctx.fillRect(p, 0, lw, w);
      ctx.fillRect(0, p, w, lw);
    }
  }

  const cellRect = (cx, cy) => {
    const x0 = edge(cx);
    const y0 = edge(cy);
    return [x0, y0, edge(cx + 1) - x0, edge(cy + 1) - y0];
  };

  if (state.hover) {
    const [x0, y0, cw, ch] = cellRect(state.hover.x, state.hover.y);
    if (state.hover.erase) {
      const lw = Math.max(1, Math.round(2 * dpr));
      ctx.strokeStyle = t.ring;
      ctx.lineWidth = lw;
      ctx.strokeRect(x0 + lw / 2, y0 + lw / 2, cw - lw, ch - lw);
    } else {
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = state.color;
      ctx.fillRect(x0, y0, cw, ch);
      ctx.globalAlpha = 1;
    }
  }

  if (state.cursorVisible) {
    const [x0, y0, cw, ch] = cellRect(state.cursor.x, state.cursor.y);
    const lw = Math.max(2, Math.round(3 * dpr));
    ctx.strokeStyle = t.focus;
    ctx.lineWidth = lw;
    ctx.strokeRect(x0 + lw / 2, y0 + lw / 2, cw - lw, ch - lw);
    const inner = Math.max(1, Math.round(dpr));
    ctx.strokeStyle = t.ring;
    ctx.lineWidth = inner;
    ctx.strokeRect(x0 + lw + inner / 2, y0 + lw + inner / 2, cw - 2 * lw - inner, ch - 2 * lw - inner);
  }
}

/* UI 갱신 --------------------------------------------------------------- */
function updateHistoryButtons() {
  els.undoBtn.disabled = !canUndo(state.history);
  els.redoBtn.disabled = !canRedo(state.history);
}

function updateBoardLabel() {
  els.board.setAttribute('aria-label', `16×16 픽셀 그림, 칠한 칸 ${countFilled(state.pixels)}개`);
}

function updateToolButtons() {
  for (const btn of els.toolBtns) {
    btn.setAttribute('aria-pressed', String(btn.dataset.tool === state.tool));
  }
}

function updateGridButton() {
  els.gridBtn.setAttribute('aria-pressed', String(state.grid));
}

function makeSwatch(color, label) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'swatch';
  btn.dataset.color = color;
  btn.setAttribute('aria-label', label);
  btn.setAttribute('aria-pressed', 'false');
  const chip = document.createElement('span');
  chip.className = 'swatch__chip';
  chip.setAttribute('aria-hidden', 'true');
  chip.style.setProperty('--swatch-color', color);
  btn.append(chip);
  return btn;
}

function renderPresets() {
  els.presets.replaceChildren(...PRESETS.map((p) => makeSwatch(p.value, `${p.name} ${p.value}`)));
}

function renderRecent() {
  els.recentList.replaceChildren(...state.recent.map((c) => makeSwatch(c, `최근 색 ${c}`)));
  els.recentEmpty.hidden = state.recent.length > 0;
  updateSwatchSelection();
}

function updateSwatchSelection() {
  for (const btn of document.querySelectorAll('.swatch')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.color === state.color));
  }
}

function updateCurrentColor() {
  els.currentSwatch.style.setProperty('--swatch-color', state.color);
  els.currentHex.textContent = state.color;
  if (els.customColor.value.toLowerCase() !== state.color) els.customColor.value = state.color;
  updateSwatchSelection();
}

function afterPixelsChanged() {
  updateHistoryButtons();
  updateBoardLabel();
  requestRender();
  scheduleSave();
}

/* 도구·색 --------------------------------------------------------------- */
function setTool(tool, { silent = false } = {}) {
  if (!TOOLS.includes(tool)) return;
  if (state.stroke) commitStroke();
  state.tool = tool;
  if (tool === 'pencil' || tool === 'fill') state.prevTool = tool;
  updateToolButtons();
  if (state.hover) state.hover.erase = tool === 'eraser' || tool === 'picker';
  requestRender();
  scheduleSave();
  if (!silent) announce(`${TOOL_NAMES[tool]} 도구`);
}

function setColor(color, { silent = false, switchTool = true } = {}) {
  if (!isValidColor(color)) return;
  state.color = color.toLowerCase();
  updateCurrentColor();
  const switched = switchTool && (state.tool === 'eraser' || state.tool === 'picker');
  if (switched) setTool('pencil', { silent: true });
  requestRender();
  scheduleSave();
  if (!silent) announce(`현재 색 ${colorLabel(state.color)}${switched ? ', 연필 도구로 전환' : ''}`);
}

function addRecent(color) {
  const next = pushRecent(state.recent, color);
  if (next.join() === state.recent.join()) return;
  state.recent = next;
  renderRecent();
}

function cyclePreset(dir) {
  const idx = PRESETS.findIndex((p) => p.value === state.color);
  let next;
  if (idx === -1) next = dir > 0 ? 0 : PRESETS.length - 1;
  else next = (idx + dir + PRESETS.length) % PRESETS.length;
  setColor(PRESETS[next].value);
}

/* 그리기 동작 ------------------------------------------------------------ */
function commitChanges(changes, paintColor) {
  if (changes.length === 0) return false;
  state.history = pushStep(state.history, changes);
  if (paintColor) addRecent(paintColor);
  afterPixelsChanged();
  return true;
}

function pickAt(x, y) {
  const c = state.pixels[y * SIZE + x];
  if (c === null) {
    announce('투명 칸입니다');
    return;
  }
  setColor(c, { silent: true, switchTool: false });
  setTool(state.prevTool, { silent: true });
  announce(`색을 집었습니다: ${colorLabel(c)}. ${TOOL_NAMES[state.tool]} 도구로 돌아갑니다`);
}

function fillAt(x, y) {
  const result = floodFill(state.pixels, x, y, state.color);
  if (result.changes.length === 0) return false;
  state.pixels = result.pixels;
  return commitChanges(result.changes, state.color);
}

function strokePaint(points) {
  const s = state.stroke;
  let changed = false;
  for (const p of points) {
    const r = setPixel(state.pixels, p.x, p.y, s.color);
    if (!r.changed) continue;
    state.pixels = r.pixels;
    changed = true;
    const prev = s.changes.get(r.changed.i);
    if (prev) prev.after = r.changed.after;
    else s.changes.set(r.changed.i, { ...r.changed });
  }
  if (changed) requestRender();
}

function beginStroke(pointerId, erase, cell) {
  state.stroke = {
    pointerId,
    color: erase ? null : state.color,
    last: cell,
    changes: new Map(),
  };
  strokePaint([cell]);
}

function commitStroke() {
  const s = state.stroke;
  if (!s) return;
  state.stroke = null;
  const changes = Array.from(s.changes.values()).filter((c) => c.before !== c.after);
  commitChanges(changes, s.color);
  updateBoardLabel();
}

/* 포인터 입력 ------------------------------------------------------------ */
function cellFromEvent(e) {
  const rect = els.board.getBoundingClientRect();
  const w = els.board.clientWidth || 1;
  const h = els.board.clientHeight || 1;
  const px = e.clientX - rect.left - els.board.clientLeft;
  const py = e.clientY - rect.top - els.board.clientTop;
  const clamp = (v) => Math.min(SIZE - 1, Math.max(0, v));
  return { x: clamp(Math.floor((px / w) * SIZE)), y: clamp(Math.floor((py / h) * SIZE)) };
}

function onPointerDown(e) {
  if (!e.isPrimary) {
    // 두 번째 손가락: 진행 중 획을 확정하고 무시한다.
    commitStroke();
    return;
  }
  if (e.button !== 0 && e.button !== 2) return;
  e.preventDefault();
  // 포인터 캡처가 실패해 끝나지 않은 획이 남아 있으면 먼저 확정한다
  if (state.stroke) commitStroke();
  if (state.cursorVisible) {
    state.cursorVisible = false;
    requestRender();
  }
  const cell = cellFromEvent(e);
  const erase = e.button === 2 || state.tool === 'eraser';
  if (state.hover) state.hover = { ...state.hover, erase };

  if (!erase && state.tool === 'fill') {
    fillAt(cell.x, cell.y);
    return;
  }
  if (!erase && state.tool === 'picker') {
    pickAt(cell.x, cell.y);
    return;
  }
  try {
    els.board.setPointerCapture(e.pointerId);
  } catch {
    // 캡처 실패 시에도 그리기는 계속한다.
  }
  beginStroke(e.pointerId, erase, cell);
}

function onPointerMove(e) {
  const cell = cellFromEvent(e);
  if (e.pointerType === 'mouse') {
    // 우클릭 드래그로 지우는 중에는 지우개 미리보기를 보여 준다
    const erase = state.stroke ? state.stroke.color === null : state.tool === 'eraser' || state.tool === 'picker';
    const h = state.hover;
    if (!h || h.x !== cell.x || h.y !== cell.y || h.erase !== erase) {
      state.hover = { x: cell.x, y: cell.y, erase };
      requestRender();
    }
  }
  const s = state.stroke;
  if (!s || e.pointerId !== s.pointerId) return;
  if (e.pointerType === 'mouse' && e.buttons === 0) {
    // 캔버스 밖에서 버튼을 뗐는데 pointerup을 받지 못한 경우
    commitStroke();
    return;
  }
  if (cell.x === s.last.x && cell.y === s.last.y) return;
  strokePaint(linePoints(s.last.x, s.last.y, cell.x, cell.y));
  s.last = cell;
}

function onPointerEnd(e) {
  if (state.stroke && e.pointerId === state.stroke.pointerId) commitStroke();
}

function onPointerLeave(e) {
  if (e.pointerType === 'mouse' && state.hover && !state.stroke) {
    state.hover = null;
    requestRender();
  }
}

/* 캔버스 키보드 ---------------------------------------------------------- */
function announceCursor() {
  const { x, y } = state.cursor;
  const c = state.pixels[y * SIZE + x];
  announce(`${x + 1}열 ${y + 1}행, ${c ? colorLabel(c) : '투명'}`);
}

function applyAtCursor() {
  const { x, y } = state.cursor;
  if (state.tool === 'fill') {
    if (fillAt(x, y)) announce(`${x + 1}열 ${y + 1}행 영역을 채웠습니다`);
    else announce('이미 같은 색입니다');
    return;
  }
  if (state.tool === 'picker') {
    pickAt(x, y);
    return;
  }
  const color = state.tool === 'eraser' ? null : state.color;
  const r = setPixel(state.pixels, x, y, color);
  if (!r.changed) {
    announceCursor();
    return;
  }
  state.pixels = r.pixels;
  commitChanges([r.changed], color);
  announceCursor();
}

function onBoardKeyDown(e) {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (moves[e.key]) {
    e.preventDefault();
    const [dx, dy] = moves[e.key];
    state.cursor = {
      x: Math.min(SIZE - 1, Math.max(0, state.cursor.x + dx)),
      y: Math.min(SIZE - 1, Math.max(0, state.cursor.y + dy)),
    };
    state.cursorVisible = true;
    requestRender();
    announceCursor();
    return;
  }
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    if (e.repeat) return;
    state.cursorVisible = true;
    applyAtCursor();
    requestRender();
  }
}

/* 전역 단축키 ------------------------------------------------------------ */
function doUndo() {
  if (state.stroke) commitStroke();
  if (!canUndo(state.history)) return;
  const r = undo(state.history, state.pixels);
  state.history = r.history;
  state.pixels = r.pixels;
  afterPixelsChanged();
  announce('되돌렸습니다');
}

function doRedo() {
  if (state.stroke) commitStroke();
  if (!canRedo(state.history)) return;
  const r = redo(state.history, state.pixels);
  state.history = r.history;
  state.pixels = r.pixels;
  afterPixelsChanged();
  announce('다시 했습니다');
}

function toggleGrid() {
  state.grid = !state.grid;
  updateGridButton();
  requestRender();
  scheduleSave();
  announce(state.grid ? '격자선 켬' : '격자선 끔');
}

function clearAll() {
  if (state.stroke) commitStroke();
  if (countFilled(state.pixels) === 0) {
    announce('지울 그림이 없습니다');
    return;
  }
  if (!window.confirm('그림을 모두 지울까요?')) return;
  const changes = [];
  state.pixels.forEach((c, i) => {
    if (c !== null) changes.push({ i, before: c, after: null });
  });
  state.pixels = createPixels();
  commitChanges(changes, null);
  announce('그림을 모두 지웠습니다. 되돌릴 수 있습니다');
}

function savePng() {
  const px = state.scale * SIZE;
  const src = document.createElement('canvas');
  src.width = SIZE;
  src.height = SIZE;
  const sctx = src.getContext('2d');
  state.pixels.forEach((c, i) => {
    if (c === null) return; // 투명 칸은 알파 0 유지
    sctx.fillStyle = c;
    sctx.fillRect(i % SIZE, Math.floor(i / SIZE), 1, 1);
  });
  const out = document.createElement('canvas');
  out.width = px;
  out.height = px;
  const octx = out.getContext('2d');
  octx.imageSmoothingEnabled = false;
  octx.drawImage(src, 0, 0, px, px);
  out.toBlob((blob) => {
    if (!blob) {
      announce('PNG를 만들지 못했습니다');
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = formatFileName(new Date());
    a.hidden = true;
    document.body.append(a);
    a.click();
    a.remove();
    // 모바일은 다운로드 확인 뒤에 Blob을 읽으므로 넉넉히 기다렸다가 해제한다
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    announce(`${px}×${px} PNG로 저장했습니다`);
  }, 'image/png');
}

function isFormField(el) {
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

function onKeyDown(e) {
  if (e.altKey) return;
  const mod = e.ctrlKey || e.metaKey;
  // 저장 단축키는 입력 필드에 포커스가 있어도 브라우저 "페이지 저장" 대신 PNG 저장으로 처리한다.
  if (mod && e.code === 'KeyS') {
    e.preventDefault();
    if (!e.repeat) savePng();
    return;
  }
  if (isFormField(e.target)) return;
  // e.code를 써서 한글 입력 상태에서도 단축키가 동작하게 한다.
  if (mod) {
    if (e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) doRedo();
      else doUndo();
    } else if (e.code === 'KeyY' && e.ctrlKey) {
      e.preventDefault();
      doRedo();
    }
    return;
  }
  if (e.repeat && e.code !== 'BracketLeft' && e.code !== 'BracketRight') return;
  switch (e.code) {
    case 'KeyB': setTool('pencil'); break;
    case 'KeyE': setTool('eraser'); break;
    case 'KeyG': setTool('fill'); break;
    case 'KeyI': setTool('picker'); break;
    case 'KeyH': toggleGrid(); break;
    case 'BracketLeft': cyclePreset(-1); break;
    case 'BracketRight': cyclePreset(1); break;
    default: return;
  }
  e.preventDefault();
}

/* 초기화 ---------------------------------------------------------------- */
function bind() {
  const board = els.board;
  board.addEventListener('pointerdown', onPointerDown);
  board.addEventListener('pointermove', onPointerMove);
  board.addEventListener('pointerup', onPointerEnd);
  board.addEventListener('pointercancel', onPointerEnd);
  board.addEventListener('lostpointercapture', onPointerEnd);
  board.addEventListener('pointerleave', onPointerLeave);
  board.addEventListener('contextmenu', (e) => e.preventDefault());
  board.addEventListener('keydown', onBoardKeyDown);
  board.addEventListener('focus', () => {
    let keyboard = true;
    try {
      keyboard = board.matches(':focus-visible');
    } catch {
      // :focus-visible 미지원 브라우저는 항상 커서 표시
    }
    if (keyboard) {
      state.cursorVisible = true;
      requestRender();
      announceCursor();
    }
  });
  board.addEventListener('blur', () => {
    state.cursorVisible = false;
    requestRender();
  });

  for (const btn of els.toolBtns) {
    btn.addEventListener('click', () => setTool(btn.dataset.tool));
  }
  els.undoBtn.addEventListener('click', doUndo);
  els.redoBtn.addEventListener('click', doRedo);
  els.gridBtn.addEventListener('click', toggleGrid);
  els.clearBtn.addEventListener('click', clearAll);
  els.saveBtn.addEventListener('click', savePng);

  const onSwatchClick = (e) => {
    const btn = e.target.closest('.swatch');
    if (btn && isValidColor(btn.dataset.color)) setColor(btn.dataset.color);
  };
  els.presets.addEventListener('click', onSwatchClick);
  els.recentList.addEventListener('click', onSwatchClick);

  els.customColor.addEventListener('input', () => setColor(els.customColor.value, { silent: true }));
  els.customColor.addEventListener('change', () => setColor(els.customColor.value));

  els.scaleSelect.addEventListener('change', () => {
    const v = Number(els.scaleSelect.value);
    if (!SCALES.includes(v)) return;
    state.scale = v;
    scheduleSave();
    announce(`저장 배율 ${v}× (${v * SIZE}px)`);
  });

  els.themeBtn.addEventListener('click', () => {
    const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    storageSet(THEME_KEY, next);
    onThemeChanged();
    announce(next === 'dark' ? '다크 모드' : '라이트 모드');
  });
  darkQuery.addEventListener('change', onThemeChanged);

  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('pagehide', () => {
    if (state.saveTimer) saveNow();
  });

  if ('ResizeObserver' in window) new ResizeObserver(resizeCanvas).observe(board);
  // 브라우저 확대/축소나 모니터 이동으로 devicePixelRatio가 바뀌면 CSS 크기는 그대로라
  // ResizeObserver가 호출되지 않는다. resize와 해상도 변화도 따로 감지한다.
  window.addEventListener('resize', resizeCanvas);
  const watchDpr = () => {
    window
      .matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      .addEventListener('change', () => {
        resizeCanvas();
        watchDpr();
      }, { once: true });
  };
  watchDpr();

  // 블로그(부모 페이지)나 다른 탭에서 테마를 바꾸면 따라간다.
  window.addEventListener('storage', (e) => {
    if (e.key !== THEME_KEY) return;
    if (e.newValue === 'light' || e.newValue === 'dark') document.documentElement.setAttribute('data-theme', e.newValue);
    else document.documentElement.removeAttribute('data-theme');
    onThemeChanged();
  });
}

function init() {
  loadSaved();
  readThemeColors();
  updateThemeButton();
  renderPresets();
  renderRecent();
  updateCurrentColor();
  updateToolButtons();
  updateGridButton();
  updateHistoryButtons();
  updateBoardLabel();
  els.scaleSelect.value = String(state.scale);
  bind();
  resizeCanvas();
}

init();

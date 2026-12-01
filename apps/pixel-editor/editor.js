// 도트 공방 — DOM 없는 순수 로직. 모든 함수는 입력을 바꾸지 않고 새 값을 돌려준다.

export const SIZE = 16;
export const MAX_HISTORY = 100;

const COLOR_RE = /^#[0-9a-f]{6}$/i;

export function createPixels() {
  return new Array(SIZE * SIZE).fill(null);
}

export function inBounds(x, y) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < SIZE && y < SIZE;
}

export function setPixel(pixels, x, y, color) {
  if (!inBounds(x, y)) return { pixels, changed: null };
  const i = y * SIZE + x;
  const before = pixels[i];
  const after = color === null ? null : color;
  if (before === after) return { pixels, changed: null };
  const next = pixels.slice();
  next[i] = after;
  return { pixels: next, changed: { i, before, after } };
}

// 브레젠험 선 보간. 양 끝을 포함한다.
export function linePoints(x0, y0, x1, y1) {
  const points = [];
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    points.push({ x, y });
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
  return points;
}

// 4방향 채우기(반복 스택). 같은 값이면 변화 없음.
export function floodFill(pixels, x, y, color) {
  if (!inBounds(x, y)) return { pixels, changes: [] };
  const target = pixels[y * SIZE + x];
  const fill = color === null ? null : color;
  if (target === fill) return { pixels, changes: [] };
  const next = pixels.slice();
  const changes = [];
  const stack = [y * SIZE + x];
  while (stack.length > 0) {
    const i = stack.pop();
    if (next[i] !== target) continue;
    next[i] = fill;
    changes.push({ i, before: target, after: fill });
    const cx = i % SIZE;
    const cy = (i - cx) / SIZE;
    if (cx > 0) stack.push(i - 1);
    if (cx < SIZE - 1) stack.push(i + 1);
    if (cy > 0) stack.push(i - SIZE);
    if (cy < SIZE - 1) stack.push(i + SIZE);
  }
  return { pixels: next, changes };
}

export function applyChanges(pixels, changes, key) {
  const next = pixels.slice();
  for (const c of changes) next[c.i] = c[key];
  return next;
}

export function createHistory() {
  return { undo: [], redo: [] };
}

export function pushStep(history, changes) {
  if (!changes || changes.length === 0) return history;
  const undoStack = history.undo.concat([changes.slice()]);
  while (undoStack.length > MAX_HISTORY) undoStack.shift();
  return { undo: undoStack, redo: [] };
}

export function canUndo(history) {
  return history.undo.length > 0;
}

export function canRedo(history) {
  return history.redo.length > 0;
}

export function undo(history, pixels) {
  if (!canUndo(history)) return { history, pixels };
  const step = history.undo[history.undo.length - 1];
  const reversed = step.slice().reverse();
  return {
    history: { undo: history.undo.slice(0, -1), redo: history.redo.concat([step]) },
    pixels: applyChanges(pixels, reversed, 'before'),
  };
}

export function redo(history, pixels) {
  if (!canRedo(history)) return { history, pixels };
  const step = history.redo[history.redo.length - 1];
  return {
    history: { undo: history.undo.concat([step]), redo: history.redo.slice(0, -1) },
    pixels: applyChanges(pixels, step, 'after'),
  };
}

export function isValidColor(str) {
  return typeof str === 'string' && COLOR_RE.test(str);
}

export function validatePixels(arr) {
  if (!Array.isArray(arr) || arr.length !== SIZE * SIZE) return false;
  return arr.every((v) => v === null || isValidColor(v));
}

export function countFilled(pixels) {
  return pixels.reduce((n, v) => (v === null ? n : n + 1), 0);
}

const pad = (n) => String(n).padStart(2, '0');

export function formatFileName(date) {
  const ymd = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const hm = `${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `dotbang-${ymd}-${hm}.png`;
}

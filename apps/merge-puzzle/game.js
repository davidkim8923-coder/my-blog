// 숫자 포개기 — 게임 규칙 (DOM 없는 순수 모듈)
// 모든 함수는 입력을 바꾸지 않고 새 값을 돌려준다. 난수는 rng 인자로 주입한다.

export const SIZE = 4;
export const TARGET = 2048;
export const FOUR_PROBABILITY = 0.1;

const CELLS = SIZE * SIZE;
export const DIRECTIONS = ['up', 'down', 'left', 'right'];

/**
 * 한 줄을 "앞쪽(인덱스 0)"으로 민다. 한 타일은 한 번만 합쳐진다.
 * sources[i]는 결과 칸 i를 만든 입력 칸 번호 목록(1개 = 이동, 2개 = 합치기).
 */
function slideDetailed(values) {
  const items = [];
  values.forEach((value, index) => {
    if (value) items.push({ value, index });
  });

  const line = new Array(values.length).fill(0);
  const sources = new Array(values.length).fill(null);
  let gained = 0;
  let out = 0;

  for (let i = 0; i < items.length; i += 1) {
    const a = items[i];
    const b = items[i + 1];
    if (b && b.value === a.value) {
      line[out] = a.value * 2;
      sources[out] = [a.index, b.index];
      gained += a.value * 2;
      i += 1;
    } else {
      line[out] = a.value;
      sources[out] = [a.index];
    }
    out += 1;
  }
  return { line, gained, sources };
}

/** 한 줄 왼쪽 밀기: slideLine([2,2,2,2]) → { line: [4,4,0,0], gained: 8 } */
export function slideLine(line) {
  const { line: result, gained } = slideDetailed(line);
  return { line: result, gained };
}

/** 방향별로, 앞쪽부터 나열한 칸 인덱스 목록 4줄 */
function linesFor(dir) {
  const lines = [];
  for (let k = 0; k < SIZE; k += 1) {
    const line = [];
    for (let j = 0; j < SIZE; j += 1) {
      if (dir === 'left') line.push(k * SIZE + j);
      else if (dir === 'right') line.push(k * SIZE + (SIZE - 1 - j));
      else if (dir === 'up') line.push(j * SIZE + k);
      else line.push((SIZE - 1 - j) * SIZE + k);
    }
    lines.push(line);
  }
  return lines;
}

export function emptyCells(grid) {
  const result = [];
  grid.forEach((value, index) => {
    if (!value) result.push(index);
  });
  return result;
}

export function canMove(grid) {
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      const v = grid[r * SIZE + c];
      if (!v) return true;
      if (c < SIZE - 1 && grid[r * SIZE + c + 1] === v) return true;
      if (r < SIZE - 1 && grid[(r + 1) * SIZE + c] === v) return true;
    }
  }
  return false;
}

export function hasWon(grid, target = TARGET) {
  return grid.some((v) => v >= target);
}

export function maxTile(grid) {
  return Math.max(0, ...grid);
}

function tilesFromGrid(grid, startId) {
  const tiles = [];
  let nextId = startId;
  grid.forEach((value, index) => {
    if (value) {
      tiles.push({ id: nextId, value, row: Math.floor(index / SIZE), col: index % SIZE });
      nextId += 1;
    }
  });
  return { tiles, nextId };
}

/** 무작위 빈칸 1곳에 2(90%) 또는 4(10%) 타일을 추가한 새 상태. 빈칸이 없으면 그대로. */
export function addRandomTile(state, rng = Math.random) {
  const empties = emptyCells(state.grid);
  if (empties.length === 0) return state;
  const pick = Math.min(empties.length - 1, Math.floor(rng() * empties.length));
  const index = empties[pick];
  const value = rng() < FOUR_PROBABILITY ? 4 : 2;
  const grid = state.grid.slice();
  grid[index] = value;
  const nextId = state.nextId ?? 1;
  const tiles = (state.tiles ?? []).concat({
    id: nextId,
    value,
    row: Math.floor(index / SIZE),
    col: index % SIZE,
    isNew: true,
  });
  return { ...state, grid, tiles, nextId: nextId + 1 };
}

export function createGame(rng = Math.random) {
  let state = {
    grid: new Array(CELLS).fill(0),
    score: 0,
    moves: 0,
    won: false,
    over: false,
    keepPlaying: false,
    tiles: [],
    nextId: 1,
  };
  state = addRandomTile(state, rng);
  state = addRandomTile(state, rng);
  return state;
}

/**
 * 한 방향으로 민다. 입력 state는 바꾸지 않는다.
 * merges: [{ value, row, col }] — 이번 이동에서 생긴 합쳐진 타일
 */
export function move(state, dir, rng = Math.random) {
  if (!DIRECTIONS.includes(dir)) throw new Error(`알 수 없는 방향: ${dir}`);

  // 저장본에서 불러온 상태처럼 tiles가 없으면 grid로부터 만든다.
  let base = state;
  if (!Array.isArray(state.tiles)) {
    const built = tilesFromGrid(state.grid, state.nextId ?? 1);
    base = { ...state, tiles: built.tiles, nextId: built.nextId };
  }

  const byIndex = new Map();
  for (const t of base.tiles) byIndex.set(t.row * SIZE + t.col, t);

  const grid = new Array(CELLS).fill(0);
  const tiles = [];
  const merges = [];
  let nextId = base.nextId ?? 1;
  let gained = 0;
  let moved = false;

  for (const indices of linesFor(dir)) {
    const values = indices.map((i) => base.grid[i]);
    const result = slideDetailed(values);
    gained += result.gained;

    result.line.forEach((value, pos) => {
      const target = indices[pos];
      grid[target] = value;
      if (!value) return;
      const src = result.sources[pos].map((p) => indices[p]);
      const row = Math.floor(target / SIZE);
      const col = target % SIZE;
      if (src.length === 2 || src[0] !== target) moved = true;

      const front = byIndex.get(src[0]);
      if (src.length === 1) {
        tiles.push({ id: front ? front.id : nextId++, value, row, col });
      } else {
        const back = byIndex.get(src[1]);
        tiles.push({
          id: front ? front.id : nextId++,
          value,
          row,
          col,
          mergedFrom: back ? [back.id] : [],
        });
        merges.push({ value, row, col });
      }
    });
  }

  if (!moved) {
    return { state, moved: false, gained: 0, merges: [] };
  }

  let next = {
    ...base,
    grid,
    tiles,
    nextId,
    score: base.score + gained,
    moves: base.moves + 1,
  };
  next = addRandomTile(next, rng);
  if (!next.won && hasWon(next.grid)) next.won = true;
  next.over = !canMove(next.grid);

  return { state: next, moved: true, gained, merges };
}

/** 목표 도달 안내 뒤 "계속하기" */
export function continueGame(state) {
  return { ...state, keepPlaying: true };
}

// 4×4 판에서 만들 수 있는 가장 큰 타일은 2^17
const MAX_TILE = 131072;

function isTileValue(v) {
  // 상한을 먼저 확인해야 32비트 비트연산(&)의 절삭으로 인한 오판이 없다
  return Number.isInteger(v) && (v === 0 || (v >= 2 && v <= MAX_TILE && (v & (v - 1)) === 0));
}

function isCount(v) {
  return Number.isSafeInteger(v) && v >= 0;
}

/** 저장 형식인지 검사 */
export function isValidSaved(data) {
  return Boolean(
    data &&
      typeof data === 'object' &&
      Array.isArray(data.grid) &&
      data.grid.length === CELLS &&
      data.grid.every(isTileValue) &&
      isCount(data.score) &&
      isCount(data.moves),
  );
}

/** 저장용 데이터 */
export function toSaved(state) {
  return {
    grid: state.grid.slice(),
    score: state.score,
    moves: state.moves,
    won: Boolean(state.won),
    keepPlaying: Boolean(state.keepPlaying),
  };
}

/** 저장본을 상태로 복원. 형식이 틀리거나 이미 끝난 판이면 null */
export function fromSaved(data) {
  if (!isValidSaved(data)) return null;
  const grid = data.grid.slice();
  if (emptyCells(grid).length === CELLS) return null;
  if (!canMove(grid)) return null;
  const { tiles, nextId } = tilesFromGrid(grid, 1);
  return {
    grid,
    score: data.score,
    moves: data.moves,
    // 타일은 작아지지 않으므로 목표 도달 여부는 판에서 다시 계산한다
    won: hasWon(grid),
    over: false,
    keepPlaying: data.keepPlaying === true && hasWon(grid),
    tiles,
    nextId,
  };
}

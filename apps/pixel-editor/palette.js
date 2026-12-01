// 도트 공방 — 팔레트 상수와 최근 색 갱신(순수 함수).

export const PRESETS = Object.freeze([
  { name: '먹색', value: '#111418' },
  { name: '짙은 회색', value: '#4a5260' },
  { name: '회색', value: '#9aa3ad' },
  { name: '흰색', value: '#ffffff' },
  { name: '적갈', value: '#7a2e2e' },
  { name: '빨강', value: '#e0453a' },
  { name: '주황', value: '#f28c28' },
  { name: '노랑', value: '#f7d046' },
  { name: '연두', value: '#8bc34a' },
  { name: '초록', value: '#2e8b57' },
  { name: '청록', value: '#26b5c9' },
  { name: '파랑', value: '#2f6fdb' },
  { name: '남색', value: '#1f3a8a' },
  { name: '보라', value: '#8e5bd6' },
  { name: '분홍', value: '#f48fb1' },
  { name: '갈색', value: '#a8703f' },
].map((p) => Object.freeze(p)));

export const RECENT_MAX = 8;

export function pushRecent(list, color, max = RECENT_MAX) {
  const c = String(color).toLowerCase();
  return [c].concat(list.filter((v) => v.toLowerCase() !== c)).slice(0, max);
}

export function presetName(color) {
  const c = String(color).toLowerCase();
  const found = PRESETS.find((p) => p.value === c);
  return found ? found.name : null;
}

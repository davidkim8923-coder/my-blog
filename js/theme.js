// 라이트/다크 테마 토글.
// 첫 테마는 index.html <head>의 인라인 스크립트가 정한다.

const STORAGE_KEY = 'theme';
const root = document.documentElement;

function currentTheme() {
  return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function readSaved() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function save(theme) {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // 저장소를 쓸 수 없는 환경(사생활 보호 모드 등)에서는 이번 방문에만 적용한다.
  }
}

function updateButton(button) {
  const isDark = currentTheme() === 'dark';
  button.setAttribute('aria-label', isDark ? '라이트 모드로 전환' : '다크 모드로 전환');
  button.setAttribute('aria-pressed', String(isDark));
}

export function initThemeToggle(button) {
  if (!button) return;
  updateButton(button);

  button.addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    save(next);
    updateButton(button);
  });

  // 사용자가 직접 고른 적이 없으면 시스템 설정 변경을 따라간다.
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', (event) => {
    const saved = readSaved();
    if (saved === 'light' || saved === 'dark') return;
    root.setAttribute('data-theme', event.matches ? 'dark' : 'light');
    updateButton(button);
  });
}

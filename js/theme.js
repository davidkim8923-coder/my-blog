// 다크 모드 토글
// - 기본값은 시스템 설정(prefers-color-scheme)을 따른다.
// - 버튼으로 바꾼 값은 localStorage에 저장하고 <html data-theme="...">로 적용한다.
// - 첫 적용은 <head>의 인라인 스크립트가 맡는다(깜빡임 방지).

const STORAGE_KEY = 'theme';
const root = document.documentElement;
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

function currentTheme() {
  const manual = root.getAttribute('data-theme');
  if (manual === 'light' || manual === 'dark') return manual;
  return systemDark.matches ? 'dark' : 'light';
}

function syncButton(button) {
  const theme = currentTheme();
  button.dataset.current = theme;
  button.setAttribute('aria-label', theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환');
}

function init() {
  const button = document.querySelector('.theme-toggle');
  if (!button) return;

  syncButton(button);

  button.addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // 저장할 수 없어도 이번 방문 동안은 적용된다.
    }
    syncButton(button);
  });

  // 수동 선택이 없을 때 시스템 테마가 바뀌면 버튼 상태도 맞춘다.
  systemDark.addEventListener('change', () => syncButton(button));
}

init();

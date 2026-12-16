import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { I18nProvider, tGlobal } from './lib/i18n'
import './index.css'

const themeStorageKey = 'yian.magic.theme'; // 历史存储名，保留以免用户的主题设置丢失
const normalizeTheme = (theme: string | null) => theme === 'white' ? 'white' : 'black';

function applySharedTheme() {
  let theme: 'black' | 'white' = 'black';
  try {
    theme = normalizeTheme(window.localStorage.getItem(themeStorageKey));
  } catch {
    theme = 'black';
  }
  document.body.classList.toggle('magic-theme-black', theme === 'black');
  document.body.classList.toggle('magic-theme-white', theme === 'white');
}

if (window.threesiDesktop) {
  const systemColors = window.matchMedia('(prefers-color-scheme: dark)');
  const applyDesktopTheme = () => {
    document.body.classList.toggle('magic-theme-black', systemColors.matches);
    document.body.classList.toggle('magic-theme-white', !systemColors.matches);
  };
  document.body.classList.add('desktop-app');
  applyDesktopTheme();
  systemColors.addEventListener('change', applyDesktopTheme);
} else {
  applySharedTheme();
}

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: string | null }> {
  state = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : tGlobal('应用运行时错误', 'Application runtime error') };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="three-app-screen flex h-screen w-screen items-center justify-center p-6">
        <div className="max-w-xl rounded-md border border-red-400/30 bg-[var(--three-panel-bg)] p-5 shadow-2xl">
          <div className="text-sm font-semibold text-red-200">{tGlobal('3D 工作台加载失败', 'Failed to load 3D Workspace')}</div>
          <div className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-zinc-400">
            {this.state.error}
          </div>
        </div>
      </div>
    );
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </I18nProvider>
  </React.StrictMode>,
)

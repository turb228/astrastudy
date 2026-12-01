// Запуск приложения и общий каркас: боковая панель на ПК, нижнее меню на телефоне.
import { html, render, useState, useEffect } from './lib.js';
import { store, sync, runtime, go, refresh, toast, confirmDialog } from './app.js';
import { SETUP_PREFIX, readSetupHash } from './core/setup-link.js';
import { subjectById } from './core/model.js';
import { Icon, Overlays } from './ui/common.js';
import { HomeView, NewTopicView } from './views/home.js';
import { TopicView } from './views/topic.js';
import { LessonView } from './views/lesson.js';
import { CollectorView } from './views/collector.js';
import { HomeworkView } from './views/homework.js';
import { ToolsView } from './views/tools.js';
import { SettingsView } from './views/settings.js';
import { HelpView } from './views/help.js';
import { cloudLabel } from './views/cloud.js';

// Пункты меню; остальные экраны (новая тема, тема, урок) открываются из них.
const MENU = [
  { id: 'home', name: 'Главная', short: 'Главная', icon: 'home' },
  { id: 'homework', name: 'Домашка', short: 'Домашка', icon: 'homework' },
  { id: 'tools', name: 'Карточки и контрольная', short: 'Тренинг', icon: 'tools' },
  { id: 'collector', name: 'Конспекты', short: 'Конспекты', icon: 'folder' },
  { id: 'settings', name: 'Настройки', short: 'Настройки', icon: 'settings' },
];
const VIEWS = {
  home: HomeView, new: NewTopicView, topic: TopicView, lesson: LessonView,
  homework: HomeworkView, tools: ToolsView, collector: CollectorView, settings: SettingsView, help: HelpView,
};
const PARENT = { new: 'home', topic: 'home', lesson: 'home' };

function openCloud() {
  go('settings');
  setTimeout(() => document.getElementById('cloud')?.scrollIntoView({ behavior: 'smooth' }), 60);
}

const Nav = ({ current, short }) => MENU.map((s) => html`
  <button key=${s.id} class=${`nav-item ${current === s.id ? 'on' : ''}`} aria-current=${current === s.id ? 'page' : undefined}
    onClick=${() => go(s.id)}><${Icon} name=${s.icon} size=${short ? 22 : 18} /><span>${short ? s.short : s.name}</span></button>`);

function CloudButton() {
  return html`<button class=${`status ${runtime.sync.kind}`} title=${runtime.sync.message || 'Настройки синхронизации'} onClick=${openCloud}>${cloudLabel()}</button>`;
}

function App() {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const off = store.subscribe((changed) => {
      if (changed) sync.schedule();
      setVersion((v) => v + 1);
    });
    setVersion((v) => v + 1);
    return off;
  }, []);

  const { data, local } = store;
  const sectionId = VIEWS[local.section] ? local.section : 'home';
  const View = VIEWS[sectionId];
  const current = PARENT[sectionId] || sectionId;
  const fullscreen = sectionId === 'lesson';

  return html`
    <div class=${`shell ${fullscreen ? 'immersive' : ''}`}>
      <aside class="sidebar">
        <div class="brand"><span class="logo">✦</span><div><strong>AstraStudy</strong><span class="muted small">твой репетитор</span></div></div>
        <button class="grade-pill" onClick=${() => go('settings')}>🇪🇸 ${data.settings.grade}</button>
        <${CloudButton} />
        <nav><${Nav} current=${current} /></nav>
        <button class=${`nav-item ${sectionId === 'help' ? 'on' : ''}`} onClick=${() => go('help')}><span class="help-mark">?</span><span>Как пользоваться</span></button>
        <div class="recent">
          <div class="row between"><span class="section-title">Мои темы</span><button class="link" onClick=${() => go('new')}>+ Новая</button></div>
          ${data.sessions.slice(0, 8).map((s) => html`
            <button key=${s.id} class=${`recent-item ${s.id === local.activeTopicId && ['topic', 'lesson'].includes(sectionId) ? 'on' : ''}`}
              onClick=${() => go('topic', { activeTopicId: s.id })}>${subjectById(data, s.subjectId).icon} ${s.title}</button>`)}
        </div>
      </aside>

      <div class="main">
        <header class="mobile-head">
          <span class="logo">✦</span><strong>AstraStudy</strong>
          <button class="grade-pill" onClick=${() => go('settings')}>🇪🇸 ${data.settings.grade}</button>
          <span class="grow"></span>
          <button class="icon-btn help-btn" aria-label="Как пользоваться" onClick=${() => go('help')}>?</button>
          <${CloudButton} />
        </header>
        <main><${View} key=${sectionId} /></main>
        <nav class="bottom-nav"><${Nav} current=${current} short /></nav>
      </div>
    </div>
    <${Overlays} />`;
}

// Открыли ссылку «настроить телефон»: спрашиваем разрешение, ничего не меняем молча.
async function applySetupLink() {
  if (!location.hash.startsWith(SETUP_PREFIX)) return;
  const setup = readSetupHash(location.hash);
  // Ссылку убираем из адреса сразу: в ней ключи.
  history.replaceState(null, '', location.pathname + location.search);
  if (!setup) {
    toast('Ссылка настройки повреждена или неполная', 'error');
    return;
  }
  const parts = [setup.cloud && `облако (код «${setup.cloud.syncId}»)`, setup.apiKey && 'ключ Gemini'].filter(Boolean);
  const ok = await confirmDialog({ title: 'Настроить это устройство?', text: `По ссылке будут подключены: ${parts.join(' и ')}. Прежние настройки заменятся.`, yes: 'Подключить' });
  if (!ok) return;
  if (setup.apiKey) store.setLocal({ apiKey: setup.apiKey, model: setup.model });
  if (setup.cloud) store.setCloud(setup.cloud);
  toast('Готово: устройство настроено', 'success');
}

async function boot() {
  await store.init();
  const root = document.getElementById('app');
  root.textContent = '';
  render(html`<${App} />`, root);
  await applySetupLink();

  sync.run('merge');
  // Вернулся во вкладку или появился интернет — подтягиваем изменения с другого устройства.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync.run('merge'); });
  addEventListener('online', () => sync.run('merge'));
  addEventListener('storage', (e) => { if (e.key === 'astrastudy_v4_data') store.mergeFromStorage(); });
  // KaTeX мог загрузиться позже первой отрисовки.
  if (!window.katex) addEventListener('load', refresh, { once: true });
}

boot().catch((e) => {
  console.error(e);
  const root = document.getElementById('app');
  root.textContent = `Не удалось запустить приложение: ${e.message}`;
});

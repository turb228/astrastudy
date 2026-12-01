// Главный экран и форма новой темы.
import { html } from '../lib.js';
import { store, useDraft, toast, go } from '../app.js';
import { startTopic, askHomework } from '../services.js';
import { subjectById, examLangFor, LANGS } from '../core/model.js';
import { mastery } from '../core/path.js';
import { Icon, Progress, PhotoDrop, SubjectSelect, validSubject, LangPicker, NeedSubject } from '../ui/common.js';

export const openTopic = (id) => go('topic', { activeTopicId: id });

export function TopicCard({ topic }) {
  const subject = subjectById(store.data, topic.subjectId);
  const percent = mastery(topic);
  return html`
    <button class="card tap topic-card" onClick=${() => openTopic(topic.id)}>
      <span class="topic-icon">${subject.icon}</span>
      <span class="grow">
        <strong>${topic.title}</strong>
        <${Progress} value=${percent} />
        <span class=${`small ${percent === 100 ? 'ok-text' : 'muted'}`}>${percent === 100 ? '🏆 тема закрыта' : `выучено ${percent}%`}</span>
      </span>
    </button>`;
}

export function HomeView() {
  const { data, local } = store;
  const [question, setQuestion] = useDraft('homeQuestion', '');
  const submit = (e) => {
    e.preventDefault();
    const text = question.trim();
    if (!text) return;
    const subjectId = validSubject(data, local.homeworkSubject);
    if (!subjectId) {
      toast('Сначала добавь предмет', 'warn');
      go('homework');
      return;
    }
    go('homework', { homeworkMode: 'solve', homeworkSubject: subjectId });
    askHomework(subjectId, 'solve', text);
    setQuestion('');
  };

  return html`
    <div class="page"><div class="column stack">
      <div class="row between"><h1>Привет! Что делаем? 👋</h1><button class="link" onClick=${() => go('help')}>Как пользоваться?</button></div>
      ${!local.apiKey && html`<button class="notice" onClick=${() => go('settings')}>🔑 Чтобы репетитор заработал, добавь ключ Gemini API в настройках →</button>`}
      <div class="grid two">
        <button class="big-action green" onClick=${() => go('new')}>
          <span class="big-emoji">🎯</span><span><strong>Учить тему</strong><span>Фото или название — и по шагам до конца</span></span></button>
        <button class="big-action blue" onClick=${() => go('homework')}>
          <span class="big-emoji">📸</span><span><strong>Домашка</strong><span>Подсказки, решение или проверка</span></span></button>
      </div>

      ${data.sessions.length > 0 ? html`
        <h2>Мои темы</h2>
        <div class="grid two">${data.sessions.map((t) => html`<${TopicCard} key=${t.id} topic=${t} />`)}</div>` : html`
        <div class="card empty"><div class="empty-icon">🌱</div><strong>Тем пока нет</strong>
          <div class="muted">Здесь появятся темы, которые ты построишь из своих фото и конспектов.</div></div>`}

      <form class="ask-bar" onSubmit=${submit}>
        <input class="input grow" value=${question} placeholder="Спроси что угодно…" aria-label="Вопрос репетитору" onInput=${(e) => setQuestion(e.target.value)} />
        <button class="send" aria-label="Спросить"><${Icon} name="send" /></button>
      </form>
    </div></div>`;
}

export function NewTopicView() {
  const { data, local } = store;
  const setup = { ...local.setup, subjectId: validSubject(data, local.setup.subjectId) };
  const [text, setText] = useDraft('newTopicText', '');
  const [photos, setPhotos] = useDraft('newTopicPhotos', []);
  const change = (patch) => store.setLocal({ setup: { ...setup, ...patch } });
  if (!data.subjects.length) return html`<${NeedSubject} />`;
  // Язык контрольной не выбирается: английский предмет — на английском, остальные — на испанском.
  const examLang = examLangFor(subjectById(data, setup.subjectId).name);

  const start = () => {
    if (!photos.length && !text.trim()) {
      toast('Добавь хотя бы одно фото или напиши тему', 'warn');
      return;
    }
    startTopic({ subjectId: setup.subjectId, explainLang: setup.explainLang, examLang, text: text.trim(), photos });
    setText('');
    setPhotos([]);
  };

  return html`
    <div class="page"><div class="column stack">
      <div class="row"><button class="icon-btn" aria-label="Назад" onClick=${() => go('home')}><${Icon} name="back" /></button><h1>Новая тема</h1></div>
      <div class="card stack">
        <label class="field"><span>Предмет</span>
          <${SubjectSelect} data=${data} value=${setup.subjectId} onChange=${(subjectId) => change({ subjectId })} />
        </label>
        <${PhotoDrop} photos=${photos} setPhotos=${setPhotos} label=${photos.length ? `Добавить ещё (сейчас ${photos.length})` : 'Фото тетради или учебника'} hint="Можно сколько угодно" />
        <label class="field"><span>Тема или пожелание</span>
          <textarea class="input" rows="2" value=${text} placeholder="Например: неправильные глаголы; начни с нуля" onInput=${(e) => setText(e.target.value)}></textarea></label>
        <div class="field"><span>Объяснять на</span>
          <${LangPicker} label="Язык объяснения" codes=${['RU', 'ES']} value=${setup.explainLang} onChange=${(explainLang) => change({ explainLang })} /></div>
        <div class="muted small">Задания и экзамен будут на языке контрольной: ${LANGS[examLang].label}.</div>
        <button class="btn primary big" onClick=${start}>Построить путь</button>
      </div>
    </div></div>`;
}

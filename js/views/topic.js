// Экран темы: путь из шагов и процент освоения.
import { html, useState } from '../lib.js';
import { store, runtime, useDraft, toast, go, openModal, closeModal, confirmDialog, isBusy, busyText } from '../app.js';
import { showCheatSheet, addMaterial, topicKey } from '../services.js';
import { subjectById, removeById } from '../core/model.js';
import { findTopic, stepsOf, diagTasks, isStepDone, stepRatio, nextAction, mastery, lastExam } from '../core/path.js';
import { Icon, Md, Tex, Busy, Progress, PhotoDrop, Thumbs, AskSheet } from '../ui/common.js';

export function LessonText({ lesson }) {
  return html`
    ${lesson.points.map((p, i) => html`<section class="stack-s" key=${i}>${p.title && html`<h3><${Tex} text=${p.title} /></h3>`}<${Md} text=${p.text} /></section>`)}
    ${lesson.keyPoint && html`<div class="takeaway"><strong>💡 Главное: </strong><${Tex} text=${lesson.keyPoint} /></div>`}
    ${lesson.glossary.length > 0 && html`<dl class="glossary">${lesson.glossary.map((g, i) => html`
      <div key=${i}><dt><${Tex} text=${g.term} /></dt><dd><${Tex} text=${g.translation} /></dd></div>`)}</dl>`}`;
}

function MaterialForm({ topicId }) {
  const [text, setText] = useDraft(`more:${topicId}`, '');
  const [photos, setPhotos] = useDraft(`morePhotos:${topicId}`, []);
  const add = () => {
    if (!photos.length && !text.trim()) {
      toast('Добавь фото или напиши, что добавить', 'warn');
      return;
    }
    addMaterial(topicId, text.trim(), photos);
    setText('');
    setPhotos([]);
    closeModal();
  };
  return html`
    <${PhotoDrop} photos=${photos} setPhotos=${setPhotos} label="Новые фото" />
    <textarea class="input" rows="2" value=${text} placeholder="Или напиши текстом…" aria-label="Новый материал" onInput=${(e) => setText(e.target.value)}></textarea>
    <button class="btn primary" onClick=${add}>Добавить в путь</button>`;
}

// Материал — то, что репетитор прочитал на ваших фото. Ошибки можно исправить: следующие порции пойдут по исправленному.
function MaterialForm2({ topicId }) {
  const topic = findTopic(store.data, topicId);
  const [text, setText] = useState(topic?.material || '');
  if (!topic) return null;
  const save = (e) => {
    e.preventDefault();
    store.update((d) => {
      const t = findTopic(d, topicId);
      if (t) Object.assign(t, { material: text.trim(), updatedAt: Date.now() });
    });
    closeModal();
    toast('Материал сохранён', 'success');
  };
  return html`
    <form class="stack" onSubmit=${save}>
      <div class="muted small">Так репетитор прочитал твои фото. Исправь ошибки: уже готовые порции не изменятся, а следующие, повтор и экзамен пойдут по исправленному тексту.</div>
      <textarea class="input" rows="14" value=${text} aria-label="Материал темы" onInput=${(e) => setText(e.target.value)}></textarea>
      <button class="btn primary">Сохранить</button>
    </form>`;
}

const NODE_ICON ={ done: '✓', current: '▶', locked: '🔒' };

function Node({ state, title, note, onClick }) {
  return html`
    <li>
      <button class=${`node ${state}`} disabled=${!onClick} onClick=${onClick}>
        <span class="node-dot">${NODE_ICON[state]}</span>
        <span class="grow"><strong>${title}</strong>${note && html`<span class="small">${note}</span>`}</span>
      </button>
    </li>`;
}

export function TopicView() {
  const topic = findTopic(store.data, store.local.activeTopicId);
  if (!topic) {
    return html`<div class="page"><div class="column stack"><div class="card empty">Тема не найдена.<button class="btn primary" onClick=${() => go('home')}>На главную</button></div></div></div>`;
  }
  const subject = subjectById(store.data, topic.subjectId);
  const percent = mastery(topic);
  const action = nextAction(topic);
  const steps = stepsOf(topic);
  const checks = diagTasks(topic);
  const exam = lastExam(topic);
  const busy = isBusy(topicKey(topic.id));
  const study = () => go('lesson');

  const showStep = (step) => openModal(step.title, () => html`<${LessonText} lesson=${step.lesson} />`);
  const remove = async () => {
    if (await confirmDialog({ title: 'Удалить тему?', text: `«${topic.title}» и прогресс по ней будут удалены на всех устройствах.`, yes: 'Удалить', danger: true })) {
      store.update((d) => removeById(d, 'sessions', topic.id));
      runtime.drafts.delete(`ask:${topic.id}`);
      go('home', { activeTopicId: null });
    }
  };

  return html`
    <div class="page"><div class="column stack">
      <div class="row">
        <button class="icon-btn" aria-label="На главную" onClick=${() => go('home')}><${Icon} name="back" /></button>
        <div class="grow"><h1>${topic.title}</h1><span class="muted small">${subject.icon} ${subject.name} · ${topic.explainLang} → ${topic.examLang}</span></div>
      </div>
      <div class="card stack-s">
        <div class="row between"><strong>${percent === 100 ? '🏆 Тема закрыта' : 'Выучено'}</strong><strong class="percent">${percent}%</strong></div>
        <${Progress} value=${percent} />
        ${busy ? html`<${Busy} text=${busyText(topicKey(topic.id))} />` : html`
          <button class="btn primary big" onClick=${study}>${action.type === 'done' ? 'Посмотреть итог' : action.type === 'plan' ? 'Построить путь' : 'Продолжить'}</button>`}
      </div>

      ${steps.length > 0 && html`<ol class="path">
        ${checks.length > 0 && html`<${Node} state=${topic.diagDone ? 'done' : 'current'} title="Что ты уже знаешь"
          note=${topic.diagDone ? `верно ${checks.filter((t) => t.solved).length} из ${checks.length}` : 'короткая проверка'} onClick=${topic.diagDone ? null : study} />`}
        ${steps.map((step) => {
          const done = isStepDone(topic, step);
          const current = action.type === 'step' && action.step.id === step.id;
          const note = step.known ? 'уже знаешь' : done ? 'пройдено' : current ? `сейчас · ${Math.round(stepRatio(topic, step) * 100)}%` : '';
          return html`<${Node} key=${step.id} state=${done ? 'done' : current ? 'current' : 'locked'} title=${step.title} note=${note}
            onClick=${current ? study : step.lesson ? () => showStep(step) : null} />`;
        })}
        ${action.type === 'makeReview' && html`<${Node} state="current" title="Повтор ошибок" note="по тому, что не получилось" onClick=${study} />`}
        <${Node} state=${action.type === 'done' ? 'done' : ['exam', 'makeExam'].includes(action.type) ? 'current' : 'locked'} title="Пробный экзамен"
          note=${exam?.result ? `последняя оценка ${exam.result.score} / 10` : 'для закрытия темы нужно 7 из 10'}
          onClick=${['exam', 'makeExam', 'done'].includes(action.type) ? study : null} />
      </ol>`}

      <div class="grid two">
        <button class="btn" onClick=${() => openModal('Спросить репетитора', () => html`<${AskSheet} topicId=${topic.id} />`)}>💬 Спросить репетитора</button>
        <button class="btn" onClick=${() => showCheatSheet(topic.id)}>⚡ Шпаргалка за 5 минут</button>
        ${steps.length > 0 && html`<button class="btn" disabled=${busy} onClick=${() => openModal('Добавить материал', () => html`<${MaterialForm} topicId=${topic.id} />`)}>📎 Добавить материал</button>`}
        ${topic.material && html`<button class="btn" onClick=${() => openModal('Материал темы: проверь и исправь', () => html`<${MaterialForm2} topicId=${topic.id} />`)}>✏️ Проверить текст материала</button>`}
        <button class="btn bad" onClick=${remove}>Удалить тему</button>
      </div>
      <${Thumbs} photos=${topic.photos} />
    </div></div>`;
}

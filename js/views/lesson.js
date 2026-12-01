// Прохождение темы: один экран — одно действие.
import { html, useState, useEffect } from '../lib.js';
import { store, runtime, go, openModal, isBusy, busyText, confirmDialog } from '../app.js';
import { buildPlan, buildLesson, buildReview, buildExam, gradeTopicExam, topicKey } from '../services.js';
import * as path from '../core/path.js';
import { checkTask, correctText } from '../core/tasks.js';
import { Icon, Md, Tex, Busy, Progress, AskSheet } from '../ui/common.js';
import { TaskBody } from '../ui/task.js';
import { LessonText } from './topic.js';

function Frame({ topic, task, children, footer, tone = '' }) {
  return html`
    <div class="player">
      <header>
        <button class="icon-btn" aria-label="Выйти из урока" onClick=${() => go('topic')}><${Icon} name="close" /></button>
        <${Progress} value=${path.mastery(topic)} />
        <button class="icon-btn" aria-label="Спросить репетитора" title="Спросить репетитора"
          onClick=${() => openModal('Спросить репетитора', () => html`<${AskSheet} topicId=${topic.id} task=${task} />`)}><${Icon} name="chat" /></button>
      </header>
      <div class="player-body"><div class="column stack">${children}</div></div>
      ${footer && html`<footer class=${tone}><div class="column stack-s">${footer}</div></footer>`}
    </div>`;
}

// Запрашивает у ИИ следующий кусок пути; после ошибки ждёт нажатия «Повторить».
function Generating({ topic, id, run }) {
  const key = topicKey(topic.id);
  const error = runtime.errors.get(key);
  const busy = isBusy(key);
  useEffect(() => {
    if (!runtime.errors.has(key) && !runtime.busy.has(key)) run();
  }, [id, busy]);
  return html`
    <${Frame} topic=${topic}>
      ${error && !busy ? html`
        <div class="card empty"><div class="empty-icon">😕</div><strong>Не получилось</strong><div class="error-text">${error}</div>
          <button class="btn primary" onClick=${run}>Повторить</button>
          <button class="btn" onClick=${() => go('settings')}>Открыть настройки</button></div>`
      : html`<div class="card empty"><div class="empty-icon bounce">✨</div><${Busy} text=${busyText(key) || 'Готовлю…'} /></div>`}
    <//>`;
}

const PRAISE = ['Отлично!', 'Верно!', 'Так держать!', 'Супер!'];

function TaskScreen({ topic, entry, task, label, diagnostic, onAnswered, onNext }) {
  const [response, setResponse] = useState(null);
  const [verdict, setVerdict] = useState(null);
  const ready = response !== null && !(typeof response === 'string' && !response.trim()) && !(Array.isArray(response) && response.length < task.tokens.length);

  const submit = (value) => {
    if (verdict) return;
    const result = checkTask(task, value);
    setVerdict(result);
    onAnswered(result === 'ok');
  };
  const skipCheck = () => {
    store.update((d) => path.finishDiagnostic(d, topic.id));
    onNext();
  };

  let footer;
  if (verdict) {
    footer = html`
      <div class="feedback" role="status">
        <strong>${verdict === 'ok' ? PRAISE[entry.order % PRAISE.length] : verdict === 'accent' ? 'Почти: проверь ударение' : 'Не совсем'}</strong>
        ${verdict !== 'ok' && task.type !== 'match' && html`<div>Правильно: <strong><${Tex} text=${correctText(task)} /></strong></div>`}
        ${task.explanation && html`<${Md} text=${task.explanation} />`}
        ${verdict !== 'ok' && !diagnostic && html`<div class="small">${entry.parked ? 'Вернёмся к этому в «Повторе ошибок».' : 'Этот вопрос вернётся позже, но по-другому.'}</div>`}
      </div>
      <button class=${`btn big ${verdict === 'ok' ? 'primary' : 'danger'}`} autofocus onClick=${onNext}>Дальше</button>`;
  } else {
    footer = html`
      ${task.type !== 'match' && html`<button class="btn primary big" disabled=${!ready} onClick=${() => submit(response)}>Проверить</button>`}
      <div class="row between">
        <button class="link" onClick=${() => submit(null)}>Не знаю</button>
        ${diagnostic && html`<button class="link" onClick=${skipCheck}>Пропустить проверку</button>`}
      </div>`;
  }

  return html`
    <${Frame} topic=${topic} task=${verdict ? null : task} footer=${footer} tone=${verdict ? (verdict === 'ok' ? 'right' : 'wrong') : ''}>
      <div class="muted small">${label}</div>
      <div class="question"><${Md} text=${task.question} /></div>
      <${TaskBody} task=${task} response=${response} setResponse=${setResponse} verdict=${verdict} submit=${submit} />
    <//>`;
}

function LessonScreen({ topic, step }) {
  const [page, setPage] = useState(0);
  const { points } = step.lesson;
  const last = page >= points.length - 1;
  const shown = { ...step.lesson, points: [points[page]], keyPoint: last ? step.lesson.keyPoint : '', glossary: last ? step.lesson.glossary : [] };
  const next = () => (last ? store.update((d) => path.markRead(d, topic.id, step.id)) : setPage(page + 1));
  return html`
    <${Frame} topic=${topic} footer=${html`
      <button class="btn primary big" onClick=${next}>${last ? 'К заданиям' : 'Дальше'}</button>
      ${page > 0 && html`<button class="link" onClick=${() => setPage(page - 1)}>Назад</button>`}`}>
      <div class="muted small">${step.title} · ${page + 1} из ${points.length}</div>
      <div class="card stack"><${LessonText} lesson=${shown} /></div>
    <//>`;
}

function ExamScreen({ topic, exam }) {
  const draft = store.local.examDrafts[exam.id] || { page: 0, answers: [] };
  const { questions } = exam;
  const page = Math.min(draft.page, questions.length - 1);
  const grading = isBusy(topicKey(topic.id));
  const save = (patch) => store.setLocal({ examDrafts: { ...store.local.examDrafts, [exam.id]: { ...draft, ...patch } } });
  const setAnswer = (value) => {
    const answers = questions.map((_, i) => draft.answers[i] || '');
    answers[page] = value;
    save({ answers });
  };
  const finish = async () => {
    const empty = questions.filter((_, i) => !(draft.answers[i] || '').trim()).length;
    if (empty && !(await confirmDialog({ title: 'Сдать экзамен?', text: `Без ответа осталось вопросов: ${empty}.`, yes: 'Сдать' }))) return;
    if (await gradeTopicExam(topic.id, exam.id, draft.answers)) {
      const rest = { ...store.local.examDrafts };
      delete rest[exam.id];
      store.setLocal({ examDrafts: rest });
    }
  };

  return html`
    <${Frame} topic=${topic} footer=${grading ? html`<${Busy} text=${busyText(topicKey(topic.id))} />` : html`
      <button class="btn primary big" onClick=${page < questions.length - 1 ? () => save({ page: page + 1 }) : finish}>
        ${page < questions.length - 1 ? 'Следующий вопрос' : 'Сдать экзамен'}</button>
      ${page > 0 && html`<button class="link" onClick=${() => save({ page: page - 1 })}>Назад</button>`}`}>
      <div class="muted small">📝 Пробный экзамен · вопрос ${page + 1} из ${questions.length} · подсказок нет</div>
      <div class="question"><${Md} text=${questions[page].text} /></div>
      <textarea class="input" rows="5" key=${page} value=${draft.answers[page] || ''} disabled=${grading} placeholder="Твой ответ…" aria-label="Ответ"
        onInput=${(e) => setAnswer(e.target.value)}></textarea>
    <//>`;
}

function ExamResult({ topic, exam, onNext }) {
  const { result } = exam;
  return html`
    <${Frame} topic=${topic} footer=${html`<button class="btn primary big" onClick=${onNext}>${result.passed ? 'Закрыть тему' : 'Разобрать ошибки'}</button>`}>
      <div class="card empty">
        <div class="empty-icon">${result.passed ? '🏆' : '💪'}</div>
        <div class=${`grade ${result.passed ? '' : 'low'}`}>${result.score} / 10</div>
        <strong>${result.passed ? 'Экзамен сдан!' : `Нужно хотя бы ${path.PASS_SCORE}. Повторим слабые места.`}</strong>
        <${Md} text=${result.summary} />
      </div>
      ${exam.questions.map((q, i) => {
        const d = result.details[i];
        return html`
          <div class=${`result ${d.ok ? 'right' : 'wrong'}`} key=${i}>
            <strong>${d.ok ? '✅' : '❌'} Вопрос ${i + 1}</strong>
            <${Md} text=${q.text} />
            <div class="muted small">Твой ответ: ${result.answers?.[i] || '(пусто)'}</div>
            <${Md} text=${d.feedback} />
            ${!d.ok && d.correct && html`<div>Правильно: <strong><${Tex} text=${d.correct} /></strong></div>`}
          </div>`;
      })}
    <//>`;
}

function Celebrate({ topic, emoji, title, text, button, onNext }) {
  return html`
    <${Frame} topic=${topic} footer=${html`<button class="btn primary big" onClick=${onNext}>${button}</button>`}>
      <div class="card empty celebrate"><div class="empty-icon bounce">${emoji}</div><h1>${title}</h1><div class="muted">${text}</div>
        <div class="percent huge">${path.mastery(topic)}%</div></div>
    <//>`;
}

function Player({ topic }) {
  // pin удерживает на экране текущее задание, пока ученик читает разбор.
  const [pin, setPin] = useState(null);
  const [finished, setFinished] = useState(null);
  const action = path.nextAction(topic);
  const exam = path.lastExam(topic);

  if (pin) {
    const next = () => {
      const step = topic.feed.find((e) => e.id === pin.entry.stepId);
      if (pin.entry.phase === 'learn' && step && path.isStepDone(topic, step)) setFinished(step.title);
      if (pin.entry.phase === 'diag' && topic.diagDone) setFinished('diag');
      setPin(null);
    };
    const entry = topic.feed.find((e) => e.id === pin.entry.id) || pin.entry;
    return html`<${TaskScreen} key=${pin.key} topic=${topic} entry=${entry} task=${pin.task} label=${pin.label} diagnostic=${pin.diagnostic}
      onAnswered=${(correct) => store.update((d) => path.recordAnswer(d, topic.id, entry.id, correct))} onNext=${next} />`;
  }

  if (finished === 'diag') {
    const steps = path.stepsOf(topic);
    const known = steps.filter((s) => s.known).length;
    return html`<${Celebrate} topic=${topic} emoji="🧭" title="Проверка готова" button="Поехали"
      text=${known ? `Уже знаешь порций: ${known} из ${steps.length}. Учим только остальное.` : 'Пройдём всё по порядку, маленькими порциями.'}
      onNext=${() => setFinished(null)} />`;
  }
  if (finished) {
    return html`<${Celebrate} topic=${topic} emoji="🎉" title="Порция пройдена!" text=${finished} button="Дальше" onNext=${() => setFinished(null)} />`;
  }
  if (exam?.result && !runtime.drafts.get(`seen:${exam.id}`) && !exam.covered && !exam.stale) {
    return html`<${ExamResult} topic=${topic} exam=${exam} onNext=${() => {
      runtime.drafts.set(`seen:${exam.id}`, true);
      if (exam.result.passed) go('topic');
      else setPin(null), setFinished(null), store.emit(false);
    }} />`;
  }

  // Новое задание закрепляется на экране сразу, чтобы ответ не перелистнул его.
  const show = (entry, label, diagnostic) => {
    const task = path.taskVariant(entry);
    setPin({ key: `${entry.id}:${entry.tries}`, entry, task, label, diagnostic });
    return null;
  };

  if (action.type === 'diag') {
    const all = path.diagTasks(topic);
    return show(action.task, `🧭 Что ты уже знаешь · ${all.filter((t) => t.tries).length + 1} из ${all.length}`, true);
  }
  if (action.type === 'step') {
    const { step } = action;
    if (!step.lesson) return html`<${Generating} topic=${topic} id=${step.id} run=${() => buildLesson(topic.id, step.id)} />`;
    if (!step.read) return html`<${LessonScreen} key=${step.id} topic=${topic} step=${step} />`;
    const tasks = path.tasksOf(topic, step.id);
    const entry = path.nextTask(topic, step.id);
    return show(entry, `${step.title} · решено ${tasks.filter((t) => t.solved).length} из ${tasks.length}`, false);
  }
  if (action.type === 'plan') return html`<${Generating} topic=${topic} id="plan" run=${() => buildPlan(topic.id)} />`;
  if (action.type === 'makeReview') return html`<${Generating} topic=${topic} id="review" run=${() => buildReview(topic.id)} />`;
  if (action.type === 'makeExam') return html`<${Generating} topic=${topic} id="exam" run=${() => buildExam(topic.id)} />`;
  if (action.type === 'exam') return html`<${ExamScreen} key=${action.exam.id} topic=${topic} exam=${action.exam} />`;
  return html`<${Celebrate} topic=${topic} emoji="🏆" title="Тема закрыта!" text=${`Пробный экзамен: ${action.exam.result.score} / 10`}
    button="К пути темы" onNext=${() => go('topic')} />`;
}

export function LessonView() {
  const topic = path.findTopic(store.data, store.local.activeTopicId);
  useEffect(() => { if (!topic) go('home'); }, [topic]);
  return topic ? html`<${Player} key=${topic.id} topic=${topic} />` : null;
}

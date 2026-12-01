// Путь темы: проверка знаний → порции → повтор ошибок → пробный экзамен.
// Всё содержимое темы лежит в topic.feed записями с id и updatedAt, чтобы объединяться между устройствами.
import { uid } from './model.js';
import { normalizeTask, correctText } from './tasks.js';

export const PASS_SCORE = 7;
export const MAX_WRONG = 3; // после стольких ошибок вопрос уходит в «Повтор ошибок», а не крутится по кругу

const str = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v));
const list = (v) => (Array.isArray(v) ? v : []);

export const findTopic = (data, id) => data.sessions.find((t) => t.id === id) || null;
const entries = (topic, kind) => topic.feed.filter((e) => e.kind === kind);
const byOrder = (a, b) => a.order - b.order || (a.id < b.id ? -1 : 1);

export const stepsOf = (topic) => entries(topic, 'step').sort(byOrder);
export const tasksOf = (topic, stepId, phase = 'learn') => entries(topic, 'task').filter((t) => t.stepId === stepId && t.phase === phase).sort(byOrder);
export const diagTasks = (topic) => entries(topic, 'task').filter((t) => t.phase === 'diag').sort(byOrder);
export const examsOf = (topic) => entries(topic, 'exam').sort((a, b) => a.at - b.at);
export const lastExam = (topic) => examsOf(topic).at(-1) || null;

export function createTopic(data, { subjectId, explainLang, examLang, text = '', material = '', photos = [] }, now = Date.now()) {
  const topic = {
    id: uid('topic'),
    subjectId,
    explainLang,
    examLang,
    title: text.split('\n')[0].trim().slice(0, 60) || 'Новая тема',
    wish: text,
    material,
    photos,
    diagDone: false,
    feed: [],
    createdAt: now,
    updatedAt: now,
  };
  data.sessions.unshift(topic);
  return topic;
}

export const taskVariant = (entry) => entry.variants[entry.wrong % entry.variants.length];

// Сначала ещё не отвеченные по порядку, затем самые давние.
export function nextTask(topic, stepId) {
  return tasksOf(topic, stepId)
    .filter((t) => !t.solved && !t.parked)
    .sort((a, b) => (a.lastAt || 0) - (b.lastAt || 0) || byOrder(a, b))[0] || null;
}

export function isStepDone(topic, step) {
  if (step.known) return true;
  const tasks = tasksOf(topic, step.id);
  return Boolean(step.lesson) && tasks.every((t) => t.solved || t.parked);
}

export function stepRatio(topic, step) {
  if (step.known) return 1;
  const tasks = tasksOf(topic, step.id);
  if (!step.lesson || !tasks.length) return 0;
  // Вопрос, который так и не удался, в проценты не идёт, пока его не прошли в повторе.
  return tasks.filter((t) => t.solved || (t.parked && t.reviewed)).length / tasks.length;
}

// Задания, к которым надо вернуться: с ошибками в порциях или не решённые в повторе.
export function weakTasks(topic) {
  const kinds = new Map(stepsOf(topic).map((s) => [s.id, s.type]));
  return entries(topic, 'task').filter((t) => t.phase === 'learn' && !t.reviewed
    && (kinds.get(t.stepId) === 'review' ? t.parked : t.wrong > 0)).sort(byOrder);
}

export function nextAction(topic) {
  const steps = stepsOf(topic);
  if (!steps.length) return { type: 'plan' };
  if (!topic.diagDone) {
    const task = diagTasks(topic).find((t) => !t.tries);
    if (task) return { type: 'diag', task };
  }
  const open = steps.find((s) => !isStepDone(topic, s));
  if (open) return { type: 'step', step: open };
  const exam = lastExam(topic);
  const failed = exam?.result && !exam.result.passed && !exam.covered;
  if (weakTasks(topic).length || failed) return { type: 'makeReview' };
  if (exam && !exam.result) return { type: 'exam', exam };
  if (exam?.result?.passed && !exam.stale) return { type: 'done', exam };
  return { type: 'makeExam' };
}

// Процент освоения: порции дают 90%, последние 10% — сданный пробный экзамен.
export function mastery(topic) {
  const exam = lastExam(topic);
  if (exam?.result?.passed && !exam.stale) return 100;
  const steps = stepsOf(topic).filter((s) => s.type === 'learn');
  if (!steps.length) return 0;
  return Math.round((steps.reduce((sum, s) => sum + stepRatio(topic, s), 0) / steps.length) * 90);
}

function newTask(stepId, phase, order, variants, now) {
  return { id: uid('task'), kind: 'task', stepId, phase, order, variants, tries: 0, wrong: 0, solved: false, parked: false, at: now, updatedAt: now };
}

function newStep(type, order, title, focus, now) {
  return { id: uid('step'), kind: 'step', type, order, title, focus, known: false, lesson: null, read: false, at: now, updatedAt: now };
}

const nextOrder = (topic) => Math.max(0, ...entries(topic, 'step').map((s) => s.order)) + 1;

function addMaterial(topic, text) {
  const value = str(text);
  if (value && !topic.material.includes(value)) topic.material = [topic.material, value].filter(Boolean).join('\n\n');
}

export function applyPlan(data, topicId, response, { diagnose = true, now = Date.now(), random = Math.random } = {}) {
  const topic = findTopic(data, topicId);
  if (!topic) return;
  const raw = list(response?.steps).filter((s) => str(s?.title)).slice(0, 8);
  if (!raw.length) throw new Error('Не получилось составить план темы. Попробуй ещё раз.');
  addMaterial(topic, response.material);
  if (str(response.title) && diagnose) topic.title = str(response.title).slice(0, 80);
  let order = nextOrder(topic);
  for (const item of raw) {
    const step = newStep('learn', order, str(item.title), str(item.focus), now);
    topic.feed.push(step);
    if (diagnose) {
      list(item.check).map((t) => normalizeTask(t, random)).filter(Boolean).slice(0, 2)
        .forEach((task, i) => topic.feed.push(newTask(step.id, 'diag', order * 10 + i, [task], now)));
    }
    order += 1;
  }
  if (!diagnose) {
    // Добавили новый материал: прежний сданный экзамен его не покрывает.
    for (const exam of entries(topic, 'exam')) Object.assign(exam, { stale: true, covered: true, updatedAt: now });
  } else if (!diagTasks(topic).length) topic.diagDone = true;
  topic.updatedAt = now;
}

// Порция, по которой все проверочные задания решены верно, считается уже известной.
export function finishDiagnostic(data, topicId, now = Date.now()) {
  const topic = findTopic(data, topicId);
  if (!topic) return;
  for (const step of stepsOf(topic)) {
    const checks = tasksOf(topic, step.id, 'diag');
    if (checks.length && checks.every((t) => t.solved)) Object.assign(step, { known: true, updatedAt: now });
  }
  topic.diagDone = true;
  topic.updatedAt = now;
}

export function recordAnswer(data, topicId, taskId, correct, now = Date.now()) {
  const topic = findTopic(data, topicId);
  const task = topic?.feed.find((e) => e.id === taskId);
  if (!task) return;
  task.tries += 1;
  task.lastAt = now;
  task.updatedAt = now;
  if (correct) task.solved = true;
  else {
    task.wrong += 1;
    if (task.phase === 'learn' && task.wrong >= MAX_WRONG) task.parked = true;
  }
  if (task.phase === 'diag' && diagTasks(topic).every((t) => t.tries)) finishDiagnostic(data, topicId, now);
}

export function normalizeLesson(response, random = Math.random) {
  const lesson = {
    points: list(response?.points).map((p) => ({ title: str(p?.title), text: str(p?.text) })).filter((p) => p.text).slice(0, 4),
    keyPoint: str(response?.keyPoint),
    glossary: list(response?.glossary).map((g) => ({ term: str(g?.term), translation: str(g?.translation) })).filter((g) => g.term && g.translation),
  };
  const tasks = list(response?.tasks).map((item) => {
    const main = normalizeTask(item?.main || item, random);
    const retry = normalizeTask(item?.retry, random);
    return main ? [main, retry].filter(Boolean) : retry ? [retry] : null;
  }).filter(Boolean).slice(0, 10);
  if (!lesson.points.length || !tasks.length) throw new Error('Репетитор прислал неполную порцию. Попробуй ещё раз.');
  return { lesson, tasks };
}

export function applyLesson(data, topicId, stepId, response, now = Date.now(), random = Math.random) {
  const topic = findTopic(data, topicId);
  const step = topic?.feed.find((e) => e.id === stepId);
  if (!step || step.lesson) return null;
  const { lesson, tasks } = normalizeLesson(response, random);
  Object.assign(step, { lesson, updatedAt: now });
  tasks.forEach((variants, i) => topic.feed.push(newTask(step.id, 'learn', i, variants, now)));
  return lesson;
}

export function markRead(data, topicId, stepId, now = Date.now()) {
  const step = findTopic(data, topicId)?.feed.find((e) => e.id === stepId);
  if (step) Object.assign(step, { read: true, updatedAt: now });
}

// Что именно не получилось — для генерации повтора.
export function mistakesSummary(topic) {
  const lines = weakTasks(topic).map((t) => `- ${t.variants[0].question} → правильно: ${correctText(t.variants[0])} (ошибок: ${t.wrong})`);
  const exam = lastExam(topic);
  if (exam?.result && !exam.covered) {
    exam.result.details.forEach((d, i) => {
      if (!d.ok) lines.push(`- Экзамен: ${exam.questions[i]?.text} → правильно: ${d.correct || d.feedback}`);
    });
    for (const weak of exam.result.weakTopics) lines.push(`- Слабое место: ${weak}`);
  }
  return lines.join('\n');
}

export function applyReview(data, topicId, response, now = Date.now(), random = Math.random) {
  const topic = findTopic(data, topicId);
  if (!topic) return;
  const { lesson, tasks } = normalizeLesson(response, random);
  const sources = weakTasks(topic);
  const exam = lastExam(topic);
  const step = newStep('review', nextOrder(topic), 'Повтор ошибок', '', now);
  step.lesson = lesson;
  topic.feed.push(step);
  tasks.forEach((variants, i) => topic.feed.push(newTask(step.id, 'learn', i, variants, now)));
  for (const task of sources) Object.assign(task, { reviewed: true, updatedAt: now });
  if (exam?.result) Object.assign(exam, { covered: true, updatedAt: now });
}

export function applyExam(data, topicId, response, now = Date.now()) {
  const topic = findTopic(data, topicId);
  if (!topic) return;
  const questions = list(response?.questions).filter((q) => str(q?.text)).slice(0, 8)
    .map((q) => ({ text: str(q.text), points: Number(q.points) || 1 }));
  if (!questions.length) throw new Error('Не получилось составить экзамен. Попробуй ещё раз.');
  topic.feed.push({ id: uid('exam'), kind: 'exam', questions, result: null, at: now, updatedAt: now });
}

export const parseScore = (value) => {
  const n = Number(String(value ?? '').replace(',', '.'));
  return value !== null && value !== undefined && value !== '' && Number.isFinite(n) ? Math.round(Math.min(10, Math.max(0, n)) * 10) / 10 : null;
};

export function normalizeGrade(response, questions) {
  const score = parseScore(response?.score);
  if (score === null) throw new Error('Не удалось получить оценку. Попробуй сдать ещё раз.');
  const details = list(response.details);
  return {
    score,
    passed: score >= PASS_SCORE,
    summary: str(response.summary),
    weakTopics: [].concat(response.weakTopics || []).map(str).filter(Boolean),
    details: questions.map((_, i) => {
      const d = details.find((x) => Number(x?.q) === i + 1) || {};
      return { ok: d.ok === true, feedback: str(d.feedback), correct: str(d.correct) };
    }),
  };
}

export function applyExamResult(data, topicId, examId, response, answers, now = Date.now()) {
  const exam = findTopic(data, topicId)?.feed.find((e) => e.id === examId);
  if (!exam || exam.result) return;
  exam.result = { ...normalizeGrade(response, exam.questions), answers };
  exam.updatedAt = now;
}

export function addQuestion(data, topicId, question, answer, now = Date.now()) {
  findTopic(data, topicId)?.feed.push({ id: uid('qa'), kind: 'qa', question, answer, at: now, updatedAt: now });
}

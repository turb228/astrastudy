// Все обращения к ИИ: что отправить и куда сохранить ответ.
import { store, runtime, toast, withBusy, go, openModal, refresh } from './app.js';
import { callGemini, splitBySize } from './core/gemini.js';
import * as prompts from './core/prompts.js';
import * as path from './core/path.js';
import { addCards, addMemory } from './core/actions.js';
import { uid } from './core/model.js';

const ask = (options) => callGemini({ apiKey: store.local.apiKey.trim(), model: store.local.model, ...options });

const thumbs = (photos) => photos.map((p) => p.thumb);
const fromThumb = (url) => ({ mimeType: url.slice(5, url.indexOf(';')), base64: url.split(',')[1] });

// Очень большую пачку фото сначала переписываем по частям в текст.
async function fitPhotos(photos) {
  const batches = splitBySize(photos);
  if (batches.length <= 1) return { images: photos, transcript: '' };
  const texts = [];
  for (const batch of batches) texts.push(await ask({ ...prompts.transcribePrompt, images: batch, json: false }));
  return { images: [], transcript: texts.join('\n\n') };
}

/* ---------- Темы ---------- */

export const topicKey = (topicId) => `topic:${topicId}`;

const need = (topicId) => {
  const topic = path.findTopic(store.data, topicId);
  if (!topic) throw new Error('Тема не найдена: возможно, её удалили на другом устройстве.');
  return topic;
};

function remember(topic, note) {
  if (typeof note === 'string' && note.trim().length > 4 && store.update((d) => addMemory(d, topic.subjectId, note))) {
    toast('🧠 Репетитор запомнил, как тебе проще');
  }
}

export function startTopic({ photos = [], ...options }) {
  const topic = store.update((data) => path.createTopic(data, { ...options, photos: thumbs(photos) }));
  // Оригиналы фото есть только пока открыта вкладка; после перезагрузки остаются миниатюры.
  if (photos.length) runtime.photos.set(topic.id, photos);
  go('lesson', { activeTopicId: topic.id });
  return topic;
}

export function buildPlan(topicId) {
  return withBusy(topicKey(topicId), 'Читаю материал и строю твой путь…', async () => {
    const photos = runtime.photos.get(topicId) || need(topicId).photos.map(fromThumb);
    const { images, transcript } = await fitPhotos(photos);
    const topic = need(topicId);
    const input = transcript ? { ...topic, material: [topic.material, transcript].filter(Boolean).join('\n\n') } : topic;
    const response = await ask({ ...prompts.planPrompt(store.data, input), images });
    if (transcript) response.material = [transcript, response.material].filter(Boolean).join('\n\n');
    store.update((d) => path.applyPlan(d, topicId, response));
    runtime.photos.delete(topicId);
  });
}

export function addMaterial(topicId, text, photos) {
  return withBusy(topicKey(topicId), 'Добавляю новый материал в путь…', async () => {
    const { images, transcript } = await fitPhotos(photos);
    const addition = [text, transcript].filter(Boolean).join('\n\n');
    const response = await ask({ ...prompts.planPrompt(store.data, need(topicId), { diagnose: false, addition }), images });
    if (!response.material) response.material = addition;
    store.update((d) => {
      path.applyPlan(d, topicId, response, { diagnose: false });
      const topic = path.findTopic(d, topicId);
      if (topic) topic.photos = [...topic.photos, ...thumbs(photos)];
    });
    toast('Новые порции добавлены в путь', 'success');
  });
}

function saveGlossary(topic, lesson) {
  if (lesson?.glossary.length) {
    store.update((d) => addCards(d, topic.subjectId, lesson.glossary.map((g) => ({ front: g.term, back: g.translation }))));
  }
}

export function buildLesson(topicId, stepId) {
  return withBusy(topicKey(topicId), 'Готовлю следующую порцию…', async () => {
    const topic = need(topicId);
    const step = topic.feed.find((e) => e.id === stepId);
    if (!step || step.lesson) return;
    const response = await ask(prompts.lessonPrompt(store.data, topic, step));
    const lesson = store.update((d) => path.applyLesson(d, topicId, stepId, response));
    saveGlossary(topic, lesson);
    remember(topic, response.profileNote);
  });
}

export function buildReview(topicId) {
  return withBusy(topicKey(topicId), 'Собираю повтор по твоим ошибкам…', async () => {
    const topic = need(topicId);
    const response = await ask(prompts.reviewPrompt(store.data, topic));
    store.update((d) => path.applyReview(d, topicId, response));
    remember(topic, response.profileNote);
  });
}

export function buildExam(topicId) {
  return withBusy(topicKey(topicId), 'Составляю пробный экзамен…', async () => {
    const response = await ask(prompts.topicExamPrompt(store.data, need(topicId)));
    store.update((d) => path.applyExam(d, topicId, response));
  });
}

export function gradeTopicExam(topicId, examId, answers) {
  return withBusy(topicKey(topicId), 'Проверяю экзамен…', async () => {
    const topic = need(topicId);
    const exam = topic.feed.find((e) => e.id === examId);
    if (!exam || exam.result) return;
    const response = await ask(prompts.examGradePrompt(store.data, {
      subjectId: topic.subjectId, lang: topic.examLang, material: topic.material,
      questions: exam.questions.map((q, i) => ({ ...q, answer: answers[i] || '' })),
    }));
    store.update((d) => path.applyExamResult(d, topicId, examId, response, exam.questions.map((_, i) => answers[i] || '')));
  });
}

export function askTutor(topicId, question, task, photos = []) {
  return withBusy(`ask:${topicId}`, 'Репетитор отвечает…', async () => {
    const answer = await ask({ ...prompts.askPrompt(store.data, need(topicId), question, task), images: photos, json: false });
    store.update((d) => path.addQuestion(d, topicId, question || 'Вопрос по фото', answer));
  });
}

export function showCheatSheet(topicId) {
  const topic = path.findTopic(store.data, topicId);
  const state = { text: '', error: '' };
  openModal(`⚡ Шпаргалка: ${topic.title}`, () => state);
  const modal = runtime.modal;
  modal.kind = 'markdown';
  const load = async () => {
    try {
      state.text = await ask({ ...prompts.cheatSheetPrompt(store.data, topic), json: false });
    } catch (e) {
      state.error = e.message;
    }
    if (runtime.modal === modal) refresh();
  };
  load();
}

/* ---------- Конспекты ---------- */

export function saveNote(subjectId, text, photos) {
  return withBusy('note', 'Распознаю и структурирую конспект…', async () => {
    const { images, transcript } = await fitPhotos(photos);
    const input = [text, transcript].filter(Boolean).join('\n\n');
    const today = new Date().toLocaleDateString('ru-RU');
    let title = text.split('\n')[0].slice(0, 60) || `Конспект ${today}`;
    let summary = input;
    // Короткую заметку без фото сохраняем как есть, не тратя запрос.
    if (photos.length || text.length > 80) {
      const res = await ask({ ...prompts.notePrompt(store.data, subjectId, input), images });
      if (!res?.summary) throw new Error('Не удалось составить выжимку. Попробуй ещё раз.');
      title = String(res.title || title);
      summary = String(res.summary);
    }
    store.update((data) => {
      const now = Date.now();
      data.notes.unshift({ id: uid('note'), subjectId, title, summary, photos: thumbs(photos), archiveId: null, createdAt: now, updatedAt: now });
    });
    toast('Конспект сохранён', 'success');
  });
}

/* ---------- Домашка ---------- */

const addHomeworkMessage = (subjectId, role, text, photos = []) => store.update((data) => {
  const now = Date.now();
  data.hwMessages.push({ id: uid('hw'), subjectId, role, text, photos, createdAt: now, updatedAt: now });
});

export function askHomework(subjectId, mode, text, photos = []) {
  if (runtime.busy.has(`hw:${subjectId}`)) return false;
  addHomeworkMessage(subjectId, 'user', text, thumbs(photos));
  // Репетитору нужно видеть задание на каждом шаге, а не только в первом сообщении.
  if (photos.length) runtime.photos.set(`hw:${subjectId}`, photos);
  return replyHomework(subjectId, mode);
}

export function replyHomework(subjectId, mode) {
  return withBusy(`hw:${subjectId}`, mode === 'solve' ? 'Решаю и объясняю…' : 'Думаю над подсказкой…', async () => {
    const messages = store.data.hwMessages.filter((m) => m.subjectId === subjectId);
    if (!messages.length) return;
    const lastPhotos = [...messages].reverse().find((m) => m.photos?.length)?.photos || [];
    const images = runtime.photos.get(`hw:${subjectId}`) || lastPhotos.map(fromThumb);
    const reply = await ask({ ...prompts.homeworkPrompt(store.data, subjectId, mode, messages), images, json: false });
    addHomeworkMessage(subjectId, 'tutor', reply);
  });
}

export function checkHomework(subjectId, photos, comment) {
  return withBusy('check', 'Проверяю тетрадь…', async () => {
    if (splitBySize(photos).length > 1) throw new Error('Слишком много страниц за один раз. Раздели на две проверки.');
    const res = await ask({ ...prompts.homeworkCheckPrompt(store.data, subjectId, comment), images: photos });
    if (!Array.isArray(res?.items)) throw new Error('Не удалось разобрать результат проверки. Попробуй ещё раз.');
    const added = store.update((data) => {
      const now = Date.now();
      data.hwChecks.unshift({
        id: uid('chk'), subjectId, score: path.parseScore(res.score), verdict: String(res.verdict || ''),
        items: res.items.map((i) => ({ task: String(i?.task || 'Задание'), ok: i?.ok === true, comment: String(i?.comment || '') })),
        photos: thumbs(photos), createdAt: now, updatedAt: now,
      });
      return addCards(data, subjectId, res.mistakeCards, now);
    });
    toast(added ? `Проверено. Карточек по ошибкам: ${added}` : 'Тетрадь проверена', 'success');
  });
}

/* ---------- Тренировки ---------- */

export function generateCards(topicId) {
  return withBusy('cards', 'Генерирую карточки…', async () => {
    const topic = need(topicId);
    const res = await ask(prompts.cardsPrompt(store.data, topic));
    const added = store.update((data) => addCards(data, topic.subjectId, res?.cards));
    toast(added ? `Добавлено карточек: ${added}` : 'Новых карточек не получилось', added ? 'success' : 'info');
  });
}

export const EXAM_MINUTES = { 5: 15, 8: 25, 12: 40 };

export function startExam({ subjectId, count, lang, material, photos = [] }) {
  return withBusy('exam', 'Составляю вариант контрольной…', async () => {
    const { images, transcript } = await fitPhotos(photos);
    const fullMaterial = [material, transcript].filter(Boolean).join('\n\n');
    const res = await ask({ ...prompts.examPrompt(store.data, { subjectId, count, lang, material: fullMaterial }), images });
    const questions = (Array.isArray(res?.questions) ? res.questions : [])
      .filter((q) => q?.text).slice(0, count)
      .map((q) => ({ text: String(q.text), points: Number(q.points) || 1, answer: '' }));
    if (!questions.length) throw new Error('Не получилось составить вопросы. Попробуй ещё раз.');
    store.setLocal({
      exam: {
        id: uid('exam'), subjectId, lang, material: fullMaterial, questions,
        title: String(res.title || 'Пробная контрольная'),
        deadline: Date.now() + EXAM_MINUTES[count] * 60_000,
      },
    });
  });
}

export function submitExam() {
  return withBusy('grade', 'Проверяю контрольную…', async () => {
    const exam = store.local.exam;
    if (!exam) return;
    const res = await ask(prompts.examGradePrompt(store.data, exam));
    const grade = path.normalizeGrade(res, exam.questions);
    store.update((data) => {
      const now = Date.now();
      data.exams.unshift({
        id: exam.id, subjectId: exam.subjectId, lang: exam.lang, title: exam.title,
        score: grade.score, summary: grade.summary, weakTopics: grade.weakTopics,
        questions: exam.questions.map((q, i) => ({ ...q, ...grade.details[i] })),
        createdAt: now, updatedAt: now,
      });
    });
    store.setLocal({ exam: null });
    runtime.drafts.set('examResult', exam.id);
    refresh();
  });
}

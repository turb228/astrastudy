import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyData } from '../js/core/model.js';
import * as path from '../js/core/path.js';
import { DEMO_TOPIC, DEMO_PLAN, DEMO_LESSONS } from './fixtures.js';

const fresh = () => {
  const data = emptyData();
  const topic = path.createTopic(data, DEMO_TOPIC, 1000);
  return { data, id: topic.id, topic: () => path.findTopic(data, topic.id) };
};
const answer = (ctx, entry, ok) => path.recordAnswer(ctx.data, ctx.id, entry.id, ok);

test('новая тема без плана просит построить путь', () => {
  const ctx = fresh();
  assert.equal(path.nextAction(ctx.topic()).type, 'plan');
  assert.equal(path.mastery(ctx.topic()), 0);
});

test('план без порций — понятная ошибка, а не пустая тема', () => {
  const ctx = fresh();
  assert.throws(() => path.applyPlan(ctx.data, ctx.id, { steps: [] }), /план/);
});

test('проверка знаний: верно решённая порция считается известной', () => {
  const ctx = fresh();
  path.applyPlan(ctx.data, ctx.id, DEMO_PLAN, { now: 2000 });
  const [first, second] = path.diagTasks(ctx.topic());
  assert.equal(path.nextAction(ctx.topic()).type, 'diag');
  answer(ctx, first, true);
  assert.equal(ctx.topic().diagDone, false);
  answer(ctx, second, false);
  assert.equal(ctx.topic().diagDone, true);
  const [s1, s2] = path.stepsOf(ctx.topic());
  assert.equal(s1.known, true);
  assert.equal(s2.known, false);
  const action = path.nextAction(ctx.topic());
  assert.equal(action.type, 'step');
  assert.equal(action.step.id, s2.id);
  // одна известная порция из двух: проценты уже не нулевые
  assert.equal(path.mastery(ctx.topic()), 45);
});

test('ошибка возвращает вопрос в другой формулировке, три ошибки отправляют в повтор', () => {
  const ctx = fresh();
  path.applyPlan(ctx.data, ctx.id, DEMO_PLAN);
  path.finishDiagnostic(ctx.data, ctx.id);
  const step = path.stepsOf(ctx.topic())[0];
  path.applyLesson(ctx.data, ctx.id, step.id, DEMO_LESSONS[0], 3000, () => 0.3);
  const tasks = path.tasksOf(ctx.topic(), step.id);
  assert.equal(tasks.length, 4);

  const hard = tasks[0];
  const original = path.taskVariant(hard).question;
  answer(ctx, hard, false);
  assert.notEqual(path.taskVariant(hard).question, original, 'после ошибки задание звучит по-другому');
  // сразу после ошибки вопрос не идёт следующим, если есть ещё нерешённые
  assert.notEqual(path.nextTask(ctx.topic(), step.id).id, hard.id);

  answer(ctx, hard, false);
  answer(ctx, hard, false);
  assert.equal(hard.parked, true);
  for (const t of tasks.slice(1)) answer(ctx, t, true);
  assert.equal(path.isStepDone(ctx.topic(), step), true);
  assert.equal(path.weakTasks(ctx.topic()).length, 1);
  // повтор ошибок наступает после всех порций, а не посреди темы
  assert.equal(path.nextAction(ctx.topic()).type, 'step');
  assert.equal(path.nextAction(ctx.topic()).step.order, step.order + 1);
});

test('весь путь: порции → повтор → экзамен → тема закрыта', () => {
  const ctx = fresh();
  path.applyPlan(ctx.data, ctx.id, DEMO_PLAN);
  path.finishDiagnostic(ctx.data, ctx.id);
  path.stepsOf(ctx.topic()).forEach((s, i) => path.applyLesson(ctx.data, ctx.id, s.id, DEMO_LESSONS[i]));

  for (const step of path.stepsOf(ctx.topic())) {
    for (let guard = 0; guard < 40 && path.nextTask(ctx.topic(), step.id); guard += 1) {
      answer(ctx, path.nextTask(ctx.topic(), step.id), step.order === 1 && guard === 0 ? false : true);
    }
  }
  // одна ошибка в порции — нужен повтор
  assert.equal(path.nextAction(ctx.topic()).type, 'makeReview');
  assert.match(path.mistakesSummary(ctx.topic()), /правильно/);

  path.applyReview(ctx.data, ctx.id, DEMO_LESSONS[0]);
  const review = path.stepsOf(ctx.topic()).find((s) => s.type === 'review');
  assert.ok(review);
  assert.equal(path.nextAction(ctx.topic()).step.id, review.id);
  while (path.nextTask(ctx.topic(), review.id)) answer(ctx, path.nextTask(ctx.topic(), review.id), true);

  assert.equal(path.nextAction(ctx.topic()).type, 'makeExam');
  assert.equal(path.mastery(ctx.topic()), 90);
  path.applyExam(ctx.data, ctx.id, { questions: [{ text: '¿Qué es una célula?', points: 2 }, { text: 'Funciones del núcleo', points: 2 }] });
  const exam = path.lastExam(ctx.topic());
  assert.equal(path.nextAction(ctx.topic()).type, 'exam');

  path.applyExamResult(ctx.data, ctx.id, exam.id, { score: '5,5', details: [{ q: 1, ok: false, correct: 'unidad básica' }], weakTopics: ['núcleo'] }, ['a', 'b']);
  assert.equal(exam.result.passed, false);
  assert.equal(path.nextAction(ctx.topic()).type, 'makeReview');
  path.applyReview(ctx.data, ctx.id, DEMO_LESSONS[1]);
  assert.equal(exam.covered, true);
  const second = path.stepsOf(ctx.topic()).filter((s) => s.type === 'review')[1];
  while (path.nextTask(ctx.topic(), second.id)) answer(ctx, path.nextTask(ctx.topic(), second.id), true);

  assert.equal(path.nextAction(ctx.topic()).type, 'makeExam');
  path.applyExam(ctx.data, ctx.id, { questions: [{ text: 'q', points: 1 }] });
  const retake = path.lastExam(ctx.topic());
  path.applyExamResult(ctx.data, ctx.id, retake.id, { score: 8, details: [{ q: 1, ok: true }] }, ['x']);
  assert.equal(path.nextAction(ctx.topic()).type, 'done');
  assert.equal(path.mastery(ctx.topic()), 100);
});

test('новый материал сбрасывает сданный экзамен и добавляет порции без проверки', () => {
  const ctx = fresh();
  path.applyPlan(ctx.data, ctx.id, DEMO_PLAN);
  path.finishDiagnostic(ctx.data, ctx.id);
  path.stepsOf(ctx.topic()).forEach((s) => { s.known = true; });
  path.applyExam(ctx.data, ctx.id, { questions: [{ text: 'q', points: 1 }] });
  const exam = path.lastExam(ctx.topic());
  path.applyExamResult(ctx.data, ctx.id, exam.id, { score: 9, details: [{ q: 1, ok: true }] }, ['x']);
  assert.equal(path.nextAction(ctx.topic()).type, 'done');

  path.applyPlan(ctx.data, ctx.id, { material: 'новые слова', steps: [{ title: 'Новая порция', focus: 'x' }] }, { diagnose: false });
  assert.equal(path.diagTasks(ctx.topic()).length, 2, 'проверочных заданий не прибавилось');
  assert.match(ctx.topic().material, /новые слова/);
  assert.equal(path.nextAction(ctx.topic()).type, 'step');
  assert.ok(path.mastery(ctx.topic()) < 100);
});

test('неполная порция от модели отклоняется', () => {
  assert.throws(() => path.normalizeLesson({ points: [], tasks: [] }), /неполную/);
  assert.throws(() => path.normalizeLesson({ points: [{ text: 'x' }], tasks: [{ main: { type: 'choice', question: 'q', options: ['a'], correct: 0 } }] }), /неполную/);
});

test('оценка: запятая, границы, отсутствие значения', () => {
  assert.equal(path.parseScore('7,5'), 7.5);
  assert.equal(path.parseScore(14), 10);
  assert.equal(path.parseScore(null), null);
  assert.equal(path.parseScore(''), null);
  assert.throws(() => path.normalizeGrade({ score: 'отлично' }, []), /оценку/);
});

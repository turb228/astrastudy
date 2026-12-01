import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTask, checkTask, checkInput, correctText } from '../js/core/tasks.js';

const middle = () => 0.5;

test('choice: верный вариант переживает перемешивание', () => {
  const task = normalizeTask({ type: 'choice', question: 'q', options: ['верно', 'a', 'b', 'c'], correct: 0 }, middle);
  assert.equal(task.options[task.correct], 'верно');
  assert.equal(checkTask(task, task.correct), 'ok');
  assert.equal(checkTask(task, (task.correct + 1) % 4), 'wrong');
});

test('choice: битые задания отклоняются', () => {
  const bad = [
    { type: 'choice', question: 'q', options: ['a'], correct: 0 },
    { type: 'choice', question: 'q', options: ['a', 'b'], correct: 5 },
    { type: 'choice', question: 'q', options: ['a', 'a'], correct: 0 },
    { type: 'choice', question: '', options: ['a', 'b'], correct: 0 },
    { type: 'unknown', question: 'q' },
    null,
  ];
  for (const raw of bad) assert.equal(normalizeTask(raw), null);
});

test('truefalse принимает true и "false" строкой', () => {
  assert.equal(normalizeTask({ type: 'truefalse', question: 'q', correct: 'false' }).correct, false);
  assert.equal(normalizeTask({ type: 'truefalse', question: 'q', correct: 'да' }), null);
  assert.equal(checkTask({ type: 'truefalse', correct: true }, true), 'ok');
});

test('input: регистр, пробелы, запятая в числе, русская ё', () => {
  const task = { answer: '6,02', accept: [] };
  assert.equal(checkInput(task, ' 6.02 '), 'ok');
  assert.equal(checkInput({ answer: 'Все' }, 'всё'), 'ok');
  assert.equal(checkInput({ answer: 'el núcleo', accept: ['núcleo'] }, 'NÚCLEO.'), 'ok');
  assert.equal(checkInput({ answer: 'n = m / M' }, 'n=m/M'), 'ok');
});

test('input: ошибка только в ударении отмечается отдельно, ñ и ü не стираются', () => {
  assert.equal(checkInput({ answer: 'canción' }, 'cancion'), 'accent');
  assert.equal(checkInput({ answer: 'año' }, 'ano'), 'wrong');
  assert.equal(checkInput({ answer: 'cinco' }, ''), 'wrong');
  assert.equal(checkInput({ answer: 'go / goes' }, 'goes'), 'ok');
  assert.equal(checkInput({ answer: '1/2' }, '1'), 'wrong');
});

test('order: перемешанные части никогда не совпадают с ответом', () => {
  const task = normalizeTask({ type: 'order', question: 'q', tokens: ['a', 'b', 'c'] }, () => 0);
  assert.notDeepEqual(task.mixed, task.tokens);
  assert.equal(checkTask(task, ['a', 'b', 'c']), 'ok');
  assert.equal(checkTask(task, ['b', 'a', 'c']), 'wrong');
  assert.equal(correctText(task), 'a b c');
});

test('match: нужны разные левые части; ошибки при соединении = неверно', () => {
  const pairs = [{ left: 'a', right: '1' }, { left: 'b', right: '2' }];
  const task = normalizeTask({ type: 'match', question: 'q', pairs }, middle);
  assert.equal(task.rights.length, 2);
  assert.equal(checkTask(task, 0), 'ok');
  assert.equal(checkTask(task, 2), 'wrong');
  assert.equal(normalizeTask({ type: 'match', question: 'q', pairs: [pairs[0], pairs[0]] }), null);
});

test('«Не знаю» (null) всегда неверно', () => {
  assert.equal(checkTask({ type: 'input', answer: 'x', accept: [] }, null), 'wrong');
});

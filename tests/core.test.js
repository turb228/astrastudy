import test from 'node:test';
import assert from 'node:assert/strict';
import { repairJson, parseModelJson } from '../js/core/json.js';
import { markdownToHtml, inlineToHtml, escapeHtml, isPlainWord } from '../js/core/markdown.js';
import { callGemini, splitBySize, AUTO_MODELS } from '../js/core/gemini.js';
import { migrateLegacy, normalizeData, emptyData, hashId, DATA_VERSION, examLangFor, ensureUsedSubjects, subjectById, visibleSubjects } from '../js/core/model.js';
import { createStore, KEYS } from '../js/core/store.js';

/* ---------- JSON от модели ---------- */

test('LaTeX в JSON: \\frac, \\times, \\neq не превращаются в служебные символы', () => {
  const raw = '{"text": "$\\frac{m}{M}$ и $a \\times b \\neq c$ и \\text{г}"}';
  assert.equal(parseModelJson(raw).text, '$\\frac{m}{M}$ и $a \\times b \\neq c$ и \\text{г}');
});

test('обычные переносы и экранирование не портятся', () => {
  assert.equal(parseModelJson('{"a": "строка\\nвторая \\"в кавычках\\" \\\\ слэш"}').a, 'строка\nвторая "в кавычках" \\ слэш');
  assert.equal(parseModelJson('{"a": "\\u0041"}').a, 'A');
});

test('сырые переводы строк внутри строки и ```json-обёртка', () => {
  assert.equal(parseModelJson('```json\n{"a": "один\nдва"}\n```').a, 'один\nдва');
  assert.equal(parseModelJson('Вот ответ: {"a": 1} Готово').a, 1);
});

test('мусор вместо JSON даёт понятную ошибку', () => {
  assert.throws(() => parseModelJson('это не json'), /повреждённый/);
  assert.equal(repairJson('"\\c"'), '"\\\\c"');
});

/* ---------- Markdown ---------- */

const fakeMath = (tex, display) => `<m${display ? ' d' : ''}>${tex}</m>`;
const md = (text) => markdownToHtml(text, { renderMath: fakeMath });

test('markdown: HTML из текста модели экранируется', () => {
  const out = md('<script>alert(1)</script> **жирный** <img src=x onerror=alert(1)>');
  assert.ok(!out.includes('<script'));
  assert.ok(!out.includes('<img'));
  assert.match(out, /<strong>жирный<\/strong>/);
  assert.equal(escapeHtml('<a href="x">'), '&lt;a href=&quot;x&quot;&gt;');
});

test('markdown: таблицы, списки, заголовки', () => {
  const table = md('| A | B |\n|---|---|\n| 1 | 2 |');
  assert.match(table, /<table>.*<th>A<\/th>.*<td>2<\/td>/s);
  assert.match(md('- раз\n- два'), /<ul><li>раз<\/li><li>два<\/li><\/ul>/);
  assert.match(md('1. а\n2. б'), /<ol>/);
  assert.match(md('## Заголовок'), /<h4>Заголовок<\/h4>/);
});

test('markdown: формулы доходят до KaTeX, деньги и слова — нет', () => {
  assert.match(md('Формула $n = \\frac{m}{M}$ тут'), /<m>n = \\frac\{m\}\{M\}<\/m>/);
  assert.match(md('$$x^2$$'), /<m d>x\^2<\/m>/);
  assert.ok(!md('Стоит $5 и $10 всего').includes('<m>'), 'цены не считаются формулой');
  assert.equal(md('окончание $-ed$ у глаголов'), '<p>окончание -ed у глаголов</p>');
  assert.ok(isPlainWord('-ed') && isPlainWord('\\text{слово}') && !isPlainWord('x^2') && !isPlainWord('x'));
});

test('markdown: код и формулы внутри таблиц не ломают разметку', () => {
  assert.match(md('`a < b`'), /<code>a &lt; b<\/code>/);
  assert.match(md('| f | v |\n|---|---|\n| $a|b$ | 1 |'), /<m>a\|b<\/m>/);
  assert.equal(inlineToHtml('**а** $x$', { renderMath: fakeMath }), '<strong>а</strong> <m>x</m>');
});

/* ---------- Gemini ---------- */

const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
const okBody = (text) => ({ candidates: [{ content: { parts: [{ text }] } }] });

test('Gemini: ключ идёт в заголовке, не в адресе', async () => {
  let seen;
  const out = await callGemini({ apiKey: 'SECRET', prompt: 'p', fetchFn: async (url, options) => { seen = { url, options }; return reply(200, okBody('{"a":1}')); } });
  assert.deepEqual(out, { a: 1 });
  assert.ok(!seen.url.includes('SECRET'));
  assert.equal(seen.options.headers['x-goog-api-key'], 'SECRET');
  assert.ok(seen.url.includes(AUTO_MODELS[0]));
});

test('Gemini: в режиме «Авто» недоступная модель заменяется следующей', async () => {
  const tried = [];
  const out = await callGemini({
    apiKey: 'k', prompt: 'p', json: false,
    fetchFn: async (url) => { tried.push(url); return tried.length === 1 ? reply(404, { error: { message: 'gone' } }) : reply(200, okBody('привет')); },
  });
  assert.equal(out, 'привет');
  assert.equal(tried.length, 2);
  assert.ok(tried[1].includes(AUTO_MODELS[1]));
});

test('Gemini: неверный ключ не перебирает модели и объясняет причину', async () => {
  let calls = 0;
  await assert.rejects(callGemini({ apiKey: 'bad', prompt: 'p', fetchFn: async () => { calls += 1; return reply(403, { error: { message: 'denied' } }); } }), /Ключ Gemini/);
  assert.equal(calls, 1);
  await assert.rejects(callGemini({ apiKey: '', prompt: 'p' }), /ключ/i);
});

test('Gemini: пустой ответ и сетевая ошибка', async () => {
  await assert.rejects(callGemini({ apiKey: 'k', prompt: 'p', fetchFn: async () => reply(200, { candidates: [{ finishReason: 'SAFETY' }] }) }), /SAFETY/);
  await assert.rejects(callGemini({ apiKey: 'k', prompt: 'p', fetchFn: async () => { throw new TypeError('fetch failed'); } }), /интернет/);
});

test('Gemini: зависшая модель заменяется следующей, но не бесконечно', async () => {
  const hang = () => { const e = new Error('aborted'); e.name = 'AbortError'; throw e; };
  const tried = [];
  const out = await callGemini({ apiKey: 'k', prompt: 'p', json: false, fetchFn: async (url) => { tried.push(url); if (tried.length === 1) hang(); return reply(200, okBody('ок')); } });
  assert.equal(out, 'ок');
  assert.equal(tried.length, 2);

  let calls = 0;
  await assert.rejects(callGemini({ apiKey: 'k', prompt: 'p', fetchFn: async () => { calls += 1; hang(); } }), /слишком долго/);
  assert.equal(calls, 2, 'после двух зависаний подряд сдаёмся');
});

test('большая пачка фото делится на части по размеру', () => {
  const img = (n) => ({ base64: 'x'.repeat(n) });
  const batches = splitBySize([img(6), img(6), img(6), img(2)], 14);
  assert.deepEqual(batches.map((b) => b.length), [2, 2]);
  assert.deepEqual(splitBySize([], 14), []);
});

/* ---------- перенос данных из версии 3.x ---------- */

const LEGACY = {
  settings: { grade: '4º ESO', apiKey: 'SECRET', hiddenSubjects: ['lat'], customSubjects: [{ id: 'sub_1', name: 'Música', icon: '📚' }] },
  learnerProfiles: { fyq: ['Любит аналогии'] },
  sessions: [{
    id: 's1', subjectId: 'fyq', title: 'Моль', explainLang: 'RU', examLang: 'ES', daysLeft: 3, sourceSummary: 'n = m / M',
    goals: [{ id: 'g1', title: 'цель', status: 'active' }],
    feed: [
      { id: 'm1', role: 'user', text: 'привет', photoUrl: 'data:image/jpeg;base64,AAAA' },
      { id: 'm2', role: 'tutor', card: { type: 'lesson', title: 'Что такое моль', body: 'Упаковка частиц', keyTakeaway: 'Счётная единица' } },
    ],
    createdAt: '2026-11-25T10:00:00.000Z',
  }],
  collector: { mat: { active: [{ id: 'n1', date: '25.11.2026', title: 'Дроби', summary: 'a/b' }], archive: [{ id: 'a1', title: 'Контрольная', date: '20.11.2026', notes: [{ id: 'n0', date: '20.11.2026', title: 'Старое', summary: 'x' }] }] } },
  flashcards: [{ id: 'c1', subjectId: 'mat', front: 'q', back: 'a', level: 2 }],
  homework: { subjectId: 'mat', messages: [{ role: 'user', text: 'помоги' }, { role: 'tutor', text: 'давай' }], gradeResult: '<div>8 / 10</div>' },
  lastModified: '2026-11-25T12:00:00.000Z',
};

test('перенос: темы, конспекты, архив, карточки, память, домашка и свои предметы сохраняются', () => {
  const data = migrateLegacy(structuredClone(LEGACY));
  assert.equal(data.version, DATA_VERSION);
  assert.equal(data.settings.grade, '4º ESO');
  assert.deepEqual(data.settings.hiddenSubjects, ['lat']);
  assert.equal(data.subjects[0].name, 'Música');
  assert.equal(data.memory[0].text, 'Любит аналогии');
  assert.equal(data.sessions[0].id, 's1');
  assert.match(data.sessions[0].material, /n = m \/ M/);
  assert.match(data.sessions[0].material, /Упаковка частиц/, 'то, чему учили, стало материалом');
  assert.equal(data.sessions[0].photos.length, 1);
  assert.deepEqual(data.sessions[0].feed, []);
  assert.deepEqual(data.notes.map((n) => [n.id, n.archiveId]).sort(), [['n0', 'a1'], ['n1', null]]);
  assert.equal(data.archives[0].title, 'Контрольная');
  assert.equal(data.cards[0].level, 2);
  assert.deepEqual(data.hwMessages.map((m) => m.role), ['user', 'tutor']);
  assert.match(data.hwChecks[0].verdict, /8 \/ 10/);
  assert.ok(!JSON.stringify(data).includes('SECRET'), 'ключ API не переносится в синхронизируемые данные');
});

test('перенос детерминирован: два устройства получают одни и те же id', () => {
  const a = migrateLegacy(structuredClone(LEGACY));
  const b = migrateLegacy(structuredClone(LEGACY));
  assert.deepEqual(a.hwMessages.map((m) => m.id), b.hwMessages.map((m) => m.id));
  assert.equal(hashId('mem', 'x'), hashId('mem', 'x'));
});

test('нормализация отбрасывает чужое и битое', () => {
  assert.deepEqual(normalizeData(null), emptyData());
  assert.deepEqual(normalizeData({ hello: 1 }), emptyData());
  const data = normalizeData({ version: DATA_VERSION, settings: { grade: 'выдуманный' }, notes: [{ id: 'n' }, 'мусор', { no: 'id' }], sessions: [{ id: 't', feed: [{ id: 'e', kind: 'qa' }, { id: 'bad' }] }] });
  assert.equal(data.settings.grade, '3º ESO');
  assert.equal(data.notes.length, 1);
  assert.equal(data.sessions[0].feed.length, 1);
});

/* ---------- предметы и язык контрольной ---------- */

test('готовых предметов нет, у нового профиля список пуст', () => {
  assert.deepEqual(visibleSubjects(emptyData()), []);
});

test('язык контрольной: английский предмет — английский, остальные — испанский', () => {
  for (const name of ['Inglés', 'inglés 3º', 'English', 'Английский язык']) assert.equal(examLangFor(name), 'EN', name);
  for (const name of ['Matemáticas', 'Biología', 'Математика', 'Lengua', '']) assert.equal(examLangFor(name), 'ES', name);
});

test('предметы из старых данных становятся обычными предметами ученика и не дублируются', () => {
  const data = emptyData();
  data.notes = [{ id: 'n', subjectId: 'mat', updatedAt: 1 }];
  data.sessions = [{ id: 't', subjectId: 'bio', feed: [], updatedAt: 1 }];
  ensureUsedSubjects(data);
  ensureUsedSubjects(data);
  assert.deepEqual(data.subjects.map((s) => s.id).sort(), ['bio', 'mat']);
  assert.equal(subjectById(data, 'mat').name, 'Matemáticas');
  assert.equal(subjectById(data, 'нет-такого').name, 'Предмет');
  // удалённый предмет не возвращается
  const other = emptyData();
  other.notes = [{ id: 'n', subjectId: 'mat', updatedAt: 1 }];
  other.deleted.mat = 5;
  ensureUsedSubjects(other);
  assert.deepEqual(other.subjects, []);
});

test('после загрузки старой копии предметы с данными видны в списке', () => {
  const data = normalizeData({ version: DATA_VERSION, notes: [{ id: 'n', subjectId: 'fyq' }] });
  assert.equal(data.subjects[0].name, 'Física y Química');
  assert.equal(migrateLegacy(structuredClone(LEGACY)).subjects.some((s) => s.id === 'fyq'), true);
});

/* ---------- хранилище ---------- */

function memoryStorage(initial = {}, limit = Infinity) {
  const items = { ...initial };
  return {
    items,
    getItem: (k) => (k in items ? items[k] : null),
    setItem: (k, v) => {
      const total = Object.entries({ ...items, [k]: v }).reduce((s, [, x]) => s + x.length, 0);
      if (total > limit) throw new Error('QuotaExceededError');
      items[k] = String(v);
    },
    removeItem: (k) => { delete items[k]; },
  };
}

test('первый запуск после обновления: данные и настройки переезжают, старая копия остаётся', async () => {
  const storage = memoryStorage({
    [KEYS.oldData]: JSON.stringify(LEGACY),
    [KEYS.oldCloud]: JSON.stringify({ url: 'https://x.supabase.co/', key: 'sb_publishable_k', syncId: 'Gleb-Main' }),
  });
  const store = createStore({ storage, shrinkImage: async (url) => `${url}#small` });
  await store.init();
  assert.equal(store.local.apiKey, 'SECRET');
  assert.equal(store.cloud.syncId, 'gleb-main');
  assert.equal(store.cloud.legacyId, 'Gleb-Main');
  assert.equal(store.data.sessions[0].photos[0], 'data:image/jpeg;base64,AAAA#small');
  assert.ok(storage.items[KEYS.oldData], 'старые данные не удалены');
  assert.ok(!storage.items[KEYS.data].includes('SECRET'));

  const again = createStore({ storage });
  await again.init();
  assert.equal(again.data.sessions[0].id, 's1');
});

test('нехватка места при переносе не теряет старые данные', async () => {
  const legacy = JSON.stringify(LEGACY);
  const storage = memoryStorage({ [KEYS.oldData]: legacy }, legacy.length + 200);
  const errors = [];
  const store = createStore({ storage, onError: (m) => errors.push(m) });
  await store.init();
  assert.ok(storage.items[KEYS.oldData] === legacy || storage.items[KEYS.data], 'хотя бы одна копия цела');
});

test('повреждённые данные не затираются молча', async () => {
  const storage = memoryStorage({ [KEYS.data]: '{не json' });
  const errors = [];
  const store = createStore({ storage, onError: (m) => errors.push(m) });
  await store.init();
  assert.equal(storage.items[KEYS.corrupt], '{не json');
  assert.equal(errors.length, 1);
});

test('сброс удаляет всё, а изменения сохраняются и сообщаются подписчикам', async () => {
  const storage = memoryStorage();
  const store = createStore({ storage });
  await store.init();
  const events = [];
  store.subscribe((changed) => events.push(changed));
  store.update((d) => { d.notes.push({ id: 'n', updatedAt: 1 }); });
  store.setLocal({ apiKey: 'k' });
  assert.deepEqual(events, [true, false]);
  assert.ok(JSON.parse(storage.items[KEYS.data]).notes.length === 1);
  store.reset();
  assert.equal(Object.keys(storage.items).length, 0);
});

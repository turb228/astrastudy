// Задания: приведение ответа модели к надёжному виду и проверка ответов ученика.
const str = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const list = (v) => (Array.isArray(v) ? v : []);

export const TASK_TYPES = ['choice', 'truefalse', 'input', 'match', 'order'];

export function shuffle(items, random = Math.random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Возвращает задание в надёжном виде или null, если им нельзя пользоваться.
export function normalizeTask(raw, random = Math.random) {
  if (!raw || typeof raw !== 'object' || !TASK_TYPES.includes(raw.type)) return null;
  const task = { type: raw.type, question: str(raw.question), explanation: str(raw.explanation) };
  if (!task.question) return null;

  if (task.type === 'choice') {
    const options = list(raw.options).map(str).filter(Boolean);
    const correct = Number(raw.correct);
    if (options.length < 2 || new Set(options).size !== options.length) return null;
    if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) return null;
    // Модели часто ставят верный вариант первым, поэтому перемешиваем.
    const order = shuffle(options.map((_, i) => i), random);
    return { ...task, options: order.map((i) => options[i]), correct: order.indexOf(correct) };
  }
  if (task.type === 'truefalse') {
    const value = String(raw.correct).toLowerCase();
    if (value !== 'true' && value !== 'false') return null;
    return { ...task, correct: value === 'true' };
  }
  if (task.type === 'input') {
    const answer = str(raw.answer);
    if (!answer) return null;
    return { ...task, answer, accept: list(raw.accept).map(str).filter(Boolean), hint: str(raw.hint) };
  }
  if (task.type === 'match') {
    const pairs = list(raw.pairs).map((p) => ({ left: str(p?.left), right: str(p?.right) })).filter((p) => p.left && p.right).slice(0, 5);
    if (pairs.length < 2 || new Set(pairs.map((p) => p.left)).size !== pairs.length) return null;
    return { ...task, pairs, rights: shuffle(pairs.map((p) => p.right), random) };
  }
  const tokens = list(raw.tokens).map(str).filter(Boolean);
  if (tokens.length < 2 || tokens.length > 14) return null;
  let mixed = shuffle(tokens.map((_, i) => i), random);
  if (mixed.every((v, i) => v === i)) mixed = [...mixed.slice(1), mixed[0]];
  return { ...task, tokens, mixed: mixed.map((i) => tokens[i]) };
}

function normalizeAnswer(value) {
  return String(value ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\$/g, '')
    .replace(/[’‘´`]/g, "'")
    .replace(/[−–—]/g, '-')
    .replace(/ё/g, 'е')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\s*([=+*/^()<>])\s*/g, '$1')
    .replace(/^[\s¿¡"«]+|[\s.!?;:"»]+$/g, '')
    .replace(/\s+/g, ' ');
}

// Убирает ударения, но сохраняет ñ и й: это отдельные буквы.
const stripAccents = (s) => s.normalize('NFD').replace(/([aeiou])[̀́̂]|ü/g, (m, v) => v || 'u').normalize('NFC');

function variants(task) {
  const out = [task.answer, ...(task.accept || [])];
  // «go / goes» в эталоне означает несколько допустимых вариантов, но «m/M» и «1/2» — нет.
  for (const value of [...out]) {
    if (/\s\/\s/.test(value)) out.push(...value.split(/\s+\/\s+/));
  }
  return out.map(normalizeAnswer).filter(Boolean);
}

// 'ok' — верно, 'accent' — ошибка только в ударении, 'wrong' — неверно.
export function checkInput(task, value) {
  const given = normalizeAnswer(value);
  if (!given) return 'wrong';
  const accepted = variants(task);
  if (accepted.includes(given)) return 'ok';
  const bare = stripAccents(given);
  return accepted.some((a) => stripAccents(a) === bare) ? 'accent' : 'wrong';
}

// response: choice — номер варианта; truefalse — boolean; input — строка;
// order — массив слов; match — число ошибочных попыток соединить пару.
export function checkTask(task, response) {
  if (response === null || response === undefined) return 'wrong';
  if (task.type === 'input') return checkInput(task, response);
  if (task.type === 'order') return response.join(' ') === task.tokens.join(' ') ? 'ok' : 'wrong';
  if (task.type === 'match') return response === 0 ? 'ok' : 'wrong';
  return response === task.correct ? 'ok' : 'wrong';
}

export function correctText(task) {
  if (task.type === 'choice') return task.options[task.correct];
  if (task.type === 'truefalse') return task.correct ? 'Верно' : 'Неверно';
  if (task.type === 'input') return task.answer;
  if (task.type === 'order') return task.tokens.join(' ');
  return task.pairs.map((p) => `${p.left} — ${p.right}`).join('; ');
}

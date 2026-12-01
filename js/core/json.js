// Разбор JSON от модели. Главная проблема — LaTeX: «\frac» без двойного слэша ломает JSON
// или тихо превращается в служебный символ (\f, \t, \n).
const LATEX_BFNRT = new Set((
  'bar beta begin big bigg binom bmod boxed bf bullet bot because between bigcup bigcap ' +
  'frac forall flat frown ' +
  'nabla ne neq neg nu ni not nmid nleq ngeq natural nexists nparallel ' +
  'rho right rightarrow rangle rbrace rbrack rceil rfloor rm rightleftharpoons ' +
  'text textbf textit textrm tfrac times theta tau to tan tanh tilde triangle therefore top'
).split(' '));

export function repairJson(source) {
  let out = '';
  let inString = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      continue;
    }
    if (ch === '"') { inString = false; out += ch; continue; }
    if (ch === '\n') { out += '\\n'; continue; }
    if (ch === '\r') continue;
    if (ch === '\t') { out += '\\t'; continue; }
    if (ch !== '\\') { out += ch; continue; }

    const next = source[i + 1] ?? '';
    if (next === '\\' || next === '"' || next === '/') { out += ch + next; i += 1; continue; }
    if (next === 'u' && /^[0-9a-fA-F]{4}/.test(source.slice(i + 2, i + 6))) { out += ch; continue; }
    if ('bfnrt'.includes(next) && next) {
      const word = /^[a-zA-Z]+/.exec(source.slice(i + 1))[0];
      if (!LATEX_BFNRT.has(word)) { out += ch + next; i += 1; continue; }
    }
    out += '\\\\';
  }
  return out;
}

export function parseModelJson(raw) {
  const text = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const candidates = [text];
  const start = text.search(/[{[]/);
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (start >= 0 && end > start) candidates.push(text.slice(start, end + 1));
  for (const candidate of candidates) {
    try {
      return JSON.parse(repairJson(candidate));
    } catch { /* пробуем следующий вариант */ }
  }
  throw new Error('Модель прислала повреждённый ответ. Попробуй ещё раз.');
}

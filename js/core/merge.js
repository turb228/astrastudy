// Объединение данных двух устройств: по записям, без перезаписи всего состояния целиком.
import { COLLECTIONS, emptyData } from './model.js';

export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

// Побеждает более свежая запись; при равенстве выбор не зависит от порядка аргументов.
function newer(a, b) {
  const ta = a.updatedAt || 0;
  const tb = b.updatedAt || 0;
  if (ta !== tb) return ta > tb ? a : b;
  return stableStringify(a) >= stableStringify(b) ? a : b;
}

function mergeList(a, b, deleted, combine) {
  const map = new Map();
  for (const item of [...a, ...b]) {
    const prev = map.get(item.id);
    if (!prev) {
      map.set(item.id, item);
    } else {
      const winner = newer(prev, item);
      map.set(item.id, combine ? combine(winner, prev, item) : winner);
    }
  }
  return [...map.values()].filter((item) => !(item.id in deleted) || (item.updatedAt || 0) > deleted[item.id]);
}

const byCreated = (x, y) => (x.createdAt || x.at || 0) - (y.createdAt || y.at || 0) || (x.id < y.id ? -1 : 1);
const NEWEST_FIRST = new Set(['sessions', 'notes', 'archives', 'cards', 'hwChecks', 'exams']);

export function mergeData(a, b) {
  const out = emptyData();
  out.settings = newer(a.settings, b.settings);
  const deleted = { ...a.deleted };
  for (const [id, at] of Object.entries(b.deleted)) deleted[id] = Math.max(at, deleted[id] || 0);
  out.deleted = deleted;

  for (const name of COLLECTIONS) {
    const combine = name === 'sessions'
      ? (winner, x, y) => ({ ...winner, feed: mergeList(x.feed, y.feed, deleted).sort(byCreated) })
      : undefined;
    const merged = mergeList(a[name], b[name], deleted, combine).sort(byCreated);
    out[name] = NEWEST_FIRST.has(name) ? merged.reverse() : merged;
  }
  return out;
}

export function sameData(a, b) {
  const empty = emptyData();
  return stableStringify(mergeData(a, empty)) === stableStringify(mergeData(b, empty));
}

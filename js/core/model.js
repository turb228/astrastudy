// Формат данных, значения по умолчанию и перенос данных старой версии 3.x.
export const DATA_VERSION = 4;

export const GRADES = ['1º ESO', '2º ESO', '3º ESO', '4º ESO', '1º Bachillerato', '2º Bachillerato'];

// Готовых предметов в приложении нет: ученик добавляет свои. Этот список нужен только
// для названий предметов в данных старой версии (см. ensureUsedSubjects).
export const LEGACY_SUBJECTS = [
  { id: 'mat', name: 'Matemáticas', icon: '📐' },
  { id: 'fyq', name: 'Física y Química', icon: '⚗️' },
  { id: 'bio', name: 'Biología y Geología', icon: '🧬' },
  { id: 'geo', name: 'Geografía e Historia', icon: '🌍' },
  { id: 'len', name: 'Lengua Castellana', icon: '📖' },
  { id: 'val', name: 'Valenciano / Catalán', icon: '🏛️' },
  { id: 'ing', name: 'Inglés', icon: '🔤' },
  { id: 'lat', name: 'Latín', icon: '🏺' },
  { id: 'tec', name: 'Tecnología', icon: '⚙️' },
  { id: 'eco', name: 'Economía / Filosofía', icon: '💡' },
];

export const LANGS = {
  RU: { label: 'Русский', ai: 'русский' },
  ES: { label: 'Español', ai: 'испанский (Español)' },
  EN: { label: 'English', ai: 'английский (English)' },
};

// Плоские коллекции: у каждой записи есть id и updatedAt, поэтому их можно объединять между устройствами.
export const COLLECTIONS = ['sessions', 'subjects', 'memory', 'notes', 'archives', 'cards', 'hwMessages', 'hwChecks', 'exams'];

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// Стабильный id из содержимого: два устройства при переносе старых данных получат одинаковые id.
export function hashId(prefix, text) {
  let h = 0x811c9dc5;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${prefix}_${h.toString(36)}`;
}

export function emptyData() {
  const data = {
    version: DATA_VERSION,
    settings: { grade: '3º ESO', hiddenSubjects: [], updatedAt: 0 },
    deleted: {},
  };
  for (const name of COLLECTIONS) data[name] = [];
  return data;
}

export const visibleSubjects = (data) => data.subjects;

export function subjectById(data, id) {
  return data.subjects.find((s) => s.id === id) || LEGACY_SUBJECTS.find((s) => s.id === id) || { id, name: 'Предмет', icon: '📚' };
}

// Контрольная всегда на испанском, кроме английского языка: там она на английском.
export function examLangFor(subjectName) {
  return /ingl[eé]s|english|англ/i.test(String(subjectName)) ? 'EN' : 'ES';
}

// Предметы старых данных (готовые id вроде «mat») становятся обычными предметами ученика,
// чтобы темы, конспекты и карточки по ним не пропали из списков.
export function ensureUsedSubjects(data, now = 1) {
  const known = new Set(data.subjects.map((s) => s.id));
  const used = new Set();
  for (const name of ['sessions', 'notes', 'archives', 'cards', 'hwMessages', 'hwChecks', 'exams', 'memory']) {
    for (const item of data[name]) if (item.subjectId) used.add(item.subjectId);
  }
  for (const preset of LEGACY_SUBJECTS) {
    if (used.has(preset.id) && !known.has(preset.id) && !(preset.id in data.deleted)) {
      data.subjects.push({ ...preset, createdAt: now, updatedAt: now });
    }
  }
}

// Тумстоун (data.deleted) нужен, чтобы удалённое не «воскресало» после синхронизации.
export function removeById(data, collection, id, now = Date.now()) {
  data[collection] = data[collection].filter((item) => item.id !== id);
  data.deleted[id] = now;
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObj) : []);
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function safeImage(url) {
  return typeof url === 'string' && /^data:image\/(jpeg|png|webp|gif);base64,/.test(url);
}

function toTime(value, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const t = Date.parse(value);
  return Number.isNaN(t) ? fallback : t;
}

// Старые даты записаны как «25.11.2026».
function ruDateToTime(value, fallback) {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(str(value));
  return m ? Date.UTC(+m[3], +m[2] - 1, +m[1], 12) : toTime(value, fallback);
}

export function normalizeData(raw) {
  if (!isObj(raw)) return emptyData();
  if (raw.version === DATA_VERSION) return normalizeCurrent(raw);
  if (isLegacy(raw)) return migrateLegacy(raw);
  return emptyData();
}

export function isLegacy(raw) {
  return isObj(raw) && !raw.version && (Array.isArray(raw.sessions) || isObj(raw.collector) || Array.isArray(raw.flashcards));
}

function normalizeCurrent(raw) {
  const data = emptyData();
  const s = isObj(raw.settings) ? raw.settings : {};
  data.settings = {
    grade: GRADES.includes(s.grade) ? s.grade : data.settings.grade,
    hiddenSubjects: Array.isArray(s.hiddenSubjects) ? s.hiddenSubjects.map(str) : [],
    updatedAt: toTime(s.updatedAt),
  };
  data.deleted = isObj(raw.deleted) ? { ...raw.deleted } : {};
  for (const name of COLLECTIONS) {
    data[name] = list(raw[name]).filter((item) => typeof item.id === 'string');
  }
  data.sessions = data.sessions.map((topic) => ({
    ...topic,
    material: str(topic.material),
    photos: Array.isArray(topic.photos) ? topic.photos.filter(safeImage) : [],
    feed: list(topic.feed).filter((e) => typeof e.id === 'string' && typeof e.kind === 'string'),
  }));
  ensureUsedSubjects(data);
  return data;
}

// Из старой переписки берём то, чему учили: это станет материалом темы.
function legacyMaterial(session) {
  const lessons = list(session.feed)
    .filter((m) => m.card?.type === 'lesson')
    .map((m) => [m.card.title, m.card.body, m.card.formulaBox, m.card.keyTakeaway].map(str).filter(Boolean).join('\n'));
  return [str(session.sourceSummary), ...lessons].filter(Boolean).join('\n\n');
}

function stripHtml(htmlText) {
  return str(htmlText)
    .replace(/<\/(div|p|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .split('\n').map((line) => line.trim()).filter(Boolean).join('\n');
}

export function migrateLegacy(raw) {
  const data = emptyData();
  const stamp = toTime(raw.lastModified, 1);
  const s = isObj(raw.settings) ? raw.settings : {};
  data.settings = {
    grade: GRADES.includes(s.grade) ? s.grade : '4º ESO',
    hiddenSubjects: Array.isArray(s.hiddenSubjects) ? s.hiddenSubjects.map(str) : [],
    updatedAt: stamp,
  };

  data.subjects = list(s.customSubjects).filter((x) => x.id && x.name).map((x) => ({
    id: str(x.id), name: str(x.name), icon: str(x.icon) || '📚', createdAt: stamp, updatedAt: stamp,
  }));

  for (const [subjectId, notes] of Object.entries(isObj(raw.learnerProfiles) ? raw.learnerProfiles : {})) {
    for (const text of Array.isArray(notes) ? notes : []) {
      data.memory.push({ id: hashId('mem', `${subjectId}|${text}`), subjectId, text: str(text), createdAt: stamp, updatedAt: stamp });
    }
  }

  // Старые темы переезжают без переписки: путь для них строится заново из материала.
  data.sessions = list(raw.sessions).filter((x) => x.id).map((x) => ({
    id: str(x.id),
    subjectId: str(x.subjectId) || 'mat',
    title: str(x.title) || 'Тема',
    explainLang: LANGS[x.explainLang] ? x.explainLang : 'RU',
    examLang: LANGS[x.examLang] ? x.examLang : 'ES',
    wish: str(x.title),
    material: legacyMaterial(x),
    photos: list(x.feed).map((m) => m.photoUrl).filter(safeImage),
    diagDone: false,
    feed: [],
    createdAt: toTime(x.createdAt, stamp),
    updatedAt: stamp,
  }));

  const toNote = (subjectId, n, archiveId) => {
    const createdAt = ruDateToTime(n.date, stamp);
    return {
      id: str(n.id) || hashId('note', `${subjectId}|${n.title}|${n.summary}`),
      subjectId, title: str(n.title), summary: str(n.summary), photos: [], archiveId, createdAt, updatedAt: stamp,
    };
  };
  for (const [subjectId, bucket] of Object.entries(isObj(raw.collector) ? raw.collector : {})) {
    for (const n of list(bucket?.active)) data.notes.push(toNote(subjectId, n, null));
    for (const folder of list(bucket?.archive)) {
      const archiveId = str(folder.id) || hashId('arch', `${subjectId}|${folder.title}`);
      data.archives.push({ id: archiveId, subjectId, title: str(folder.title), createdAt: ruDateToTime(folder.date, stamp), updatedAt: stamp });
      for (const n of list(folder.notes)) data.notes.push(toNote(subjectId, n, archiveId));
    }
  }

  data.cards = list(raw.flashcards).filter((c) => c.front && c.back).map((c, i) => ({
    id: str(c.id) || hashId('fc', `${c.front}|${c.back}`),
    subjectId: str(c.subjectId) || 'mat', front: str(c.front), back: str(c.back),
    level: Number(c.level) || 0, createdAt: stamp - i, updatedAt: stamp,
  }));

  const hw = isObj(raw.homework) ? raw.homework : {};
  data.hwMessages = list(hw.messages).map((m, i) => ({
    id: hashId('hw', `${i}|${m.role}|${m.text}`),
    role: m.role === 'user' ? 'user' : 'tutor',
    subjectId: str(hw.subjectId) || 'mat',
    text: str(m.text), photos: safeImage(m.photoUrl) ? [m.photoUrl] : [],
    createdAt: stamp + i, updatedAt: stamp,
  }));
  const oldCheck = stripHtml(hw.gradeResult);
  if (oldCheck) {
    data.hwChecks.push({
      id: hashId('chk', oldCheck), subjectId: str(hw.subjectId) || 'mat',
      score: null, verdict: oldCheck, items: [], photos: [], createdAt: stamp, updatedAt: stamp,
    });
  }
  ensureUsedSubjects(data);
  return data;
}

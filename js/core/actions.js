// Изменения общих данных: карточки, память, конспекты.
import { uid } from './model.js';

const clean = (v) => (typeof v === 'string' ? v.trim() : '');

export function addCards(data, subjectId, cards, now = Date.now()) {
  const key = (front) => front.trim().toLowerCase();
  const seen = new Set(data.cards.filter((c) => c.subjectId === subjectId).map((c) => key(c.front)));
  let added = 0;
  for (const card of Array.isArray(cards) ? cards : []) {
    const front = clean(card?.front);
    const back = clean(card?.back);
    if (!front || !back || seen.has(key(front))) continue;
    seen.add(key(front));
    data.cards.unshift({ id: uid('fc'), subjectId, front, back, level: 0, createdAt: now + added, updatedAt: now });
    added += 1;
  }
  return added;
}

export function addMemory(data, subjectId, text, now = Date.now()) {
  const value = clean(text);
  if (!value) return false;
  if (data.memory.some((m) => m.subjectId === subjectId && m.text.toLowerCase() === value.toLowerCase())) return false;
  data.memory.push({ id: uid('mem'), subjectId, text: value, createdAt: now, updatedAt: now });
  return true;
}

export function activeNotes(data, subjectId) {
  return data.notes.filter((n) => n.subjectId === subjectId && !n.archiveId);
}

export function notesAsMaterial(notes) {
  return [...notes].reverse().map((n) => `### ${n.title}\n${n.summary}`).join('\n\n');
}

export function archiveNotes(data, subjectId, title, now = Date.now()) {
  const notes = activeNotes(data, subjectId);
  if (!notes.length) return 0;
  const archive = { id: uid('arch'), subjectId, title, createdAt: now, updatedAt: now };
  data.archives.unshift(archive);
  for (const note of notes) {
    note.archiveId = archive.id;
    note.updatedAt = now;
  }
  return notes.length;
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, normalizeData, removeById } from '../js/core/model.js';
import { mergeData, sameData } from '../js/core/merge.js';
import { createSync, normalizeCloudConfig } from '../js/core/sync.js';

const note = (id, updatedAt, extra = {}) => ({ id, subjectId: 'mat', title: id, summary: '', photos: [], archiveId: null, createdAt: updatedAt, updatedAt, ...extra });
const withNotes = (...notes) => { const d = emptyData(); d.notes = notes; return d; };

test('объединение: записи с обоих устройств сохраняются, побеждает более свежая', () => {
  const a = withNotes(note('n1', 10, { title: 'старая' }), note('n2', 5));
  const b = withNotes(note('n1', 20, { title: 'новая' }), note('n3', 7));
  const merged = mergeData(a, b);
  assert.deepEqual(merged.notes.map((n) => n.id).sort(), ['n1', 'n2', 'n3']);
  assert.equal(merged.notes.find((n) => n.id === 'n1').title, 'новая');
});

test('объединение не зависит от порядка и идемпотентно', () => {
  const a = withNotes(note('n1', 10), note('n2', 5));
  const b = withNotes(note('n1', 10, { title: 'другая' }), note('n3', 7));
  assert.ok(sameData(mergeData(a, b), mergeData(b, a)));
  assert.ok(sameData(mergeData(mergeData(a, b), b), mergeData(a, b)));
});

test('удалённое не воскресает, но более поздняя правка побеждает удаление', () => {
  const a = withNotes(note('n1', 10), note('n2', 10));
  removeById(a, 'notes', 'n1', 50);
  const b = withNotes(note('n1', 10), note('n2', 60));
  b.deleted.n2 = 55;
  const merged = mergeData(a, b);
  assert.deepEqual(merged.notes.map((n) => n.id), ['n2']);
});

test('записи внутри темы объединяются по id', () => {
  const topic = (feed) => ({ id: 't1', subjectId: 'mat', title: 'T', feed, createdAt: 1, updatedAt: 5 });
  const a = emptyData(); a.sessions = [topic([{ id: 'e1', kind: 'qa', updatedAt: 1, at: 1 }])];
  const b = emptyData(); b.sessions = [topic([{ id: 'e2', kind: 'qa', updatedAt: 2, at: 2 }])];
  assert.deepEqual(mergeData(a, b).sessions[0].feed.map((e) => e.id), ['e1', 'e2']);
});

test('нормализация ключа синхронизации', () => {
  assert.deepEqual(normalizeCloudConfig({ url: ' https://x.supabase.co/ ', key: ' k ', syncId: ' Gleb-Main ' }),
    { url: 'https://x.supabase.co', key: 'k', syncId: 'gleb-main', legacyId: 'Gleb-Main' });
  assert.equal(normalizeCloudConfig({ url: 'https://x.supabase.co/rest/v1', key: 'k', syncId: 'abc' }).legacyId, '');
});

// Небольшая модель PostgREST: таблица astra_sync в памяти.
function fakeSupabase(rows = {}) {
  const log = [];
  let clock = 0;
  const fetchFn = async (url, options = {}) => {
    const u = new URL(url);
    const method = options.method || 'GET';
    const id = u.searchParams.get('sync_id')?.replace(/^eq\./, '');
    const reply = (status, body = []) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
    log.push(`${method} ${id || ''}`);
    if (method === 'GET') return reply(200, rows[id] ? [rows[id]] : []);
    const body = JSON.parse(options.body);
    if (method === 'POST') {
      if (rows[body.sync_id] && !u.search.includes('on_conflict')) return reply(409, { message: 'duplicate' });
      rows[body.sync_id] = { data: body.data, updated_at: body.updated_at };
      return reply(201);
    }
    const guard = u.searchParams.get('updated_at');
    const row = rows[id];
    if (!row || (guard.startsWith('eq.') && guard.slice(3) !== row.updated_at)) return reply(200, []);
    rows[id] = { data: body.data, updated_at: body.updated_at };
    return reply(200, [{ sync_id: id }]);
  };
  return { rows, log, fetchFn, now: () => new Date(Date.UTC(2026, 11, 1, 12, 0, clock++)) };
}

function device(server, data, cloud) {
  const state = { data, statuses: [] };
  const sync = createSync({
    getData: () => state.data,
    applyData: (d) => { state.data = d; },
    getConfig: () => cloud,
    onStatus: (s) => state.statuses.push(s.kind),
    fetchFn: server.fetchFn,
    now: server.now,
  });
  return { state, sync };
}

const cloud = normalizeCloudConfig({ url: 'https://x.supabase.co', key: 'sb_publishable_x', syncId: 'Moi-Kod' });

test('два устройства: данные сходятся и ничего не теряется', async () => {
  const server = fakeSupabase();
  const pc = device(server, withNotes(note('pc', 10)), cloud);
  const phone = device(server, withNotes(note('phone', 20)), cloud);

  assert.equal(await pc.sync.run('merge'), true);
  assert.equal(await phone.sync.run('merge'), true);
  assert.deepEqual(phone.state.data.notes.map((n) => n.id).sort(), ['pc', 'phone']);
  assert.equal(await pc.sync.run('merge'), true);
  assert.deepEqual(pc.state.data.notes.map((n) => n.id).sort(), ['pc', 'phone']);
  assert.ok(server.rows['moi-kod'], 'строка лежит под Sync ID в нижнем регистре');
});

test('удаление на одном устройстве доходит до другого', async () => {
  const server = fakeSupabase();
  const pc = device(server, withNotes(note('a', 10)), cloud);
  const phone = device(server, emptyData(), cloud);
  await pc.sync.run('merge');
  await phone.sync.run('merge');
  assert.equal(phone.state.data.notes.length, 1);

  removeById(pc.state.data, 'notes', 'a', Date.now() + 1000);
  await pc.sync.run('merge');
  await phone.sync.run('merge');
  assert.equal(phone.state.data.notes.length, 0);
});

test('данные старой версии под прежним Sync ID подтягиваются и мигрируются', async () => {
  const legacy = { settings: { grade: '3º ESO' }, collector: { mat: { active: [{ id: 'old1', title: 'Старый', summary: 'текст', date: '25.11.2026' }], archive: [] } }, flashcards: [] };
  const server = fakeSupabase({ 'Moi-Kod': { data: legacy, updated_at: '2026-11-25T10:00:00+00:00' } });
  const pc = device(server, emptyData(), cloud);
  assert.equal(await pc.sync.run('merge'), true);
  assert.equal(pc.state.data.notes[0].title, 'Старый');
  assert.equal(server.rows['moi-kod'].data.version, 4, 'облако получило новый формат');
});

test('гонка записи: если строку изменили между чтением и записью, объединяем заново', async () => {
  const server = fakeSupabase();
  const pc = device(server, withNotes(note('pc', 10)), cloud);
  await pc.sync.run('merge');
  const phone = device(server, withNotes(note('phone', 20)), cloud);

  const original = server.fetchFn;
  let injected = false;
  server.fetchFn = async (url, options = {}) => {
    if (!injected && options.method === 'PATCH') {
      injected = true;
      server.rows['moi-kod'] = { data: mergeData(server.rows['moi-kod'].data && normalizeData(server.rows['moi-kod'].data), withNotes(note('third', 30))), updated_at: '2026-12-01T13:00:00.000Z' };
    }
    return original(url, options);
  };
  const racing = createSync({ getData: () => phone.state.data, applyData: (d) => { phone.state.data = d; }, getConfig: () => cloud, onStatus() {}, fetchFn: (...a) => server.fetchFn(...a), now: server.now });
  assert.equal(await racing.run('merge'), true);
  assert.deepEqual(normalizeData(server.rows['moi-kod'].data).notes.map((n) => n.id).sort(), ['pc', 'phone', 'third']);
});

test('ошибки сети и сервера не ломают данные и показываются как статус', async () => {
  const bad = { fetchFn: async () => ({ ok: false, status: 401, text: async () => 'Invalid API key', json: async () => ({}) }), now: () => new Date() };
  const pc = device(bad, withNotes(note('keep', 1)), cloud);
  assert.equal(await pc.sync.run('merge'), false);
  assert.equal(pc.state.statuses.at(-1), 'error');
  assert.equal(pc.state.data.notes.length, 1);

  const unconfigured = device(fakeSupabase(), emptyData(), normalizeCloudConfig());
  assert.equal(await unconfigured.sync.run('merge'), false);
  assert.equal(unconfigured.state.statuses.at(-1), 'local');
});

test('выгрузка перезаписывает облако, загрузка заменяет локальные данные', async () => {
  const server = fakeSupabase({ 'moi-kod': { data: withNotes(note('cloud', 1)), updated_at: '2026-12-01T10:00:00.000Z' } });
  const pc = device(server, withNotes(note('local', 2)), cloud);
  await pc.sync.run('push');
  assert.deepEqual(normalizeData(server.rows['moi-kod'].data).notes.map((n) => n.id), ['local']);
  server.rows['moi-kod'].data = withNotes(note('cloud', 3));
  await pc.sync.run('pull');
  assert.deepEqual(pc.state.data.notes.map((n) => n.id), ['cloud']);
});

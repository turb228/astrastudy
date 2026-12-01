// Синхронизация с Supabase: таблица astra_sync (sync_id, data jsonb, updated_at).
import { normalizeData, isLegacy } from './model.js';
import { mergeData, sameData } from './merge.js';

export const normalizeSyncId = (id) => String(id || '').trim().toLowerCase();

export function normalizeCloudConfig(raw = {}) {
  const typed = String(raw.syncId || '').trim();
  const syncId = normalizeSyncId(typed);
  // Старая версия не приводила Sync ID к нижнему регистру: запоминаем прежнее написание, чтобы забрать те данные.
  const legacyId = String(raw.legacyId || (typed !== syncId ? typed : '')).trim();
  return {
    url: String(raw.url || '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, ''),
    key: String(raw.key || '').trim(),
    syncId,
    legacyId: normalizeSyncId(legacyId) === syncId ? legacyId : '',
  };
}

export const isConfigured = (c) => Boolean(c && c.url && c.key && c.syncId);

export function supabaseHeaders(key, extra = {}) {
  const headers = { apikey: key, 'Content-Type': 'application/json', ...extra };
  // Старые JWT-ключи (eyJ...) требуют ещё и Authorization; ключи sb_publishable_... работают без него.
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  return headers;
}

export function createSync({ getData, applyData, getConfig, onStatus, fetchFn = (...a) => fetch(...a), now = () => new Date() }) {
  let queue = Promise.resolve();
  let timer = null;

  async function request(config, query, options = {}) {
    const res = await fetchFn(`${config.url}/rest/v1/astra_sync${query}`, {
      ...options,
      headers: supabaseHeaders(config.key, options.headers),
      cache: 'no-store',
    });
    if (!res.ok) {
      const text = await res.text();
      const error = new Error(`HTTP ${res.status}: ${text.slice(0, 160)}`);
      error.status = res.status;
      throw error;
    }
    return res;
  }

  async function readRow(config, id) {
    const res = await request(config, `?sync_id=eq.${encodeURIComponent(id)}&select=data,updated_at`);
    const rows = await res.json();
    return rows?.[0] || null;
  }

  const body = (config, data) => ({ sync_id: config.syncId, data, updated_at: now().toISOString() });

  async function upsert(config, data) {
    await request(config, '?on_conflict=sync_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(body(config, data)),
    });
  }

  async function merge(config) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const row = await readRow(config, config.syncId);
      const legacyRow = !row && config.legacyId ? await readRow(config, config.legacyId) : null;
      const source = row || legacyRow;
      const remote = source?.data ? normalizeData(source.data) : null;

      const local = getData();
      const merged = remote ? mergeData(local, remote) : local;
      if (remote && !sameData(merged, local)) applyData(merged);

      if (!row) {
        try {
          await request(config, '', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(body(config, merged)) });
          return;
        } catch (e) {
          if (e.status === 409) continue; // другое устройство создало строку раньше
          throw e;
        }
      }
      if (remote && !isLegacy(row.data) && sameData(merged, remote)) return;

      // Пишем только если строка не изменилась с момента чтения, иначе объединяем заново.
      const guard = row.updated_at ? `eq.${encodeURIComponent(row.updated_at)}` : 'is.null';
      const res = await request(config, `?sync_id=eq.${encodeURIComponent(config.syncId)}&updated_at=${guard}&select=sync_id`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(body(config, merged)),
      });
      const updated = await res.json();
      if (updated.length) return;
    }
    throw new Error('Не удалось записать в облако: проверь, разрешены ли UPDATE и SELECT для таблицы astra_sync.');
  }

  const actions = {
    merge,
    push: (config) => upsert(config, getData()),
    pull: async (config) => {
      const row = (await readRow(config, config.syncId)) || (config.legacyId ? await readRow(config, config.legacyId) : null);
      if (!row?.data) throw new Error(`В облаке пока нет данных для Sync ID «${config.syncId}»`);
      applyData(normalizeData(row.data));
    },
  };

  // Запросы идут строго по очереди, чтобы не перетирать друг друга.
  function run(mode = 'merge') {
    clearTimeout(timer);
    const job = queue.then(async () => {
      const config = getConfig();
      if (!isConfigured(config)) {
        onStatus({ kind: 'local' });
        return false;
      }
      onStatus({ kind: 'syncing' });
      try {
        await actions[mode](config);
        onStatus({ kind: 'ok', at: now().getTime() });
        return true;
      } catch (e) {
        onStatus({ kind: 'error', message: e.message });
        return false;
      }
    });
    queue = job;
    return job;
  }

  function schedule(delay = 2000) {
    if (!isConfigured(getConfig())) return;
    clearTimeout(timer);
    timer = setTimeout(() => run('merge'), delay);
  }

  return { run, schedule };
}

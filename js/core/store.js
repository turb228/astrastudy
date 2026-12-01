// Хранение на устройстве. data — синхронизируется с облаком; local и cloud — никогда не покидают устройство.
import { emptyData, normalizeData, migrateLegacy, isLegacy } from './model.js';
import { mergeData } from './merge.js';
import { normalizeCloudConfig } from './sync.js';

export const KEYS = {
  data: 'astrastudy_v4_data',
  local: 'astrastudy_v4_local',
  cloud: 'astrastudy_v4_cloud',
  corrupt: 'astrastudy_v4_corrupt',
  oldData: 'astrastudy_v31_state',
  oldCloud: 'astrastudy_v32_supabase_cfg',
};

const defaultLocal = () => ({
  apiKey: '',
  model: 'auto',
  section: 'home',
  activeTopicId: null,
  collectorSubject: 'mat',
  collectorTab: 'active',
  toolsTab: 'cards',
  homeworkMode: 'guide',
  homeworkSubject: 'mat',
  setup: { subjectId: 'mat', explainLang: 'RU', examLang: 'ES' },
  exam: null,
  examDrafts: {},
});

export function createStore({ storage, shrinkImage = async (x) => x, onError = () => {} }) {
  const listeners = new Set();
  const read = (key) => {
    const raw = storage.getItem(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  };
  const write = (key, value) => {
    try {
      storage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      onError('Память браузера переполнена. Сделай экспорт в «Настройках» и удали старые темы.');
      return false;
    }
  };

  const store = {
    data: emptyData(),
    local: defaultLocal(),
    cloud: normalizeCloudConfig(),

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    emit(changedData = false) {
      for (const fn of listeners) fn(changedData);
    },
    // Изменение синхронизируемых данных.
    update(mutator) {
      const result = mutator(store.data);
      write(KEYS.data, store.data);
      store.emit(true);
      return result;
    },
    // Данные из облака: сохраняем, но обратно сразу не отправляем.
    applyRemote(data) {
      store.data = data;
      write(KEYS.data, data);
      store.emit(false);
    },
    setLocal(patch) {
      Object.assign(store.local, patch);
      write(KEYS.local, store.local);
      store.emit(false);
    },
    setCloud(config) {
      store.cloud = normalizeCloudConfig(config);
      write(KEYS.cloud, store.cloud);
      store.emit(false);
    },
    // Другая вкладка этого браузера сохранила данные — объединяем.
    mergeFromStorage() {
      const other = read(KEYS.data);
      if (!other) return;
      store.data = mergeData(store.data, normalizeData(other));
      store.emit(false);
    },
    reset() {
      for (const key of Object.values(KEYS)) storage.removeItem(key);
      store.data = emptyData();
      store.local = defaultLocal();
      store.cloud = normalizeCloudConfig();
      store.emit(false);
    },

    async init() {
      const savedLocal = read(KEYS.local);
      const savedData = read(KEYS.data);
      const savedCloud = read(KEYS.cloud) || read(KEYS.oldCloud);
      if (savedCloud) store.cloud = normalizeCloudConfig(savedCloud);
      if (savedLocal) store.local = { ...defaultLocal(), ...savedLocal, setup: { ...defaultLocal().setup, ...savedLocal.setup } };

      if (savedData) {
        store.data = normalizeData(savedData);
        return;
      }
      if (savedData === undefined) {
        // Повреждённые данные не затираем молча.
        try { storage.setItem(KEYS.corrupt, storage.getItem(KEYS.data)); } catch { /* нет места */ }
        onError('Сохранённые данные повреждены, начат чистый профиль.');
      }

      const old = read(KEYS.oldData);
      if (!old || !isLegacy(old)) return;
      store.data = migrateLegacy(old);
      store.local.apiKey = old.settings?.apiKey || '';

      // Старая версия хранила полноразмерные фото — уменьшаем до миниатюр.
      const holders = [...store.data.sessions, ...store.data.hwMessages];
      for (const holder of holders) {
        if (holder.photos?.length) holder.photos = await Promise.all(holder.photos.map(shrinkImage));
      }
      write(KEYS.local, store.local);
      write(KEYS.cloud, store.cloud);
      try {
        storage.setItem(KEYS.data, JSON.stringify(store.data));
      } catch {
        // Не хватает места на две копии: временно освобождаем старую и возвращаем, если не получилось.
        const backup = storage.getItem(KEYS.oldData);
        storage.removeItem(KEYS.oldData);
        if (!write(KEYS.data, store.data)) storage.setItem(KEYS.oldData, backup);
      }
    },
  };
  return store;
}

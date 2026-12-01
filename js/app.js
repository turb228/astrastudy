// Общие объекты приложения: хранилище, синхронизация, всплывающие окна и черновики.
import { useState, useCallback } from './lib.js';
import { createStore } from './core/store.js';
import { createSync } from './core/sync.js';
import { shrinkDataUrl } from './core/images.js';

// Состояние только на время открытой вкладки.
export const runtime = {
  toasts: [],
  modal: null,
  zoom: null,
  busy: new Map(),
  drafts: new Map(),
  photos: new Map(),
  errors: new Map(),
  sync: { kind: 'local' },
};

export const store = createStore({
  storage: window.localStorage,
  shrinkImage: shrinkDataUrl,
  onError: (message) => toast(message, 'error'),
});

export const refresh = () => store.emit(false);

export function toast(message, type = 'info') {
  const item = { id: Math.random(), message, type };
  runtime.toasts = [...runtime.toasts.slice(-3), item];
  refresh();
  setTimeout(() => {
    runtime.toasts = runtime.toasts.filter((t) => t !== item);
    refresh();
  }, type === 'error' ? 7000 : 3500);
}

export const sync = createSync({
  getData: () => store.data,
  applyData: (data) => store.applyRemote(data),
  getConfig: () => store.cloud,
  onStatus: (status) => {
    runtime.sync = { ...status, at: status.at || runtime.sync.at };
    refresh();
  },
});

export function openModal(title, render) {
  runtime.modal = { title, render };
  refresh();
}

export function closeModal() {
  const modal = runtime.modal;
  runtime.modal = null;
  modal?.onClose?.();
  refresh();
}

export function confirmDialog({ title, text, yes = 'Да', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    runtime.modal = {
      title,
      small: true,
      onClose: () => resolve(answer),
      confirm: { text, yes, danger, accept: () => { answer = true; closeModal(); } },
    };
    refresh();
  });
}

export const isBusy = (key) => runtime.busy.has(key);
export const busyText = (key) => runtime.busy.get(key);

// Оборачивает долгий запрос: блокирует повторный запуск и показывает ошибку.
export async function withBusy(key, text, job) {
  if (runtime.busy.has(key)) return false;
  runtime.busy.set(key, text);
  runtime.errors.delete(key);
  refresh();
  try {
    await job();
    return true;
  } catch (e) {
    console.error(e);
    runtime.errors.set(key, e.message);
    toast(e.message, 'error');
    return false;
  } finally {
    runtime.busy.delete(key);
    refresh();
  }
}

// Черновик переживает переключение разделов.
export function useDraft(key, initial) {
  const [, setTick] = useState(0);
  const value = runtime.drafts.has(key) ? runtime.drafts.get(key) : initial;
  const set = useCallback((next) => {
    const current = runtime.drafts.has(key) ? runtime.drafts.get(key) : initial;
    runtime.drafts.set(key, typeof next === 'function' ? next(current) : next);
    setTick((t) => t + 1);
  }, [key]);
  return [value, set];
}

export function go(section, patch = {}) {
  store.setLocal({ section, ...patch });
}

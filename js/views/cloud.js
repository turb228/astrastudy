// Подпись индикатора облака.
import { runtime } from '../app.js';

export function cloudLabel() {
  return {
    local: '☁️ Локально',
    syncing: '🔄 Синхронизация…',
    ok: '☁️ Синхронизировано',
    error: '⚠️ Ошибка облака',
  }[runtime.sync.kind];
}

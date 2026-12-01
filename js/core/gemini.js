// Клиент Gemini API. Ключ передаётся только в заголовке и хранится только на устройстве.
import { parseModelJson } from './json.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

// Порядок для режима «Авто»: при недоступности модели берётся следующая.
export const AUTO_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite'];
export const MODEL_OPTIONS = ['auto', ...AUTO_MODELS];

const RETRY_NEXT = new Set([404, 429, 500, 502, 503, 529]);
export const MAX_REQUEST_IMAGE_BYTES = 14_000_000;

export function splitBySize(images, limit = MAX_REQUEST_IMAGE_BYTES) {
  const batches = [];
  let batch = [];
  let size = 0;
  for (const img of images) {
    if (batch.length && size + img.base64.length > limit) {
      batches.push(batch);
      batch = [];
      size = 0;
    }
    batch.push(img);
    size += img.base64.length;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

function explain(status, detail) {
  if (status === 400 && /api key/i.test(detail)) return 'Ключ Gemini не принят. Проверь его в «Настройках».';
  if (status === 401 || status === 403) return `Ключ Gemini не принят или не имеет доступа. Проверь его в «Настройках». (${detail})`;
  if (status === 404) return `Модель недоступна. Выбери «Авто» в «Настройках». (${detail})`;
  if (status === 429) return `Закончился лимит запросов Gemini (429). Подожди минуту и попробуй снова. ${detail}`.slice(0, 300);
  if (status >= 500) return `Сервер Gemini перегружен (${status}). Попробуй ещё раз чуть позже.`;
  return detail;
}

export async function callGemini({
  apiKey, model = 'auto', system, prompt, images = [], json = true,
  fetchFn = (...a) => fetch(...a), timeoutMs = 60_000,
}) {
  if (!apiKey) throw new Error('Не указан ключ Gemini API. Открой «Настройки» и вставь свой ключ.');

  const parts = [{ text: prompt }, ...images.map((img) => ({ inlineData: { mimeType: img.mimeType || 'image/jpeg', data: img.base64 } }))];
  const body = { contents: [{ role: 'user', parts }] };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (json) body.generationConfig = { responseMimeType: 'application/json' };

  const models = model === 'auto' ? AUTO_MODELS : [model];
  let failure;
  let timeouts = 0;
  for (const name of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    let data;
    try {
      res = await fetchFn(`${BASE}/models/${encodeURIComponent(name)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      data = await res.json().catch(() => null);
    } catch (e) {
      const timedOut = e.name === 'AbortError';
      failure = new Error(timedOut ? 'Gemini слишком долго не отвечает. Попробуй ещё раз.' : 'Нет связи с Gemini. Проверь интернет.');
      if (timedOut) timeouts += 1;
      // Зависшая модель заменяется следующей, но не дольше двух ожиданий подряд.
      if (name !== models[models.length - 1] && timeouts < 2) continue;
      throw failure;
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      failure = new Error(explain(res.status, data?.error?.message || `HTTP ${res.status}`));
      if (RETRY_NEXT.has(res.status)) continue;
      throw failure;
    }

    const candidate = data?.candidates?.[0];
    const text = candidate?.content?.parts?.filter((p) => !p.thought).map((p) => p.text || '').join('') || '';
    if (!text) {
      const reason = data?.promptFeedback?.blockReason || candidate?.finishReason || 'без объяснения';
      throw new Error(`Gemini не дал ответа (${reason}). Переформулируй запрос или замени фото.`);
    }
    if (!json) return text;
    return parseModelJson(text);
  }
  throw failure;
}

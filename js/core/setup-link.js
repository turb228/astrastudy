// Ссылка для настройки второго устройства: облако и ключ Gemini передаются в части адреса после «#»,
// которая никогда не уходит на сервер.
import { MODEL_OPTIONS } from './gemini.js';
import { normalizeCloudConfig, isConfigured } from './sync.js';

export const SETUP_PREFIX = '#setup=';

const encode = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const decode = (text) => new TextDecoder().decode(Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

export function buildSetupLink(base, { apiKey = '', model = 'auto', cloud }) {
  const payload = { v: 1 };
  if (apiKey) Object.assign(payload, { k: apiKey, m: model });
  if (isConfigured(cloud)) payload.c = { url: cloud.url, key: cloud.key, syncId: cloud.syncId, legacyId: cloud.legacyId };
  return Object.keys(payload).length > 1 ? `${base}${SETUP_PREFIX}${encode(JSON.stringify(payload))}` : null;
}

// Возвращает только проверенные части; чужая или битая ссылка даёт null.
export function readSetupHash(hash) {
  if (!hash?.startsWith(SETUP_PREFIX)) return null;
  let raw;
  try {
    raw = JSON.parse(decode(hash.slice(SETUP_PREFIX.length)));
  } catch {
    return null;
  }
  if (!raw || raw.v !== 1) return null;
  const result = {};
  if (typeof raw.k === 'string' && raw.k.trim() && raw.k.length <= 300) {
    result.apiKey = raw.k.trim();
    result.model = MODEL_OPTIONS.includes(raw.m) ? raw.m : 'auto';
  }
  const cloud = normalizeCloudConfig(raw.c || {});
  if (isConfigured(cloud) && /^https:\/\/[^/\s]+$/.test(cloud.url)) result.cloud = cloud;
  return Object.keys(result).length ? result : null;
}

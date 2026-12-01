import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSetupLink, readSetupHash } from '../js/core/setup-link.js';
import { normalizeCloudConfig } from '../js/core/sync.js';

const cloud = normalizeCloudConfig({ url: 'https://abc.supabase.co', key: 'sb_publishable_x', syncId: 'Мой-Код 1' });
const hashOf = (link) => link.slice(link.indexOf('#'));

test('ссылка переносит облако и ключ Gemini, в том числе русские буквы', () => {
  const link = buildSetupLink('https://turb228.github.io/astrastudy/', { apiKey: 'AIza-test', model: 'gemini-3.8-flash', cloud });
  assert.ok(link.startsWith('https://turb228.github.io/astrastudy/#setup='));
  assert.ok(!link.includes('AIza-test'), 'ключ не лежит в ссылке открытым текстом');
  const got = readSetupHash(hashOf(link));
  assert.equal(got.apiKey, 'AIza-test');
  assert.equal(got.model, 'gemini-3.8-flash');
  assert.equal(got.cloud.syncId, 'мой-код 1');
  assert.equal(got.cloud.url, 'https://abc.supabase.co');
});

test('можно передать только одно из двух', () => {
  assert.deepEqual(Object.keys(readSetupHash(hashOf(buildSetupLink('https://x/', { apiKey: 'k', cloud: normalizeCloudConfig() })))), ['apiKey', 'model']);
  assert.deepEqual(Object.keys(readSetupHash(hashOf(buildSetupLink('https://x/', { cloud })))), ['cloud']);
  assert.equal(buildSetupLink('https://x/', { cloud: normalizeCloudConfig() }), null, 'нечего передавать');
});

test('чужие и битые ссылки отклоняются', () => {
  const forge = (payload) => `#setup=${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
  assert.equal(readSetupHash(''), null);
  assert.equal(readSetupHash('#other=1'), null);
  assert.equal(readSetupHash('#setup=!!!'), null);
  assert.equal(readSetupHash(forge({ v: 2, k: 'x' })), null);
  assert.equal(readSetupHash(forge({ v: 1, c: { url: 'http://evil.example', key: 'k', syncId: 's' } })), null, 'только https');
  assert.equal(readSetupHash(forge({ v: 1, c: { url: 'https://a.co/path', key: 'k', syncId: 's' } })), null);
  assert.equal(readSetupHash(forge({ v: 1, k: 'x'.repeat(400) })), null);
  assert.equal(readSetupHash(forge({ v: 1, k: 'ok', m: 'вредная-модель' })).model, 'auto');
});

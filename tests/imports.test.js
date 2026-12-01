// Проверяет, что каждый импорт между нашими файлами указывает на существующий экспорт
// (интерфейсные файлы подключают библиотеку с CDN, поэтому в Node их не запустить).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';

const root = new URL('../js', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith('.js') ? [join(dir, f)] : []));

function exportsOf(source) {
  const names = new Set();
  for (const m of source.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of source.matchAll(/export\s*\{([^}]*)\}/g)) m[1].split(',').forEach((n) => names.add(n.trim().split(/\s+as\s+/).pop()));
  return names;
}

test('все импорты между файлами приложения существуют', () => {
  const problems = [];
  for (const file of files(root)) {
    const source = readFileSync(file, 'utf8');
    for (const m of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*'(\.[^']+)'/g)) {
      const target = resolve(dirname(file), m[2]);
      let targetSource;
      try { targetSource = readFileSync(target, 'utf8'); } catch { problems.push(`${file}: нет файла ${m[2]}`); continue; }
      const available = exportsOf(targetSource);
      for (const part of m[1].split(',').map((s) => s.trim()).filter(Boolean)) {
        const name = part.split(/\s+as\s+/)[0];
        if (!available.has(name)) problems.push(`${file.replace(root, 'js')}: «${name}» не экспортируется из ${m[2]}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

// Раздел «Настройки и профиль».
import { html } from '../lib.js';
import { store, runtime, sync, useDraft, toast, confirmDialog, openModal } from '../app.js';
import { GRADES, allSubjects, normalizeData, isLegacy, removeById, uid, DATA_VERSION } from '../core/model.js';
import { addMemory } from '../core/actions.js';
import { mergeData } from '../core/merge.js';
import { MODEL_OPTIONS, callGemini } from '../core/gemini.js';
import { isConfigured, normalizeCloudConfig } from '../core/sync.js';
import { buildSetupLink } from '../core/setup-link.js';
import { SubjectSelect, validSubject, Busy } from '../ui/common.js';
import { MemoryEditor } from './memory.js';
import { cloudLabel } from './cloud.js';

const changeSettings = (mutate) => store.update((data) => {
  mutate(data.settings);
  data.settings.updatedAt = Date.now();
});

function Subjects() {
  const { data } = store;
  const [name, setName] = useDraft('newSubject', '');
  const hidden = new Set(data.settings.hiddenSubjects);
  const toggle = (id) => {
    if (!hidden.has(id) && allSubjects(data).filter((s) => !hidden.has(s.id)).length <= 1) {
      toast('Должен остаться хотя бы один предмет', 'warn');
      return;
    }
    changeSettings((s) => { s.hiddenSubjects = hidden.has(id) ? s.hiddenSubjects.filter((x) => x !== id) : [...s.hiddenSubjects, id]; });
  };
  const add = (e) => {
    e.preventDefault();
    const value = name.trim();
    if (!value) return;
    store.update((d) => {
      const now = Date.now();
      d.subjects.push({ id: uid('sub'), name: value, icon: '📚', createdAt: now, updatedAt: now });
    });
    setName('');
  };
  const remove = async (subject) => {
    if (await confirmDialog({ title: 'Удалить предмет?', text: `«${subject.name}» исчезнет из списка. Темы и конспекты по нему останутся, но без названия.`, yes: 'Удалить', danger: true })) {
      store.update((d) => removeById(d, 'subjects', subject.id));
    }
  };
  return html`
    <section class="card stack">
      <h2>Предметы</h2>
      <div class="muted small">Нажми на предмет, чтобы скрыть или вернуть.</div>
      <div class="chips">${allSubjects(data).map((s) => html`
        <span class="chip-group" key=${s.id}>
          <button class=${`chip ${hidden.has(s.id) ? 'off' : 'on'}`} aria-pressed=${!hidden.has(s.id)} onClick=${() => toggle(s.id)}>${s.icon} ${s.name}</button>
          ${data.subjects.includes(s) && html`<button class="chip remove" aria-label=${`Удалить ${s.name}`} onClick=${() => remove(s)}>×</button>`}
        </span>`)}</div>
      <form class="row" onSubmit=${add}>
        <input class="input grow" value=${name} placeholder="Свой предмет (Música, Dibujo…)" aria-label="Название предмета" onInput=${(e) => setName(e.target.value)} />
        <button class="btn primary">Добавить</button>
      </form>
    </section>`;
}

function Gemini() {
  const { local } = store;
  const [status, setStatus] = useDraft('keyStatus', null);
  const test = async () => {
    setStatus({ busy: true });
    try {
      await callGemini({ apiKey: local.apiKey.trim(), model: local.model, prompt: 'Ответь одним словом: OK', json: false, timeoutMs: 30_000 });
      setStatus({ ok: true, text: '✅ Ключ работает' });
    } catch (e) {
      setStatus({ ok: false, text: e.message });
    }
  };
  return html`
    <section class="card stack">
      <h2>🔑 Gemini API</h2>
      <p class="muted small">Бесплатный ключ берётся в <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a>. Он хранится только на этом устройстве: ни в облако, ни в резервную копию не попадает.</p>
      <label class="field"><span>Ключ API</span>
        <input class="input" type="password" autocomplete="off" value=${local.apiKey} placeholder="Вставь ключ"
          onInput=${(e) => { setStatus(null); store.setLocal({ apiKey: e.target.value.trim() }); }} /></label>
      <label class="field"><span>Модель</span>
        <select class="input" value=${MODEL_OPTIONS.includes(local.model) ? local.model : 'auto'} onChange=${(e) => { setStatus(null); store.setLocal({ model: e.target.value }); }}>
          ${MODEL_OPTIONS.map((m) => html`<option key=${m} value=${m}>${m === 'auto' ? 'Авто (рекомендуется)' : m}</option>`)}
        </select></label>
      ${status?.busy ? html`<${Busy} text="Проверяю ключ…" />` : html`<button class="btn" onClick=${test}>Проверить ключ</button>`}
      ${status?.text && html`<div class=${status.ok ? 'ok-text' : 'error-text'}>${status.text}</div>`}
    </section>`;
}

async function copyPhoneLink() {
  const link = buildSetupLink(`${location.origin}${location.pathname}`, { apiKey: store.local.apiKey, model: store.local.model, cloud: store.cloud });
  if (!link) {
    toast('Сначала вставь ключ Gemini или подключи облако', 'warn');
    return;
  }
  try {
    await navigator.clipboard.writeText(link);
    toast('Ссылка скопирована. Отправь её себе и открой на телефоне. Никому её не показывай.', 'success');
  } catch {
    // Буфер обмена недоступен — показываем ссылку, чтобы её можно было выделить вручную.
    openModal('Ссылка для телефона', () => html`
      <p class="muted small">Скопируй ссылку целиком, отправь себе и открой на телефоне. Никому её не показывай: в ней твои ключи.</p>
      <textarea class="input" rows="6" readonly onFocus=${(e) => e.target.select()}>${link}</textarea>`);
  }
}

function PhoneLink() {
  return html`
    <section class="card stack">
      <h2>📱 Настроить телефон одной ссылкой</h2>
      <p class="muted small">Ссылка передаст на телефон ключ Gemini и данные облака. Ничего вводить руками не придётся. Она содержит твои ключи, поэтому никому её не показывай.</p>
      <button class="btn primary" onClick=${copyPhoneLink}>Скопировать ссылку для телефона</button>
    </section>`;
}

function Cloud() {
  const [form, setForm] = useDraft('cloudForm', null);
  const config = form || { url: store.cloud.url, key: store.cloud.key, syncId: store.cloud.syncId };
  const field = (name) => (e) => setForm({ ...config, [name]: e.target.value });
  const configured = isConfigured(store.cloud);

  const connect = async (e) => {
    e.preventDefault();
    const next = normalizeCloudConfig(config);
    if (!isConfigured(next)) return toast('Заполни все три поля', 'warn');
    if (!/^https:\/\/[^/]+$/.test(next.url)) return toast('Project URL должен выглядеть как https://xxxx.supabase.co', 'warn');
    store.setCloud(next);
    setForm(null);
    if (await sync.run('merge')) toast('Синхронизация включена', 'success');
    else toast(runtime.sync.message || 'Не получилось подключиться', 'error');
    return null;
  };
  const manual = async (mode, question) => {
    if (question && !(await confirmDialog({ ...question, danger: true }))) return;
    if (await sync.run(mode)) toast('Готово', 'success');
    else toast(runtime.sync.message || 'Ошибка облака', 'error');
  };
  const disconnect = () => {
    store.setCloud({});
    setForm(null);
    sync.run('merge');
  };

  return html`
    <section class="card stack" id="cloud">
      <div class="row between"><h2>☁️ Синхронизация ПК ↔ телефон</h2><span class=${`status ${runtime.sync.kind}`}>${cloudLabel()}</span></div>
      <p class="muted small">Supabase, таблица <code>astra_sync</code>. Введи одинаковые данные на обоих устройствах. Ключи остаются только на устройстве.</p>
      <form class="stack" onSubmit=${connect}>
        <label class="field"><span>Project URL</span><input class="input" type="url" value=${config.url} placeholder="https://xxxxx.supabase.co" onInput=${field('url')} /></label>
        <label class="field"><span>Publishable / anon key</span><input class="input" type="password" autocomplete="off" value=${config.key} placeholder="sb_publishable_… или eyJ…" onInput=${field('key')} /></label>
        <label class="field"><span>Sync ID (твой код)</span><input class="input" autocapitalize="off" autocorrect="off" value=${config.syncId} placeholder="например: moi-kod-2026" onInput=${field('syncId')} /></label>
        <button class="btn primary">Сохранить и синхронизировать</button>
      </form>
      ${configured && html`
        <div class="row wrap">
          <button class="btn" onClick=${() => manual('merge')}>🔄 Синхронизировать сейчас</button>
          <button class="btn" onClick=${() => manual('push', { title: 'Перезаписать облако?', text: 'Данные в облаке будут заменены данными этого устройства.', yes: 'Перезаписать' })}>⬆️ Выгрузить в облако</button>
          <button class="btn" onClick=${() => manual('pull', { title: 'Загрузить из облака?', text: 'Данные на этом устройстве будут заменены данными из облака.', yes: 'Загрузить' })}>⬇️ Загрузить из облака</button>
          <button class="link" onClick=${disconnect}>Отключить</button>
        </div>`}
      ${runtime.sync.kind === 'error' && html`<div class="error-text">${runtime.sync.message}</div>`}
      <details><summary>Как создать таблицу в Supabase</summary>
        <pre><code>${`create table if not exists astra_sync (
  sync_id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table astra_sync enable row level security;
create policy "astra_all" on astra_sync
  for all to anon using (true) with check (true);`}</code></pre>
        <p class="muted small">Такая настройка даёт доступ к таблице всем, у кого есть ключ. Не публикуй ключ.</p>
      </details>
    </section>`;
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(store.data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `astrastudy-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importBackup(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  let raw;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    toast('Это не JSON-файл', 'error');
    return;
  }
  if (!(raw?.version === DATA_VERSION || isLegacy(raw))) {
    toast('Это не резервная копия AstraStudy', 'error');
    return;
  }
  if (!(await confirmDialog({ title: 'Импортировать копию?', text: 'Записи из файла добавятся к нынешним, включая ранее удалённые.', yes: 'Импортировать' }))) return;
  const incoming = normalizeData(raw);
  const now = Date.now();
  store.update((data) => {
    // Восстановленное считаем свежим, иначе отметки об удалении тут же уберут его снова.
    for (const value of Object.values(incoming)) {
      if (!Array.isArray(value)) continue;
      for (const item of value) {
        if (data.deleted[item.id]) item.updatedAt = now;
        for (const message of item.feed || []) if (data.deleted[message.id]) message.updatedAt = now;
      }
    }
    Object.assign(data, mergeData(data, incoming));
  });
  toast('Копия восстановлена', 'success');
}

async function resetAll() {
  const ok = await confirmDialog({
    title: 'Сбросить всё на этом устройстве?',
    text: 'Будут удалены темы, конспекты, карточки, ключи и настройки в этом браузере. Данные в облаке останутся.',
    yes: 'Да, сбросить', danger: true,
  });
  if (!ok) return;
  runtime.drafts.clear();
  runtime.photos.clear();
  store.reset();
  sync.run('merge');
  toast('Локальные данные удалены');
}

export function SettingsView() {
  const { data } = store;
  const [memorySubject, setMemorySubject] = useDraft('memorySubject', store.local.setup.subjectId);
  const subjectId = validSubject(data, memorySubject);
  return html`
    <div class="page"><div class="column stack">
      <h1>Настройки и профиль</h1>
      <section class="card stack">
        <h2>🇪🇸 Класс</h2>
        <div class="grid three">${GRADES.map((g) => html`
          <button key=${g} class=${`btn ${data.settings.grade === g ? 'primary' : ''}`} aria-pressed=${data.settings.grade === g} onClick=${() => changeSettings((s) => { s.grade = g; })}>${g}</button>`)}</div>
      </section>
      <${Subjects} />
      <section class="card stack">
        <h2>🧠 Память репетитора</h2>
        <${SubjectSelect} data=${data} value=${subjectId} onChange=${setMemorySubject} />
        <${MemoryEditor} key=${subjectId} subjectId=${subjectId} onAdd=${(text) => store.update((d) => addMemory(d, subjectId, text))} />
      </section>
      <${Gemini} />
      <${Cloud} />
      <${PhoneLink} />
      <section class="card stack">
        <h2>Резервная копия</h2>
        <div class="row wrap">
          <button class="btn" onClick=${exportBackup}>Экспорт JSON</button>
          <label class="btn">Импорт JSON<input type="file" accept=".json,application/json" class="sr-only" onChange=${importBackup} /></label>
          <button class="btn bad" onClick=${resetAll}>Сбросить всё</button>
        </div>
      </section>
    </div></div>`;
}

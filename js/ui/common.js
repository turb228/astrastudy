// Переиспользуемые элементы интерфейса.
import { html, useEffect, useRef, useState } from '../lib.js';
import { store, runtime, refresh, toast, openModal, closeModal, useDraft, isBusy } from '../app.js';
import { askTutor } from '../services.js';
import { findTopic } from '../core/path.js';
import { markdownToHtml, inlineToHtml } from '../core/markdown.js';
import { preparePhoto } from '../core/images.js';
import { safeImage, visibleSubjects, LANGS, uid } from '../core/model.js';

const ICONS = {
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  home: 'M4 11l8-7 8 7M6 10v10h4v-6h4v6h4V10',
  chat: 'M5 5h14a1 1 0 011 1v9a1 1 0 01-1 1h-8l-5 4v-4H5a1 1 0 01-1-1V6a1 1 0 011-1z',
  learn: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z',
  folder: 'M3 6a2 2 0 012-2h4l2 3h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z',
  homework: 'M6 3h12a1 1 0 011 1v16a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1zM9 3v18M12 8h4M12 12h4',
  tools: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  settings: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  send: 'M12 19V5M6 11l6-6 6 6',
  clip: 'M21 11l-8.5 8.5a5 5 0 01-7-7L14 4a3.3 3.3 0 014.7 4.7l-8.5 8.5a1.7 1.7 0 01-2.4-2.4L15.5 7',
  camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1zM12 17a3.5 3.5 0 100-7 3.5 3.5 0 000 7z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  cloud: 'M7 18a4 4 0 01-.5-8A6 6 0 0118 9.5 4.3 4.3 0 0117.5 18z',
  target: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 16a4 4 0 100-8 4 4 0 000 8zM12 12h0',
  zap: 'M13 3L5 14h6l-1 7 8-11h-6z',
  back: 'M15 5l-7 7 7 7',
};

export const Icon = ({ name, size = 18 }) => html`
  <svg width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${ICONS[name]} /></svg>`;

export const Md = ({ text, className = '' }) => html`<div class=${`md ${className}`} dangerouslySetInnerHTML=${{ __html: markdownToHtml(text) }}></div>`;
export const Tex = ({ text }) => html`<span class="md-inline" dangerouslySetInnerHTML=${{ __html: inlineToHtml(text) }}></span>`;

export const Progress = ({ value }) => html`
  <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${value}><div style=${`width:${Math.max(value, 3)}%`}></div></div>`;

// Вопрос репетитору по теме; во время задания подсказывает, но не называет ответ.
export function AskSheet({ topicId, task }) {
  const [text, setText] = useDraft(`ask:${topicId}`, '');
  const [photos, setPhotos] = useDraft(`askPhotos:${topicId}`, []);
  const history = (findTopic(store.data, topicId)?.feed || []).filter((e) => e.kind === 'qa').slice(-4);
  const busy = isBusy(`ask:${topicId}`);
  const send = async () => {
    if (!text.trim() && !photos.length) return;
    const sent = { text: text.trim(), photos };
    setText('');
    setPhotos([]);
    if (!(await askTutor(topicId, sent.text, task, sent.photos))) setText((now) => now || sent.text);
  };
  return html`
    ${history.map((q) => html`<div class="stack-s" key=${q.id}><div class="bubble self">${q.question}</div><div class="card"><${Md} text=${q.answer} /></div></div>`)}
    ${busy && html`<${Busy} text="Репетитор отвечает…" />`}
    <${Thumbs} photos=${photos} onRemove=${(id) => setPhotos((all) => all.filter((p) => p.id !== id))} />
    <div class="composer">
      <label class="icon-btn" title="Прикрепить фото"><${Icon} name="clip" /><input type="file" accept="image/*" class="sr-only" onChange=${(e) => addFiles(e, setPhotos)} /></label>
      <textarea rows="2" value=${text} placeholder=${task ? 'Что непонятно в этом задании?' : 'Спроси про тему…'} aria-label="Вопрос" onInput=${(e) => setText(e.target.value)}></textarea>
      <button type="button" class="send" aria-label="Отправить" disabled=${busy} onClick=${send}><${Icon} name="send" /></button>
    </div>`;
}

// Показывает, что запрос идёт: при долгом ожидании добавляются секунды.
export function Busy({ text }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return html`
    <div class="busy" role="status"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span>${text}${seconds >= 8 ? ` · ${seconds} с (обычно до 30 с)` : ''}</span></div>`;
}

export const Empty = ({ icon, title, children }) => html`
  <div class="card empty"><div class="empty-icon">${icon}</div><strong>${title}</strong><div class="muted">${children}</div></div>`;

export function zoom(src) {
  runtime.zoom = src;
  refresh();
}

export const Thumbs = ({ photos, onRemove }) => {
  const items = (photos || []).map((p) => (typeof p === 'string' ? { src: p, full: p } : { src: p.thumb, full: p.full, id: p.id }))
    .filter((p) => safeImage(p.src));
  if (!items.length) return null;
  return html`<div class="thumbs">${items.map((p, i) => html`
    <div class="thumb" key=${p.id || i}>
      <button type="button" class="thumb-view" aria-label="Увеличить фото" onClick=${() => zoom(p.full)}><img src=${p.src} alt="Фото ${i + 1}" /></button>
      ${onRemove && html`<button type="button" class="thumb-remove" aria-label="Убрать фото" onClick=${() => onRemove(p.id)}>×</button>`}
    </div>`)}</div>`;
};

export async function addFiles(event, setPhotos) {
  const input = event.target;
  const files = [...(input.files || [])];
  input.value = '';
  let failed = 0;
  for (const file of files) {
    try {
      const photo = await preparePhoto(file);
      setPhotos((current) => [...current, photo]);
    } catch {
      failed += 1;
    }
  }
  if (failed) toast(`Не удалось прочитать фото: ${failed}. Подойдут JPG и PNG.`, 'error');
}

export const PhotoDrop = ({ photos, setPhotos, label, hint }) => html`
  <div class="stack-s">
    <label class="drop">
      <${Icon} name="camera" size=${22} />
      <strong>${label}</strong>
      ${hint && html`<span class="muted small">${hint}</span>`}
      <input type="file" accept="image/*" multiple class="sr-only" onChange=${(e) => addFiles(e, setPhotos)} />
    </label>
    <${Thumbs} photos=${photos} onRemove=${(id) => setPhotos((all) => all.filter((p) => p.id !== id))} />
  </div>`;

export function addSubject(name) {
  const value = name.trim();
  if (!value) return null;
  const subject = { id: uid('sub'), name: value, icon: '📚', createdAt: Date.now(), updatedAt: Date.now() };
  store.update((d) => { d.subjects.push(subject); });
  return subject;
}

function NewSubjectForm({ onDone }) {
  const [name, setName] = useDraft('newSubjectName', '');
  const submit = (e) => {
    e.preventDefault();
    const subject = addSubject(name);
    if (!subject) return toast('Напиши название предмета', 'warn');
    setName('');
    closeModal();
    return onDone?.(subject.id);
  };
  return html`
    <form class="stack" onSubmit=${submit}>
      <input class="input" value=${name} placeholder="Например: Matemáticas, Inglés, Biología" aria-label="Название предмета" autofocus onInput=${(e) => setName(e.target.value)} />
      <button class="btn primary">Добавить предмет</button>
    </form>`;
}

export const openNewSubject = (onDone) => openModal('Новый предмет', () => html`<${NewSubjectForm} onDone=${onDone} />`);

// В конце списка всегда есть «Новый предмет», чтобы не искать его в настройках.
export const SubjectSelect = ({ data, value, onChange, all }) => html`
  <select class="input" value=${value} onChange=${(e) => (e.target.value === '__new' ? openNewSubject(onChange) : onChange(e.target.value))}>
    ${all && html`<option value="all">Все предметы</option>`}
    ${!all && !visibleSubjects(data).length && html`<option value="">Выбери предмет</option>`}
    ${visibleSubjects(data).map((s) => html`<option key=${s.id} value=${s.id}>${s.icon} ${s.name}</option>`)}
    <option value="__new">➕ Новый предмет…</option>
  </select>`;

export const validSubject = (data, id) => {
  const list = visibleSubjects(data);
  return list.some((s) => s.id === id) ? id : (list[0]?.id || '');
};

// Показывается вместо экрана, пока у ученика нет ни одного предмета.
export function NeedSubject({ title = 'Сначала добавь предмет' }) {
  const [name, setName] = useDraft('firstSubject', '');
  const submit = (e) => {
    e.preventDefault();
    if (addSubject(name)) setName('');
    else toast('Напиши название предмета', 'warn');
  };
  return html`
    <div class="page"><div class="column stack">
      <form class="card stack center" onSubmit=${submit}>
        <div class="empty-icon">📚</div><h2>${title}</h2>
        <div class="muted small">Напиши предмет так, как он называется в школе: например, Matemáticas или Inglés. Потом добавишь остальные.</div>
        <input class="input" value=${name} placeholder="Название предмета" aria-label="Название предмета" onInput=${(e) => setName(e.target.value)} />
        <button class="btn primary big">Добавить</button>
      </form>
    </div></div>`;
}

export const Segmented = ({ options, value, onChange, label }) => html`
  <div class="segmented" role="group" aria-label=${label}>
    ${options.map(([key, text]) => html`
      <button type="button" key=${key} class=${key === value ? 'on' : ''} aria-pressed=${key === value} onClick=${() => onChange(key)}>${text}</button>`)}
  </div>`;

export const LangPicker = ({ codes, value, onChange, label }) => html`
  <${Segmented} label=${label} value=${value} onChange=${onChange}
    options=${codes.map((c) => [c, LANGS[c].label])} />`;

export function Dock({ text, setText, photos, setPhotos, onSend, disabled, placeholder, chips }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, 150)}px`;
  }, [text]);

  const submit = () => {
    if (disabled || (!text.trim() && !photos.length)) return;
    onSend(text.trim(), photos);
    setText('');
    setPhotos([]);
  };
  const onKeyDown = (e) => {
    // На телефоне Enter переносит строку, отправка — кнопкой.
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) {
      e.preventDefault();
      submit();
    }
  };

  return html`
    <div class="dock"><div class="column stack-s">
      ${chips && html`<div class="chips scroll-x">${chips.map(([label, message]) => html`
        <button type="button" class="chip" key=${label} disabled=${disabled} onClick=${() => onSend(message, [])}>${label}</button>`)}</div>`}
      <${Thumbs} photos=${photos} onRemove=${(id) => setPhotos((all) => all.filter((p) => p.id !== id))} />
      <div class="composer">
        <label class="icon-btn" title="Прикрепить фото">
          <${Icon} name="clip" />
          <input type="file" accept="image/*" multiple class="sr-only" onChange=${(e) => addFiles(e, setPhotos)} />
        </label>
        <textarea ref=${ref} rows="1" value=${text} placeholder=${placeholder} aria-label="Сообщение"
          onInput=${(e) => setText(e.target.value)} onKeyDown=${onKeyDown}></textarea>
        <button type="button" class="send" aria-label="Отправить" disabled=${disabled || (!text.trim() && !photos.length)} onClick=${submit}><${Icon} name="send" /></button>
      </div>
    </div></div>`;
}

export function Overlays() {
  const modal = runtime.modal;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (runtime.zoom) zoom(null);
      else if (runtime.modal) closeModal();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  let body = null;
  if (modal?.confirm) {
    body = html`
      <p>${modal.confirm.text}</p>
      <div class="row end">
        <button class="btn" onClick=${closeModal}>Отмена</button>
        <button class=${`btn ${modal.confirm.danger ? 'danger' : 'primary'}`} onClick=${modal.confirm.accept}>${modal.confirm.yes}</button>
      </div>`;
  } else if (modal?.kind === 'markdown') {
    const { text, error } = modal.render();
    body = error ? html`<p class="error-text">${error}</p>` : text ? html`<${Md} text=${text} />` : html`<${Busy} text="Собираю выжимку по теме…" />`;
  } else if (modal) {
    body = modal.render();
  }

  return html`
    ${modal && html`
      <div class="backdrop" onClick=${(e) => e.target === e.currentTarget && closeModal()}>
        <div class=${`modal ${modal.small ? 'small-modal' : ''}`} role="dialog" aria-modal="true" aria-label=${modal.title}>
          <header><h3>${modal.title}</h3><button class="icon-btn" aria-label="Закрыть" onClick=${closeModal}><${Icon} name="close" /></button></header>
          <div class="modal-body stack">${body}</div>
        </div>
      </div>`}
    ${runtime.zoom && html`
      <div class="backdrop zoom" onClick=${() => zoom(null)}>
        <img src=${runtime.zoom} alt="Фото крупно" />
        <button class="icon-btn zoom-close" aria-label="Закрыть"><${Icon} name="close" /></button>
      </div>`}
    <div class="toasts" aria-live="polite">${runtime.toasts.map((t) => html`<div key=${t.id} class=${`toast ${t.type}`}>${t.message}</div>`)}</div>`;
}

// Раздел «Накопитель и архив».
import { html, useState } from '../lib.js';
import { store, runtime, useDraft, toast, isBusy, busyText, confirmDialog, openModal, closeModal } from '../app.js';
import { saveNote, startTopic } from '../services.js';
import { visibleSubjects, subjectById, removeById, examLangFor } from '../core/model.js';
import { activeNotes, archiveNotes, notesAsMaterial } from '../core/actions.js';
import { Icon, Md, Busy, Empty, Thumbs, PhotoDrop, validSubject, Segmented, NeedSubject, openNewSubject } from '../ui/common.js';

const date = (t) => new Date(t).toLocaleDateString('ru-RU');

const NoteBody = ({ note }) => html`<div class="stack-s"><${Md} text=${note.summary} /><${Thumbs} photos=${note.photos} /></div>`;

// ИИ мог неточно прочитать почерк — текст конспекта можно исправить вручную.
function EditNote({ id }) {
  const note = store.data.notes.find((n) => n.id === id);
  const [title, setTitle] = useState(note?.title || '');
  const [summary, setSummary] = useState(note?.summary || '');
  if (!note) return null;
  const save = (e) => {
    e.preventDefault();
    if (!summary.trim()) return toast('Текст не может быть пустым', 'warn');
    store.update((d) => {
      const n = d.notes.find((x) => x.id === id);
      if (n) Object.assign(n, { title: title.trim() || n.title, summary: summary.trim(), updatedAt: Date.now() });
    });
    closeModal();
    return toast('Конспект сохранён', 'success');
  };
  return html`
    <form class="stack" onSubmit=${save}>
      <input class="input" value=${title} aria-label="Заголовок" onInput=${(e) => setTitle(e.target.value)} />
      <textarea class="input" rows="14" value=${summary} aria-label="Текст конспекта" onInput=${(e) => setSummary(e.target.value)}></textarea>
      <div class="muted small">Исправь то, что ИИ прочитал неверно. Формулы пиши между $ и $.</div>
      <button class="btn primary">Сохранить</button>
    </form>`;
}

const editNote = (note) => openModal('Исправить конспект', () => html`<${EditNote} id=${note.id} />`);

async function removeNote(note) {
  if (await confirmDialog({ title: 'Удалить конспект?', text: `«${note.title}» будет удалён на всех устройствах.`, yes: 'Удалить', danger: true })) {
    store.update((d) => removeById(d, 'notes', note.id));
  }
}

function launch(subjectId) {
  const notes = activeNotes(store.data, subjectId);
  if (!notes.length) return;
  const { explainLang } = store.local.setup;
  startTopic({
    subjectId,
    explainLang,
    examLang: examLangFor(subjectById(store.data, subjectId).name),
    material: notesAsMaterial(notes),
    text: `Подготовка по накопленным конспектам (${notes.length}): ${notes.map((n) => n.title).join('; ')}`,
  });
}

async function toArchive(subjectId) {
  const ok = await confirmDialog({ title: 'Сдал контрольную?', text: 'Все активные конспекты по предмету переедут в архив.', yes: 'В архив' });
  if (!ok) return;
  const moved = store.update((d) => archiveNotes(d, subjectId, `Контрольная ${date(Date.now())}`));
  if (moved) toast('Темы перенесены в архив', 'success');
}

export function CollectorView() {
  const { data, local } = store;
  const subjectId = validSubject(data, local.collectorSubject);
  const [text, setText] = useDraft(`noteText:${subjectId}`, '');
  const [photos, setPhotos] = useDraft(`notePhotos:${subjectId}`, []);
  const [query, setQuery] = useDraft('archiveQuery', '');
  const active = activeNotes(data, subjectId);
  const archives = data.archives.filter((a) => a.subjectId === subjectId);
  const archived = local.collectorTab === 'archive';
  const busy = isBusy('note');
  if (!subjectId) return html`<${NeedSubject} />`;

  const save = async () => {
    if (!photos.length && !text.trim()) {
      toast('Добавь фото конспекта или напиши текст', 'warn');
      return;
    }
    const sent = { text, photos };
    if (await saveNote(subjectId, sent.text.trim(), sent.photos)) {
      setText((now) => (now === sent.text ? '' : now));
      setPhotos((now) => now.filter((p) => !sent.photos.includes(p)));
    }
  };

  const q = query.trim().toLowerCase();
  const found = archives.map((folder) => {
    const notes = data.notes.filter((n) => n.archiveId === folder.id);
    const matches = !q || folder.title.toLowerCase().includes(q) ? notes : notes.filter((n) => `${n.title} ${n.summary}`.toLowerCase().includes(q));
    return { folder, notes: matches, show: !q || matches.length > 0 || folder.title.toLowerCase().includes(q) };
  }).filter((x) => x.show);

  return html`
    <div class="page"><div class="column wide stack">
      <div><h1>Накопитель и архив</h1><p class="muted">Скидывай материал после уроков — перед контрольной запустишь обучение одной кнопкой.</p></div>

      <div class="chips scroll-x">${visibleSubjects(data).map((s) => {
        const count = activeNotes(data, s.id).length;
        return html`<button key=${s.id} class=${`chip ${s.id === subjectId ? 'on' : ''}`} onClick=${() => store.setLocal({ collectorSubject: s.id })}>
          ${s.icon} ${s.name}${count > 0 && html`<span class="pill">${count}</span>`}</button>`;
      })}<button class="chip" onClick=${() => openNewSubject((id) => store.setLocal({ collectorSubject: id }))}>➕ Предмет</button></div>

      <div class="card stack">
        <strong>Что прошли сегодня · ${subjectById(data, subjectId).name}</strong>
        <${PhotoDrop} photos=${photos} setPhotos=${setPhotos} label="Фото тетради или доски" hint="Можно несколько" />
        <textarea class="input" rows="2" value=${text} placeholder="Или напиши текстом…" aria-label="Текст конспекта" onInput=${(e) => setText(e.target.value)}></textarea>
        ${busy ? html`<${Busy} text=${busyText('note')} />` : html`<button class="btn primary" onClick=${save}>Распознать и сохранить</button>`}
        ${!busy && runtime.errors.get('note') && html`<div class="error-text small">${runtime.errors.get('note')}</div>`}
      </div>

      <div class="row wrap between">
        <${Segmented} label="Раздел накопителя" value=${archived ? 'archive' : 'active'} onChange=${(collectorTab) => store.setLocal({ collectorTab })}
          options=${[['active', `Активное (${active.length})`], ['archive', `Архив (${archives.length})`]]} />
        ${!archived && active.length > 0 && html`
          <div class="row wrap">
            <button class="btn primary" onClick=${() => launch(subjectId)}>🚀 Начать обучение по накопленному</button>
            <button class="btn good" onClick=${() => toArchive(subjectId)}>🎓 Сдал! В архив</button>
          </div>`}
      </div>

      ${!archived && (active.length ? active.map((n) => html`
        <article class="card stack-s" key=${n.id}>
          <div class="row between">
            <div><strong>${n.title}</strong><div class="muted small">${date(n.createdAt)}</div></div>
            <div class="row">
              <button class="btn compact" onClick=${() => editNote(n)}><${Icon} name="edit" size=${14} /> Исправить</button>
              <button class="icon-btn" aria-label="Удалить конспект" onClick=${() => removeNote(n)}><${Icon} name="trash" size=${16} /></button>
            </div>
          </div>
          <${NoteBody} note=${n} />
        </article>`) : html`<${Empty} icon="🗂️" title="Пока пусто">Загрузи фото после урока.<//>`)}

      ${archived && html`
        <input class="input" type="search" value=${query} placeholder="Поиск по архиву…" aria-label="Поиск по архиву" onInput=${(e) => setQuery(e.target.value)} />
        ${found.length ? found.map(({ folder, notes }) => html`
          <details class="card folder" key=${folder.id} open=${Boolean(q)}>
            <summary><strong>📦 ${folder.title}</strong><span class="muted small">конспектов: ${notes.length}</span></summary>
            <div class="stack">${notes.map((n) => html`
              <div class="sub-card stack-s" key=${n.id}>
                <div class="row between"><strong>${n.title}</strong>
                  <div class="row"><button class="icon-btn tiny" aria-label="Исправить конспект" onClick=${() => editNote(n)}><${Icon} name="edit" size=${14} /></button>
                    <button class="icon-btn tiny" aria-label="Удалить конспект" onClick=${() => removeNote(n)}><${Icon} name="trash" size=${14} /></button></div></div>
                <${NoteBody} note=${n} />
              </div>`)}</div>
          </details>`) : html`<${Empty} icon="📦" title=${q ? 'Ничего не нашлось' : 'Архив пуст'}>Сданные темы появятся здесь.<//>`}`}
    </div></div>`;
}

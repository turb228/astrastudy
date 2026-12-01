// Редактор памяти репетитора по предмету.
import { html } from '../lib.js';
import { store, useDraft } from '../app.js';
import { removeById } from '../core/model.js';

export function MemoryEditor({ subjectId, onAdd }) {
  const notes = store.data.memory.filter((m) => m.subjectId === subjectId);
  const [value, setValue] = useDraft(`memory:${subjectId}`, '');
  const submit = (e) => {
    e.preventDefault();
    if (!value.trim()) return;
    onAdd(value.trim());
    setValue('');
  };
  const edit = (id, text) => store.update((data) => {
    const note = data.memory.find((m) => m.id === id);
    if (!note) return;
    if (!text.trim()) removeById(data, 'memory', id);
    else if (text.trim() !== note.text) Object.assign(note, { text: text.trim(), updatedAt: Date.now() });
  });

  return html`
    <div class="stack-s">
      ${!notes.length && html`<div class="muted small">Пока пусто. Репетитор сам добавит наблюдения, или напиши свои.</div>`}
      ${notes.map((m) => html`
        <div class="memory" key=${m.id}>
          <textarea class="input grow" rows="2" aria-label="Заметка" value=${m.text} onChange=${(e) => edit(m.id, e.target.value)}></textarea>
          <button class="icon-btn tiny" aria-label="Удалить заметку" onClick=${() => store.update((d) => removeById(d, 'memory', m.id))}>×</button>
        </div>`)}
      <form class="row" onSubmit=${submit}>
        <input class="input grow" value=${value} placeholder="Напр.: люблю аналогии из жизни" onInput=${(e) => setValue(e.target.value)} />
        <button class="btn" aria-label="Добавить заметку">+</button>
      </form>
    </div>`;
}

// Раздел «Домашка»: вести по шагам, решение с объяснением, проверка тетради.
import { html, useEffect, useRef } from '../lib.js';
import { store, runtime, useDraft, toast, isBusy, busyText, confirmDialog } from '../app.js';
import { askHomework, replyHomework, checkHomework } from '../services.js';
import { removeById, subjectById } from '../core/model.js';
import { Md, Tex, Busy, Empty, Thumbs, PhotoDrop, SubjectSelect, validSubject, Segmented, Dock, NeedSubject } from '../ui/common.js';

const MODES = {
  guide: {
    title: 'Разбери со мной',
    intro: 'Пришли фото задания или условие. Готовый ответ сразу не дам: проведу по шагам.',
    chips: [['💡 Подсказка', 'Дай маленькую подсказку для следующего шага, ответ не говори'], ['🔍 Разбери этот шаг', 'Я застрял на этом шаге, разбери именно его']],
  },
  solve: {
    title: 'Решение с объяснением',
    intro: 'Пришли задание, а я покажу решение и объясню каждый шаг.',
    chips: [['😵 Объясни проще', 'Не понял. Объясни проще, с примером'], ['🔁 Похожая задача', 'Дай похожую задачу, я решу сам']],
  },
};

function Chat({ subjectId, mode }) {
  const messages = store.data.hwMessages.filter((m) => m.subjectId === subjectId);
  const key = `hw:${subjectId}`;
  const busy = isBusy(key);
  const [text, setText] = useDraft(`hwText:${subjectId}`, '');
  const [photos, setPhotos] = useDraft(`hwPhotos:${subjectId}`, []);
  const scroll = useRef(null);
  const last = messages[messages.length - 1];

  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [messages.length, busy, subjectId]);

  const clear = async () => {
    if (await confirmDialog({ title: 'Очистить чат?', text: 'Переписка по этому предмету будет удалена.', yes: 'Очистить', danger: true })) {
      store.update((d) => { for (const m of d.hwMessages.filter((x) => x.subjectId === subjectId)) removeById(d, 'hwMessages', m.id); });
    }
  };

  return html`
    <div class="workspace-main">
      <div class="feed" ref=${scroll}><div class="column stack">
        ${!messages.length && html`<${Empty} icon="📸" title=${MODES[mode].title}>${MODES[mode].intro}<//>`}
        ${messages.map((m) => (m.role === 'user'
          ? html`<div class="user-msg" key=${m.id}><div class="bubble stack-s"><${Thumbs} photos=${m.photos} />${m.text && html`<div><${Tex} text=${m.text} /></div>`}</div></div>`
          : html`<div class="card tutor" key=${m.id}><${Md} text=${m.text} /></div>`))}
        ${busy && html`<${Busy} text=${busyText(key)} />`}
        ${!busy && last?.role === 'user' && html`
          <div class="card retry"><span class="grow">Ответ не получен.${runtime.errors.get(key) && html`<br /><span class="error-text small">${runtime.errors.get(key)}</span>`}</span><button class="btn primary" onClick=${() => replyHomework(subjectId, mode)}>Повторить запрос</button></div>`}
        ${messages.length > 0 && html`<button class="link" onClick=${clear}>Очистить чат</button>`}
      </div></div>
      <${Dock} text=${text} setText=${setText} photos=${photos} setPhotos=${setPhotos} disabled=${busy} chips=${MODES[mode].chips}
        placeholder="Фото задания или вопрос…" onSend=${(t, p) => { askHomework(subjectId, mode, t, p); }} />
    </div>`;
}

function CheckResult({ check }) {
  const subject = subjectById(store.data, check.subjectId);
  return html`
    <div class="stack-s">
      <div><div class="muted small">${subject.icon} ${subject.name} · ${new Date(check.createdAt).toLocaleDateString('ru-RU')}</div>
        ${check.score !== null && html`<div class=${`grade ${check.score < 5 ? 'low' : ''}`}>${check.score} / 10</div>`}</div>
      <${Md} text=${check.verdict} />
      <${Thumbs} photos=${check.photos} />
      ${check.items.map((item, i) => html`
        <div class=${`result ${item.ok ? 'right' : 'wrong'}`} key=${i}>
          <strong>${item.ok ? '✅' : '❌'} <${Tex} text=${item.task} /></strong>
          <${Md} text=${item.comment} />
        </div>`)}
    </div>`;
}

function Check({ subjectId }) {
  const [photos, setPhotos] = useDraft('checkPhotos', []);
  const [comment, setComment] = useDraft('checkComment', '');
  const busy = isBusy('check');
  const [latest, ...older] = store.data.hwChecks;

  const check = async () => {
    if (!photos.length) {
      toast('Добавь хотя бы одно фото тетради', 'warn');
      return;
    }
    const sent = photos;
    if (await checkHomework(subjectId, sent, comment.trim())) {
      setPhotos((now) => now.filter((p) => !sent.includes(p)));
      setComment('');
    }
  };

  return html`
    <div class="page"><div class="column stack">
      <div class="card stack">
        <div><strong>Проверка по шкале 0–10</strong><div class="muted small">Каждый пункт проверяется отдельно, ошибки попадут в карточки.</div></div>
        <${PhotoDrop} photos=${photos} setPhotos=${setPhotos} label="Фото выполненной работы" hint="Можно несколько страниц" />
        <input class="input" value=${comment} placeholder="Комментарий: например, только упражнения 3 и 4" aria-label="Комментарий" onInput=${(e) => setComment(e.target.value)} />
        ${busy ? html`<${Busy} text=${busyText('check')} />` : html`<button class="btn primary big" onClick=${check}>Проверить мою тетрадь</button>`}
        ${!busy && runtime.errors.get('check') && html`<div class="error-text small">${runtime.errors.get('check')}</div>`}
      </div>
      ${latest && html`<div class="card"><${CheckResult} check=${latest} /></div>`}
      ${older.length > 0 && html`<h2>Прошлые проверки</h2>
        ${older.slice(0, 15).map((c) => html`
          <details class="card folder" key=${c.id}>
            <summary><strong>${subjectById(store.data, c.subjectId).name}${c.score !== null ? ` · ${c.score} / 10` : ''}</strong><span class="muted small">${new Date(c.createdAt).toLocaleDateString('ru-RU')}</span></summary>
            <${CheckResult} check=${c} />
          </details>`)}`}
    </div></div>`;
}

export function HomeworkView() {
  const { data, local } = store;
  const subjectId = validSubject(data, local.homeworkSubject);
  if (!subjectId) return html`<${NeedSubject} />`;
  const mode = ['guide', 'solve', 'check'].includes(local.homeworkMode) ? local.homeworkMode : 'guide';
  return html`
    <div class="workspace">
      <header class="topbar wrap">
        <h1 class="topbar-title">Домашка</h1>
        <div class="select-small"><${SubjectSelect} data=${data} value=${subjectId} onChange=${(homeworkSubject) => store.setLocal({ homeworkSubject })} /></div>
        <${Segmented} label="Режим домашки" value=${mode} onChange=${(homeworkMode) => store.setLocal({ homeworkMode })}
          options=${[['guide', '🤝 По шагам'], ['solve', '📝 Решение'], ['check', '✅ Проверка']]} />
      </header>
      <div class="workspace-body">
        ${mode === 'check' ? html`<${Check} subjectId=${subjectId} />` : html`<${Chat} key=${`${subjectId}:${mode}`} subjectId=${subjectId} mode=${mode} />`}
      </div>
    </div>`;
}

// Раздел «Инструменты»: 3D-карточки и симулятор контрольной.
import { html, useEffect, useState, useRef } from '../lib.js';
import { store, runtime, useDraft, toast, go, isBusy, busyText, openModal, closeModal, confirmDialog } from '../app.js';
import { generateCards, startExam, submitExam, EXAM_MINUTES } from '../services.js';
import { subjectById, removeById, uid, examLangFor } from '../core/model.js';
import { addCards, activeNotes, notesAsMaterial } from '../core/actions.js';
import { findTopic as findSession } from '../core/path.js';
import { Tex, Md, Busy, Empty, PhotoDrop, SubjectSelect, validSubject, Segmented, NeedSubject } from '../ui/common.js';

/* ---------- 3D-карточки ---------- */

const buildQueue = (filter) => store.data.cards
  .filter((c) => filter === 'all' || c.subjectId === filter)
  .sort((a, b) => (a.level || 0) - (b.level || 0))
  .map((c) => c.id);

function AddCardForm({ initialSubject }) {
  const [subjectId, setSubject] = useDraft('newCardSubject', initialSubject);
  const [front, setFront] = useDraft('newCardFront', '');
  const [back, setBack] = useDraft('newCardBack', '');
  const submit = (e) => {
    e.preventDefault();
    if (!front.trim() || !back.trim()) {
      toast('Заполни обе стороны карточки', 'warn');
      return;
    }
    const added = store.update((d) => addCards(d, subjectId, [{ front, back }]));
    toast(added ? 'Карточка добавлена' : 'Такая карточка уже есть', added ? 'success' : 'info');
    setFront('');
    setBack('');
    closeModal();
  };
  return html`
    <form class="stack" onSubmit=${submit}>
      <${SubjectSelect} data=${store.data} value=${validSubject(store.data, subjectId)} onChange=${setSubject} />
      <textarea class="input" rows="2" placeholder="Вопрос, термин, формула…" aria-label="Лицевая сторона" value=${front} onInput=${(e) => setFront(e.target.value)}></textarea>
      <textarea class="input" rows="2" placeholder="Ответ, перевод, объяснение…" aria-label="Обратная сторона" value=${back} onInput=${(e) => setBack(e.target.value)}></textarea>
      <button class="btn primary">Сохранить карточку</button>
    </form>`;
}

function Flashcards() {
  const { data } = store;
  const [filter, setFilter] = useDraft('cardFilter', 'all');
  const [queue, setQueue] = useDraft('cardQueue', null);
  const [flipped, setFlipped] = useDraft('cardFlipped', false);
  const known = useRef(null);

  const inFilter = data.cards.filter((c) => filter === 'all' || c.subjectId === filter);
  const ids = inFilter.map((c) => c.id).join();

  // Очередь строится при смене фильтра; новые карточки встают в начало.
  useEffect(() => {
    setQueue((current) => {
      if (!current || current.filter !== filter) return { filter, list: buildQueue(filter), seen: inFilter.map((c) => c.id) };
      const seen = new Set(current.seen);
      const fresh = inFilter.filter((c) => !seen.has(c.id)).map((c) => c.id);
      return fresh.length ? { ...current, list: [...fresh, ...current.list], seen: [...current.seen, ...fresh] } : current;
    });
  }, [filter, ids]);

  const list = (queue?.filter === filter ? queue.list : []).filter((id) => inFilter.some((c) => c.id === id));
  const card = inFilter.find((c) => c.id === list[0]);

  const rate = (rating) => {
    if (!card) return;
    const rest = list.slice(1);
    if (rating === 'again') rest.splice(Math.min(2, rest.length), 0, card.id);
    if (rating === 'hard') rest.push(card.id);
    store.update((d) => {
      const item = d.cards.find((c) => c.id === card.id);
      if (!item) return;
      item.level = rating === 'good' ? (item.level || 0) + 1 : rating === 'hard' ? Math.max(0, item.level || 0) : 0;
      item.updatedAt = Date.now();
    });
    setFlipped(false);
    setQueue((q) => ({ ...q, list: rest }));
  };

  known.current = { rate, flip: () => setFlipped((f) => !f), active: Boolean(card) };
  useEffect(() => {
    const onKey = (e) => {
      if (runtime.modal || !known.current.active || e.ctrlKey || e.metaKey || e.altKey) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) known.current.flip(); }
      const rating = { 1: 'again', 2: 'hard', 3: 'good' }[e.key];
      if (rating && !e.repeat) known.current.rate(rating);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const topic = findSession(data, store.local.activeTopicId) || data.sessions[0];
  const restart = () => { setQueue({ filter, list: buildQueue(filter), seen: inFilter.map((c) => c.id) }); setFlipped(false); };
  const remove = async () => {
    if (await confirmDialog({ title: 'Удалить карточку?', text: card.front, yes: 'Удалить', danger: true })) {
      store.update((d) => removeById(d, 'cards', card.id));
    }
  };

  return html`
    <div class="stack">
      <div class="row wrap between">
        <div class="row">
          <div class="select-small"><${SubjectSelect} all data=${data} value=${filter} onChange=${(v) => { setFilter(v); setFlipped(false); }} /></div>
          <span class="muted small">в очереди ${list.length} из ${inFilter.length}</span>
        </div>
        <div class="row wrap">
          <button class="btn" onClick=${() => openModal('Новая карточка', () => html`<${AddCardForm} initialSubject=${filter === 'all' ? store.local.setup.subjectId : filter} />`)}>+ Своя карточка</button>
          ${isBusy('cards') ? html`<${Busy} text=${busyText('cards')} />` : html`
            <button class="btn primary" disabled=${!topic} title=${topic ? `Тема: ${topic.title}` : 'Сначала создай тему в обучении'}
              onClick=${() => generateCards(topic.id)}>✨ 6 карточек из темы</button>`}
        </div>
      </div>

      ${card ? html`
        <div class="stage stack">
          <button type="button" class=${`flip ${flipped ? 'flipped' : ''}`} key=${card.id} aria-label="Перевернуть карточку"
            onClick=${(e) => { setFlipped((f) => !f); e.currentTarget.blur(); }}>
            <span class="flip-inner">
              <span class="face front"><span class="muted small">${subjectById(data, card.subjectId).icon} ${subjectById(data, card.subjectId).name}</span>
                <span class="face-text"><${Tex} text=${card.front} /></span><span class="muted small">Нажми, чтобы перевернуть</span></span>
              <span class="face back"><span class="muted small">Ответ</span>
                <span class="face-text"><${Tex} text=${card.back} /></span><span class="muted small">Насколько легко вспомнил?</span></span>
            </span>
          </button>
          <div class="grid three">
            <button class="btn bad" onClick=${() => rate('again')}>❌ Не помню <kbd>1</kbd></button>
            <button class="btn warn" onClick=${() => rate('hard')}>🤔 Сложно <kbd>2</kbd></button>
            <button class="btn good" onClick=${() => rate('good')}>✅ Запомнил <kbd>3</kbd></button>
          </div>
          <button class="link" onClick=${remove}>Удалить эту карточку</button>
          <div class="muted small center wide-only">Пробел — перевернуть, 1 / 2 / 3 — оценить</div>
        </div>`
      : html`<${Empty} icon=${inFilter.length ? '🎉' : '🃏'} title=${inFilter.length ? 'Круг пройден!' : 'Карточек пока нет'}>
          ${inFilter.length ? html`<button class="btn primary" onClick=${restart}>Повторить ещё раз</button>` : 'Добавь свою или создай из темы обучения.'}<//>`}
    </div>`;
}

/* ---------- Симулятор контрольной ---------- */

function ExamSetup() {
  const { data } = store;
  const [source, setSource] = useDraft('examSource', 'session');
  const [subject, setSubject] = useDraft('examSubject', store.local.setup.subjectId);
  const [sessionId, setSessionId] = useDraft('examSession', store.local.activeTopicId);
  const [count, setCount] = useDraft('examCount', 5);
  const [topic, setTopic] = useDraft('examTopic', '');
  const [photos, setPhotos] = useDraft('examPhotos', []);
  const subjectId = validSubject(data, subject);
  const session = findSession(data, sessionId) || data.sessions[0];

  const start = () => {
    const options = { subjectId, count };
    if (source === 'session') {
      if (!session) return toast('Сначала создай тему на главной', 'warn');
      Object.assign(options, { subjectId: session.subjectId, lang: session.examLang, material: `Тема: ${session.title}\n${session.material}` });
    } else if (source === 'collector') {
      const notes = activeNotes(data, subjectId);
      if (!notes.length) return toast('В накопителе по этому предмету пусто', 'warn');
      options.material = notesAsMaterial(notes);
    } else {
      if (!topic.trim() && !photos.length) return toast('Добавь фото или напиши тему', 'warn');
      Object.assign(options, { material: topic.trim(), photos });
    }
    // Язык не выбирается: английский предмет — на английском, остальные — на испанском.
    options.lang ||= examLangFor(subjectById(data, options.subjectId).name);
    return startExam(options);
  };

  return html`
    <div class="card stack">
      <strong>Пробная контрольная с таймером</strong>
      <div class="field"><span>Материал</span>
        <${Segmented} label="Источник материала" value=${source} onChange=${setSource}
          options=${[['session', 'Моя тема'], ['collector', 'Накопитель'], ['photos', 'Свои фото / текст']]} /></div>
      ${source === 'session' ? (session ? html`
        <label class="field"><span>Тема</span>
          <select class="input" value=${session.id} onChange=${(e) => setSessionId(e.target.value)}>
            ${data.sessions.map((s) => html`<option key=${s.id} value=${s.id}>${subjectById(data, s.subjectId).icon} ${s.title}</option>`)}
          </select></label>` : html`<div class="muted small">Тем пока нет.</div>`) : html`
        <label class="field"><span>Предмет</span><${SubjectSelect} data=${data} value=${subjectId} onChange=${setSubject} /></label>`}
      ${source === 'photos' && html`
        <${PhotoDrop} photos=${photos} setPhotos=${setPhotos} label="Фото материала" />
        <textarea class="input" rows="2" value=${topic} placeholder="Или напиши тему текстом…" aria-label="Тема контрольной" onInput=${(e) => setTopic(e.target.value)}></textarea>`}
      <div class="field"><span>Объём</span>
        <${Segmented} label="Число вопросов" value=${count} onChange=${setCount}
          options=${Object.entries(EXAM_MINUTES).map(([n, m]) => [Number(n), `${n} вопр. · ${m} мин`])} /></div>
      ${isBusy('exam') ? html`<${Busy} text=${busyText('exam')} />` : html`<button class="btn primary big" onClick=${start}>▶ Составить и запустить таймер</button>`}
    </div>`;
}

function ExamRunner({ exam }) {
  const [now, setNow] = useState(Date.now());
  const left = Math.max(0, Math.ceil((exam.deadline - now) / 1000));
  const over = left === 0;
  const grading = isBusy('grade');

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  // Время вышло — один раз отправляем на проверку автоматически.
  useEffect(() => {
    const flag = `autoSubmit:${exam.id}`;
    if (over && !runtime.drafts.get(flag)) {
      runtime.drafts.set(flag, true);
      toast('⏰ Время вышло, отправляю на проверку', 'warn');
      submitExam();
    }
  }, [over]);

  const answer = (i, value) => store.setLocal({ exam: { ...exam, questions: exam.questions.map((q, k) => (k === i ? { ...q, answer: value } : q)) } });
  const submit = async () => {
    const empty = exam.questions.filter((q) => !q.answer.trim()).length;
    if (!over && empty && !(await confirmDialog({ title: 'Сдать работу?', text: `Без ответа осталось вопросов: ${empty}.`, yes: 'Сдать' }))) return;
    submitExam();
  };
  const cancel = async () => {
    if (await confirmDialog({ title: 'Отменить контрольную?', text: 'Вариант и ответы будут удалены.', yes: 'Отменить контрольную', danger: true })) store.setLocal({ exam: null });
  };

  return html`
    <div class="stack">
      <div class="card exam-head"><div><strong>${exam.title}</strong><div class="muted small">Отвечай письменно</div></div>
        <div class=${`timer ${left < 60 ? 'low' : ''}`} role="timer">${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}</div></div>
      ${exam.questions.map((q, i) => html`
        <div class="card stack-s" key=${i}>
          <div class="muted small">Вопрос ${i + 1} · баллов: ${q.points}</div>
          <${Md} text=${q.text} />
          <textarea class="input" rows="3" value=${q.answer} disabled=${over || grading} placeholder="Твой ответ…" aria-label=${`Ответ на вопрос ${i + 1}`}
            onInput=${(e) => answer(i, e.target.value)}></textarea>
        </div>`)}
      ${grading ? html`<${Busy} text=${busyText('grade')} />` : html`
        <div class="row"><button class="btn" onClick=${cancel}>Отмена</button><button class="btn good grow big" onClick=${submit}>Сдать и проверить (0–10)</button></div>`}
    </div>`;
}

function ExamResult({ result }) {
  return html`
    <div class="stack-s">
      <div class=${`grade ${result.score < 5 ? 'low' : ''}`}>${result.score} / 10</div>
      <${Md} text=${result.summary} />
      ${result.weakTopics.length > 0 && html`<div class="takeaway"><strong>Повторить: </strong><${Tex} text=${result.weakTopics.join('; ')} /></div>`}
      ${result.questions.map((q, i) => html`
        <div class=${`result ${q.ok ? 'right' : 'wrong'}`} key=${i}>
          <strong>${q.ok ? '✅' : '❌'} Вопрос ${i + 1}</strong>
          <${Md} text=${q.text} />
          <div class="muted small">Твой ответ: ${q.answer || '(пусто)'}</div>
          <${Md} text=${q.feedback} />
          ${q.correct && !q.ok && html`<div class="explain"><strong>Правильно: </strong><${Tex} text=${q.correct} /></div>`}
        </div>`)}
    </div>`;
}

function Exam() {
  const [shownId, setShown] = useDraft('examResult', null);
  const exam = store.local.exam;
  if (exam) return html`<${ExamRunner} key=${exam.id} exam=${exam} />`;
  const shown = store.data.exams.find((e) => e.id === shownId);
  if (shown) {
    return html`<div class="card stack"><div class="row between"><strong>${shown.title}</strong><button class="btn" onClick=${() => setShown(null)}>Новый вариант</button></div><${ExamResult} result=${shown} /></div>`;
  }
  return html`
    <div class="stack">
      <${ExamSetup} />
      ${store.data.exams.length > 0 && html`<h2 class="section-title">Прошлые результаты</h2>
        ${store.data.exams.slice(0, 15).map((e) => html`
          <button class="card list-item plain" key=${e.id} onClick=${() => setShown(e.id)}>
            <span class="grow"><strong>${e.title}</strong><span class="muted small">${subjectById(store.data, e.subjectId).name} · ${new Date(e.createdAt).toLocaleDateString('ru-RU')}</span></span>
            <span class=${`grade small-grade ${e.score < 5 ? 'low' : ''}`}>${e.score}</span>
          </button>`)}`}
    </div>`;
}

export function ToolsView() {
  if (!store.data.subjects.length) return html`<${NeedSubject} />`;
  const exam = store.local.toolsTab === 'exam';
  return html`
    <div class="page"><div class="column wide stack">
      <${Segmented} label="Инструмент" value=${exam ? 'exam' : 'cards'} onChange=${(toolsTab) => go('tools', { toolsTab })}
        options=${[['cards', '🃏 3D-карточки'], ['exam', '⏱ Симулятор контрольной']]} />
      ${exam ? html`<${Exam} />` : html`<${Flashcards} />`}
    </div></div>`;
}

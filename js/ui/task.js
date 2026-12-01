// Поле ответа для каждого типа задания.
import { html, useState, useEffect, useRef } from '../lib.js';
import { Tex } from './common.js';

function Choice({ task, response, setResponse, verdict }) {
  const options = task.type === 'truefalse' ? [[true, '👍 Верно'], [false, '👎 Неверно']] : task.options.map((text, i) => [i, text]);
  return html`
    <div class=${task.type === 'truefalse' ? 'grid two options-grid' : 'stack-s'}>
      ${options.map(([value, text], i) => {
        const state = verdict
          ? (value === task.correct ? 'right' : value === response ? 'wrong' : 'dim')
          : value === response ? 'picked' : '';
        return html`
          <button type="button" key=${i} class=${`option ${state}`} disabled=${Boolean(verdict)} aria-pressed=${value === response} onClick=${() => setResponse(value)}>
            ${task.type === 'choice' && html`<span class="num">${i + 1}</span>`}<${Tex} text=${text} />
          </button>`;
      })}
    </div>`;
}

function Input({ task, response, setResponse, verdict, submit }) {
  const ref = useRef(null);
  const [hint, setHint] = useState(false);
  useEffect(() => { if (matchMedia('(pointer: fine)').matches) ref.current?.focus(); }, []);
  const onKey = (e) => {
    if (e.key === 'Enter' && !e.isComposing && response?.trim()) {
      e.preventDefault();
      submit(response);
    }
  };
  return html`
    <input ref=${ref} class="input answer-input" value=${response || ''} readonly=${Boolean(verdict)} placeholder="Напиши ответ" aria-label="Ответ"
      autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck=${false} onInput=${(e) => setResponse(e.target.value)} onKeyDown=${onKey} />
    ${task.hint && !verdict && (hint ? html`<div class="takeaway"><${Tex} text=${task.hint} /></div>` : html`<button class="link start" onClick=${() => setHint(true)}>💡 Подсказка</button>`)}`;
}

function Order({ task, response, setResponse, verdict }) {
  const [picked, setPicked] = useState([]);
  const change = (next) => {
    setPicked(next);
    setResponse(next.length ? next.map((i) => task.mixed[i]) : null);
  };
  return html`
    <div class="order-line" aria-label="Твой ответ">
      ${picked.map((i) => html`<button type="button" class="token" key=${i} disabled=${Boolean(verdict)} onClick=${() => change(picked.filter((x) => x !== i))}><${Tex} text=${task.mixed[i]} /></button>`)}
    </div>
    <div class="tokens">
      ${task.mixed.map((word, i) => html`
        <button type="button" key=${i} class=${`token ${picked.includes(i) ? 'used' : ''}`} disabled=${Boolean(verdict) || picked.includes(i)} onClick=${() => change([...picked, i])}><${Tex} text=${word} /></button>`)}
    </div>`;
}

function Match({ task, verdict, submit }) {
  const [left, setLeft] = useState(null);
  const [done, setDone] = useState({});
  const [mistakes, setMistakes] = useState(0);
  const [bad, setBad] = useState(null);
  const used = new Set(Object.values(done));

  const pickRight = (index) => {
    if (left === null) return;
    if (task.pairs[left].right !== task.rights[index]) {
      setMistakes(mistakes + 1);
      setBad(index);
      setTimeout(() => setBad(null), 600);
      return;
    }
    const next = { ...done, [left]: index };
    setDone(next);
    setLeft(null);
    if (Object.keys(next).length === task.pairs.length) submit(mistakes);
  };
  const solved = (index) => verdict && done[index] === undefined;

  return html`
    <div class="muted small">Нажми слово слева, затем пару справа.</div>
    <div class="match">
      <div class="stack-s">${task.pairs.map((p, i) => html`
        <button type="button" key=${i} class=${`option ${done[i] !== undefined ? 'right' : left === i ? 'picked' : ''}`}
          disabled=${Boolean(verdict) || done[i] !== undefined} onClick=${() => setLeft(i)}><${Tex} text=${p.left} />${solved(i) && html`<span class="small"> → <${Tex} text=${p.right} /></span>`}</button>`)}</div>
      <div class="stack-s">${task.rights.map((text, i) => html`
        <button type="button" key=${i} class=${`option ${used.has(i) ? 'right' : bad === i ? 'wrong' : ''}`}
          disabled=${Boolean(verdict) || used.has(i)} onClick=${() => pickRight(i)}><${Tex} text=${text} /></button>`)}</div>
    </div>`;
}

export function TaskBody(props) {
  const Body = { choice: Choice, truefalse: Choice, input: Input, order: Order, match: Match }[props.task.type];
  return html`<${Body} ...${props} />`;
}

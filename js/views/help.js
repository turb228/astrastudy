// Страница «Помощь»: что где находится и как учить тему.
import { html } from '../lib.js';
import { go } from '../app.js';

const STEPS = [
  ['📸', 'Загрузи', 'Фото тетради или учебника, можно пачкой'],
  ['🧭', 'Проверка', 'Сайт спросит, что ты уже знаешь, и пропустит это'],
  ['🧩', 'Порции', 'Короткое объяснение, затем задания по одному'],
  ['🏆', 'Экзамен', 'Сдал на 7 из 10 — тема закрыта'],
];

const PLACES = [
  ['🏠', 'Главная', 'Твои темы с процентом и быстрый вопрос репетитору.', 'home', 'Открыть'],
  ['🎯', 'Учить тему', 'Загрузи материалы, и сайт построит путь из шагов.', 'new', 'Начать'],
  ['📸', 'Домашка', 'Подсказки по шагам, готовое решение или проверка тетради с оценкой 0–10.', 'homework', 'Открыть'],
  ['🃏', 'Карточки и контрольная', 'Карточки с переворотом и пробная контрольная с таймером.', 'tools', 'Открыть'],
  ['🗂️', 'Конспекты', 'Фото после уроков по предметам. Перед контрольной учишь всё разом.', 'collector', 'Открыть'],
  ['⚙️', 'Настройки', 'Ключ Gemini, облако, ссылка для телефона, класс и предметы.', 'settings', 'Открыть'],
];

const BUTTONS = [
  ['Проверить', 'primary', 'Показывает, верно ли ты ответил, и объясняет.'],
  ['Не знаю', 'link', 'Засчитывается как ошибка, но сразу показывает ответ.'],
  ['Дальше', 'primary', 'Следующее задание или шаг.'],
  ['✕', 'icon', 'Выйти из урока. Прогресс сохраняется.'],
  ['💬', 'icon', 'Спросить репетитора. Ответ на текущее задание он не скажет.'],
];

const FAQ = [
  ['Репетитор не отвечает', 'Откройте «Настройки», вставьте ключ Gemini и нажмите «Проверить ключ». Если появилась ошибка, прочитайте её: там написана причина.'],
  ['Как открыть на телефоне', 'В «Настройки» нажмите «Скопировать ссылку для телефона», отправьте её себе и откройте на телефоне. Ссылка содержит ваши ключи, никому её не показывайте.'],
  ['Что значит процент у темы', 'Сколько порций вы уже выучили. 100% бывает только после сданного пробного экзамена.'],
  ['Почему вопрос повторился', 'Если вы ошиблись, вопрос вернётся, но сформулированный по-другому. После трёх ошибок он уходит в «Повтор ошибок» в конце темы.'],
  ['Добавить фото в тему', 'Откройте тему и нажмите «Добавить материал». Новые порции появятся в конце пути.'],
  ['Где хранятся данные', 'В этом браузере и в вашем облаке Supabase. Ключ Gemini хранится только на устройстве и в облако не уходит.'],
];

export function HelpView() {
  return html`
    <div class="page"><div class="column wide stack">
      <h1>Как пользоваться</h1>

      <section class="stack-s">
        <h2>Как учить тему</h2>
        <div class="steps">${STEPS.map(([emoji, title, text], i) => html`
          <div class="step-box" key=${title}><span class="step-num">${i + 1}</span><span class="big-emoji">${emoji}</span><strong>${title}</strong><span class="small muted">${text}</span></div>`)}</div>
      </section>

      <section class="stack-s">
        <h2>Что где находится</h2>
        <div class="grid two">${PLACES.map(([emoji, title, text, section, label]) => html`
          <div class="card stack-s" key=${title}>
            <div class="row"><span class="big-emoji">${emoji}</span><strong>${title}</strong></div>
            <span class="muted small">${text}</span>
            <button class="btn compact" onClick=${() => go(section)}>${label}</button>
          </div>`)}</div>
      </section>

      <section class="stack-s">
        <h2>Кнопки в уроке</h2>
        <div class="card stack-s">${BUTTONS.map(([label, kind, text]) => html`
          <div class="legend" key=${label}>
            <span class=${kind === 'primary' ? 'btn primary compact' : kind === 'icon' ? 'icon-btn legend-icon' : 'link'}>${label}</span>
            <span>${text}</span>
          </div>`)}</div>
      </section>

      <section class="stack-s">
        <h2>Частые вопросы</h2>
        ${FAQ.map(([question, answer]) => html`
          <details class="card folder" key=${question}><summary><strong>${question}</strong></summary><p class="muted">${answer}</p></details>`)}
      </section>
    </div></div>`;
}

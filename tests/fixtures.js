// Демо-тема: показывает весь путь без обращения к ИИ (кроме экзамена и вопросов репетитору).
export const DEMO_TOPIC = {
  subjectId: 'bio',
  explainLang: 'RU',
  examLang: 'ES',
  text: 'Демо: la célula',
  material: 'La célula es la unidad básica de los seres vivos. Partes: membrana plasmática, citoplasma, núcleo. Orgánulos: la mitocondria produce energía; el ribosoma fabrica proteínas; el cloroplasto hace la fotosíntesis.',
};

export const DEMO_PLAN = {
  title: 'La célula (демо)',
  steps: [
    {
      title: 'Части клетки',
      focus: 'membrana, citoplasma, núcleo',
      check: [{ type: 'choice', question: '¿Qué parte guarda el material genético?', options: ['El núcleo', 'La membrana', 'El citoplasma', 'La pared'], correct: 0, explanation: 'ADN хранится в ядре.' }],
    },
    {
      title: 'Органоиды',
      focus: 'mitocondria, ribosoma, cloroplasto',
      check: [{ type: 'choice', question: '¿Qué orgánulo produce energía?', options: ['La mitocondria', 'El ribosoma', 'El núcleo', 'La vacuola'], correct: 0, explanation: 'Митохондрия — «электростанция» клетки.' }],
    },
  ],
};

const pair = (main, retry) => ({ main, retry });

export const DEMO_LESSONS = [
  {
    points: [
      { title: 'Клетка — это домик', text: '**La célula** — самая маленькая живая «единица». Как у дома, у неё есть стены, пространство внутри и «кабинет управления».' },
      { title: 'Три главные части', text: '| Español | По-русски |\n|---|---|\n| la membrana | мембрана (граница) |\n| el citoplasma | цитоплазма (внутренняя среда) |\n| el núcleo | ядро (управление, ADN) |' },
    ],
    keyPoint: 'Membrana — граница, citoplasma — внутри, núcleo — управление.',
    glossary: [{ term: 'la membrana', translation: 'мембрана' }, { term: 'el citoplasma', translation: 'цитоплазма' }, { term: 'el núcleo', translation: 'ядро' }],
    tasks: [
      pair(
        { type: 'match', question: 'Соедини пары', pairs: [{ left: 'la membrana', right: 'граница клетки' }, { left: 'el citoplasma', right: 'внутренняя среда' }, { left: 'el núcleo', right: 'хранит ADN' }], explanation: 'Каждая часть делает своё.' },
        { type: 'choice', question: '¿Qué rodea la célula?', options: ['La membrana', 'El núcleo', 'El citoplasma', 'El ADN'], correct: 0, explanation: 'Мембрана окружает клетку.' },
      ),
      pair(
        { type: 'truefalse', question: 'El núcleo contiene el ADN.', correct: true, explanation: 'Да, ADN находится в ядре.' },
        { type: 'truefalse', question: 'El ADN está en la membrana.', correct: false, explanation: 'ADN — в ядре.' },
      ),
      pair(
        { type: 'input', question: 'Напиши по-испански: «ядро» (с артиклем)', answer: 'el núcleo', accept: ['núcleo'], explanation: 'El núcleo — мужской род.', hint: 'Начинается на «el n…»' },
        { type: 'input', question: '¿Cómo se llama el interior líquido de la célula?', answer: 'el citoplasma', accept: ['citoplasma'], explanation: 'Цитоплазма.', hint: 'cito…' },
      ),
      pair(
        { type: 'order', question: 'Собери предложение', tokens: ['La célula', 'es', 'la unidad básica', 'de los seres vivos'], explanation: 'Определение клетки.' },
        { type: 'order', question: 'Собери предложение', tokens: ['El núcleo', 'guarda', 'el material genético'], explanation: 'Роль ядра.' },
      ),
    ],
  },
  {
    points: [{ title: 'Органоиды — это «цеха»', text: '- **mitocondria** — энергия\n- **ribosoma** — белки\n- **cloroplasto** — фотосинтез (только у растений)' }],
    keyPoint: 'Mitocondria — энергия, ribosoma — белки, cloroplasto — фотосинтез.',
    glossary: [{ term: 'la mitocondria', translation: 'митохондрия' }, { term: 'el ribosoma', translation: 'рибосома' }, { term: 'el cloroplasto', translation: 'хлоропласт' }],
    tasks: [
      pair(
        { type: 'choice', question: '¿Qué orgánulo fabrica proteínas?', options: ['El ribosoma', 'La mitocondria', 'El cloroplasto', 'El núcleo'], correct: 0, explanation: 'Рибосома строит белки.' },
        { type: 'input', question: 'Белки строит… (по-испански)', answer: 'el ribosoma', accept: ['ribosoma'], explanation: 'El ribosoma.' },
      ),
      pair(
        { type: 'truefalse', question: 'Las células animales tienen cloroplastos.', correct: false, explanation: 'Хлоропласты есть у растений.' },
        { type: 'choice', question: '¿Qué orgánulo hace la fotosíntesis?', options: ['El cloroplasto', 'El ribosoma', 'La mitocondria', 'La membrana'], correct: 0, explanation: 'Хлоропласт.' },
      ),
    ],
  },
];

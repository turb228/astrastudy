// Единственное место, где подключается UI-библиотека (Preact + htm, без сборки).
export {
  html, render, useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback,
} from 'https://cdn.jsdelivr.net/npm/htm@3.1.1/preact/standalone.module.js';

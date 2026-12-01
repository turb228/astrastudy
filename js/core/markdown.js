// Безопасный Markdown → HTML: весь текст экранируется, формулы отдаются KaTeX.
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// «$-ed$» или «$слово$» — это не формула, показываем обычным текстом.
export function isPlainWord(tex) {
  const t = tex.trim().replace(/^\\(?:text|mathrm)\{([^{}]*)\}$/, '$1');
  return /^-[\p{L}']{1,}$/u.test(t) || /^[\p{L}']{3,}(\s+[\p{L}']+)*$/u.test(t) || /^[Ѐ-ӿ\s-]+$/u.test(t);
}

function defaultMath(tex, display) {
  const katex = globalThis.katex;
  if (!katex) return escapeHtml(display ? `$$${tex}$$` : `$${tex}$`);
  try {
    return katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore', trust: false });
  } catch {
    return escapeHtml(tex);
  }
}

const SLOT = '\u0000';

function protect(source, renderMath) {
  const slots = [];
  const keep = (htmlText) => `${SLOT}${slots.push(htmlText) - 1}${SLOT}`;
  const math = (tex, display) => keep(!display && isPlainWord(tex) ? escapeHtml(tex.trim().replace(/^\\(?:text|mathrm)\{([^{}]*)\}$/, '$1')) : renderMath(tex.trim(), display));

  const pattern = /```[^\n]*\n([\s\S]*?)```|`([^`\n]+)`|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$(?!\s)((?:\\.|[^$\n\\])+?)(?<!\s)\$(?!\d)/g;
  const text = source.replace(pattern, (m, block, code, dd, bracket, paren, single) => {
    if (block !== undefined) return keep(`<pre><code>${escapeHtml(block.replace(/\n$/, ''))}</code></pre>`);
    if (code !== undefined) return keep(`<code>${escapeHtml(code)}</code>`);
    if (dd !== undefined) return math(dd, true);
    if (bracket !== undefined) return math(bracket, true);
    return math(paren ?? single, false);
  });
  return { text, restore: (htmlText) => htmlText.replace(/\u0000(\d+)\u0000/g, (m, i) => slots[+i]) };
}

function inline(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.+?)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![*\w])/g, '$1<em>$2</em>')
    .replace(/~~(.+?)~~/g, '<s>$1</s>');
}

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
const isDivider = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line || '');
const LIST = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/;

function renderBlocks(lines) {
  const out = [];
  let i = 0;
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) out.push(`<p>${paragraph.map(inline).join('<br>')}</p>`);
    paragraph = [];
  };

  while (i < lines.length) {
    const line = lines[i];
    let m;
    if (!line.trim()) { flush(); i += 1; continue; }
    if (line.includes('|') && isDivider(lines[i + 1]) && lines[i + 1].includes('-')) {
      flush();
      const head = cells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      out.push(`<div class="table-wrap"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${
        rows.map((r) => `<tr>${head.map((_, k) => `<td>${inline(r[k] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      flush();
      const level = Math.min(m[1].length + 2, 6);
      out.push(`<h${level}>${inline(m[2])}</h${level}>`);
      i += 1;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out.push('<hr>'); i += 1; continue; }
    if (/^\s*>\s?/.test(line)) {
      flush();
      const quote = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${renderBlocks(quote)}</blockquote>`);
      continue;
    }
    if ((m = LIST.exec(line))) {
      flush();
      const ordered = /\d/.test(m[2]);
      const items = [];
      while (i < lines.length) {
        const item = LIST.exec(lines[i]);
        if (item) {
          items.push({ depth: item[1].length >= 2 ? 1 : 0, text: [item[3]], number: parseInt(item[2], 10) });
          i += 1;
        } else if (/^\s{2,}\S/.test(lines[i]) && items.length) {
          items[items.length - 1].text.push(lines[i++].trim());
        } else break;
      }
      const tag = ordered ? 'ol' : 'ul';
      const start = ordered && items[0].number > 1 ? ` start="${items[0].number}"` : '';
      out.push(`<${tag}${start}>${items.map((it) => `<li${it.depth ? ' class="nested"' : ''}>${it.text.map(inline).join('<br>')}</li>`).join('')}</${tag}>`);
      continue;
    }
    paragraph.push(line);
    i += 1;
  }
  flush();
  return out.join('');
}

export function markdownToHtml(source, { renderMath = defaultMath } = {}) {
  if (source === null || source === undefined || source === '') return '';
  const { text, restore } = protect(String(source).replace(/\u0000/g, '').replace(/\r\n?/g, '\n'), renderMath);
  return restore(renderBlocks(text.split('\n')));
}

export function inlineToHtml(source, { renderMath = defaultMath } = {}) {
  const { text, restore } = protect(String(source ?? '').replace(/\u0000/g, ''), renderMath);
  return restore(inline(text).replace(/\n/g, '<br>'));
}

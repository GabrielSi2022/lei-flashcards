export function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderPlainTextHtml(text) {
  return escapeHtml(text).replace(/\r?\n/g, '<br>');
}

/**
 * Renderiza cards tipo `cloze` substituindo trechos {{...}} por:
 * - Antes de virar: badge visual destacado [ ... ]
 * - Após virar: termo revelado em negrito e cor de destaque dentro da frase completa
 */
export function renderClozeHtml(text, revealed) {
  const source = String(text ?? '');
  const regex = /\{\{([\s\S]*?)\}\}/g;
  let lastIndex = 0;
  let out = '';
  let match;

  while ((match = regex.exec(source)) !== null) {
    if (match.index > lastIndex) {
      out += renderPlainTextHtml(source.slice(lastIndex, match.index));
    }

    const content = match[1].trim();
    if (!revealed) {
      out += '<span class="cloze-blank">[ ... ]</span>';
    } else {
      out += `<span class="cloze-revealed">${renderPlainTextHtml(content)}</span>`;
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < source.length) {
    out += renderPlainTextHtml(source.slice(lastIndex));
  }

  return out;
}

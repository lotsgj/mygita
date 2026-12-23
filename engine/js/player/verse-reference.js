export function splitReference(text) {
  const original = String(text ?? '');
  const match = original.match(/^([^\r\n]*)(?:\r\n|\r|\n)([\s\S]*)$/u);
  if (!match) return { reference: '', verse: original };
  const first = match[1].trim();
  if (!first.startsWith('(') || !first.endsWith(')') || !match[2].trim()) return { reference: '', verse: original };
  return { reference: first, verse: match[2] };
}

export function createVerseReference(reference) {
  if (!reference) return null;
  const element = document.createElement('span');
  element.className = 'verse-source-reference';
  element.lang = 'sa';
  element.textContent = reference;
  return element;
}

export function renderSourceVerse(element, text) {
  const { reference, verse } = splitReference(text);
  const caption = createVerseReference(reference);
  if (!caption) { element.textContent = verse || '—'; return; }
  const body = document.createElement('span');
  body.className = 'verse-source-body';
  body.textContent = verse || '—';
  element.replaceChildren(caption, body);
}

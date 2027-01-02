import { createMediaPlayer } from '../media-player.js';
import { createTextPlayer } from '../text-player.js';
import { renderSourceVerse } from '../verse-reference.js';

const TEXT_FIELDS = [
  { role: 'shloka', field: () => 'source.shloka', language: () => 'sa' },
  { role: 'transliteration', field: (language) => `languages.${language}.transliteration`, language: (language) => language },
  { role: 'meaning', field: (language) => `languages.${language}.meaning`, language: (language) => language },
  { role: 'word', field: (language) => `languages.${language}.wordByWordMeaning`, language: (language) => language }
];

function fieldValue(row, field) { return field.split('.').reduce((value, part) => value && value[part], row) || ''; }

export function createGitaSaraRenderer({ translate = (_key, fallback) => fallback, gitaSaraView = 'two_panel', onGitaSaraViewChange = () => {} } = {}) {
  let root;
  let renderedSid = '';
  let questionsVisible = gitaSaraView !== 'two_panel';
  const mediaPlayer = createMediaPlayer({ translate });
  const textPlayer = createTextPlayer({ translate });

  function mount(container) {
    root = container;
    root.classList.add('gita-sara-root');
    root.innerHTML = `
      <div class="gita-sara-layout">
        <section class="gita-sara-panel gita-sara-media-panel" data-sara-panel="media" aria-label="${translate('gitaSara.media', 'Illustration')}">
          <div class="gita-sara-media-stage" data-role="media-stage"></div>
          <p class="gita-sara-media-caption" data-role="media-caption" hidden></p>
          <button class="gita-sara-corner-nav previous" type="button" data-media-action="previous" aria-label="${translate('gitaSara.previousMedia', 'Previous illustration')}">‹</button>
          <button class="gita-sara-corner-nav next" type="button" data-media-action="next" aria-label="${translate('gitaSara.nextMedia', 'Next illustration')}">›</button>
        </section>
        <article class="gita-sara-panel gita-sara-text-panel" data-sara-panel="text">
          <div class="gita-sara-text gita-sara-shloka" data-role="shloka"></div>
          <div class="gita-sara-text gita-sara-transliteration" data-role="transliteration"></div>
          <div class="gita-sara-text gita-sara-meaning" data-role="meaning"></div>
          <div class="gita-sara-text gita-sara-word" data-role="word"></div>
        </article>
        <section class="gita-sara-panel gita-sara-question-panel" data-sara-panel="questions" aria-label="${translate('gitaSara.questions', 'Contemplation questions')}">
          <button class="gita-sara-question-toggle" type="button" data-text-action="toggle-all" aria-label="${translate('gitaSara.showAllQuestions', 'Show all questions')}" aria-pressed="false">✦</button>
          <div class="gita-sara-question-stage" data-role="question-stage"></div>
          <button class="gita-sara-corner-nav previous" type="button" data-text-action="previous" aria-label="${translate('gitaSara.previousQuestion', 'Previous question')}">‹</button>
          <button class="gita-sara-corner-nav next" type="button" data-text-action="next" aria-label="${translate('gitaSara.nextQuestion', 'Next question')}">›</button>
        </section>
      </div>`;
    mediaPlayer.mount(root.querySelector('[data-sara-panel="media"]'));
    textPlayer.mount(root.querySelector('[data-sara-panel="questions"]'));
    applyQuestionView();
  }

  function applyQuestionView() {
    if (!root) return;
    const questionPanel = root.querySelector('[data-sara-panel="questions"]');
    root.classList.toggle('gita-sara-questions-hidden', !questionsVisible);
    questionPanel.hidden = !questionsVisible;
    requestAnimationFrame(fitText);
  }

  async function toggleQuestions() {
    if (!root) return false;
    const nextVisible = !questionsVisible;
    await onGitaSaraViewChange(nextVisible ? 'three_panel' : 'two_panel');
    questionsVisible = nextVisible;
    applyQuestionView();
    return true;
  }

  function render(row, contentLanguage, panelLanguages = {}) {
    const reset = renderedSid !== row.sid;
    renderedSid = row.sid;
    TEXT_FIELDS.forEach((specification) => {
      const language = panelLanguages[specification.role] || (specification.role === 'shloka' ? 'sa' : contentLanguage);
      const field = specification.field(language);
      const element = root.querySelector(`[data-role="${specification.role}"]`);
      const text = fieldValue(row, field);
      element.dataset.field = field; element.lang = specification.language(language);
      if (specification.role === 'shloka') renderSourceVerse(element, text); else element.textContent = text || '—';
      element.classList.toggle('empty', !text);
    });
    mediaPlayer.render(row.media?.items || [], contentLanguage, reset);
    textPlayer.render(row.contemplation?.lines || [], contentLanguage, reset);
    requestAnimationFrame(fitText);
  }

  function swipePanel(target) {
    return target.closest('[data-sara-panel]')?.dataset.saraPanel;
  }

  function restoreSwipePanel(name) {
    // Resolve after rendering so the new verse height determines the question offset.
    const panel = root.querySelector(`[data-sara-panel="${name}"]`);
    const target = panel && !panel.hidden ? panel : root.querySelector('[data-sara-panel="text"]');
    target.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  function fitElement(role, maximum, minimum) {
    const element = root.querySelector(`[data-role="${role}"]`);
    if (!element?.clientHeight || getComputedStyle(element).display === 'none') return;
    let low = minimum; let high = maximum; let best = minimum;
    while (low <= high) {
      const size = Math.floor((low + high) / 2); element.style.fontSize = `${size}px`;
      if (element.scrollHeight <= element.clientHeight + 1 && element.scrollWidth <= element.clientWidth + 1) { best = size; low = size + 1; } else high = size - 1;
    }
    element.style.fontSize = `${best}px`;
    element.style.overflow = element.querySelector('.verse-source-reference') && (element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1) ? 'auto' : '';
  }
  function fitText() {
    if (!root) return;
    root.querySelectorAll('[data-field]').forEach((element) => { element.style.fontSize = ''; });
    if (matchMedia('(max-width: 760px)').matches || globalThis.document?.documentElement?.classList.contains('mobile-layout')) return;
    const expanded = !questionsVisible;
    fitElement('shloka', expanded ? 36 : 26, 13); fitElement('transliteration', expanded ? 20 : 17, 10);
    fitElement('meaning', expanded ? 28 : 20, 11); fitElement('word', expanded ? 18 : 14, 9);
  }

  return {
    id: 'gita-sara', supportsQuestions: true, questionsVisible: () => questionsVisible,
    mount, render, fitText, toggleQuestions, swipePanel, restoreSwipePanel,
    destroy() { if (root) { root.classList.remove('gita-sara-root'); root.textContent = ''; } root = null; }
  };
}

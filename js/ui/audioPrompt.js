// Startup modal that asks which audio source to use.
// getUserMedia / getDisplayMedia (and AudioContext) need a user gesture, so capture can't
// start on page load by itself — the click on one of these buttons provides that gesture.

/**
 * @param {(source: 'mic'|'system'|'off') => Promise<{ok: boolean, error: Error|null}>} choose
 *        starts the chosen source; on failure the modal stays open to retry or skip.
 */
export function showAudioPrompt(choose) {
  const modal = document.getElementById('audio-modal');
  if (!modal) return;
  const card = modal.querySelector('.modal-card');
  const errorEl = modal.querySelector('.modal-error');
  const buttons = [...modal.querySelectorAll('button[data-source]')];

  const close = () => {
    modal.hidden = true;
    modal.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKey, true);
  };

  async function onClick(e) {
    const btn = e.target.closest('button[data-source]');
    if (!btn || card.getAttribute('aria-busy') === 'true') return;
    const source = btn.dataset.source;
    if (source === 'off') return close();

    errorEl.hidden = true;
    card.setAttribute('aria-busy', 'true');
    const { ok, error } = await choose(source);
    card.removeAttribute('aria-busy');

    if (ok) close();
    else {
      // Keep the modal open so the user can try again or pick the other source.
      errorEl.textContent = error?.message || 'Could not start audio capture.';
      errorEl.hidden = false;
    }
  }

  function onKey(e) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if (e.code === 'KeyH' || e.code === 'KeyR' || e.code === 'Space') {
      // Don't let the global shortcuts fire behind the modal.
      e.stopPropagation();
    }
  }

  modal.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey, true);
  modal.hidden = false;
  buttons[0]?.focus();
}

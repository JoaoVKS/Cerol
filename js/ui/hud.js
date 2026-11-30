// Lightweight DOM HUD: meters, beat indicator, source label, notices and toasts.
// Meter updates only write a transform per bar per frame (no layout thrashing).

export class Hud {
  constructor() {
    this.bars = {};
    for (const el of document.querySelectorAll('.meter')) {
      this.bars[el.dataset.key] = el.querySelector('i');
    }
    this.beatDot = document.getElementById('beat-dot');
    this.sourceLabel = document.getElementById('source-label');
    this.notice = document.getElementById('notice');
    this.toasts = document.getElementById('toasts');
    this._beatTimer = 0;
    this._last = {};
  }

  setSource(label) {
    this.sourceLabel.textContent = `audio: ${label}`;
  }

  showNotice(html) {
    if (!html) {
      this.notice.hidden = true;
      return;
    }
    this.notice.innerHTML = html;
    this.notice.hidden = false;
  }

  toast(message, type = 'info', ms = 4200) {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    this.toasts.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 450);
    }, ms);
  }

  update(dt, audio, camera) {
    this._set('sub', audio.sub);
    this._set('bass', audio.bass);
    this._set('mid', audio.mid);
    this._set('high', audio.high);
    this._set('rms', audio.rms);
    this._set('motion', camera.motion);

    if (audio.beat) {
      this._beatTimer = 0.1;
      this.beatDot.classList.add('on');
    } else if (this._beatTimer > 0) {
      this._beatTimer -= dt;
      if (this._beatTimer <= 0) this.beatDot.classList.remove('on');
    }
  }

  _set(key, v) {
    // Quantize to avoid needless style writes.
    const q = Math.round(Math.min(1, v) * 100);
    if (this._last[key] === q) return;
    this._last[key] = q;
    this.bars[key].style.transform = `scaleX(${q / 100})`;
  }
}

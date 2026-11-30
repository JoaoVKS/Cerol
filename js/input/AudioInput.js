// Audio capture + analysis (Web Audio API).
// Sources: microphone (getUserMedia) or system/tab audio (getDisplayMedia with audio).
// Produces smoothed band levels, RMS and a simple adaptive beat/onset detector.

/** Frequency bands in Hz. */
const BANDS = {
  sub: [20, 60],
  bass: [60, 250],
  mid: [250, 2000],
  high: [2000, 12000],
};

/** Fast-attack / slow-release follower so visuals punch in and decay smoothly. */
function envelope(prev, value, attack, release) {
  const target = Math.min(1.5, value);
  return prev + (target - prev) * (target > prev ? attack : release);
}

export class AudioInputError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Translates getUserMedia/getDisplayMedia DOMExceptions into readable messages. */
function describeMediaError(err, what) {
  switch (err && err.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return new AudioInputError('denied', `${what}: permission denied or the dialog was cancelled.`);
    case 'NotFoundError':
    case 'OverconstrainedError':
      return new AudioInputError('notfound', `${what}: no suitable device found.`);
    case 'NotReadableError':
    case 'AbortError':
      return new AudioInputError('busy', `${what}: the device is busy or could not be started.`);
    case 'NotSupportedError':
    case 'TypeError':
      return new AudioInputError('unsupported', `${what}: not supported by this browser.`);
    default:
      return err instanceof AudioInputError ? err : new AudioInputError('unknown', `${what}: ${err?.message || err}`);
  }
}

export class AudioInput {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.source = null;
    this.stream = null;
    this.mode = 'off';

    this.sensitivity = 1.5;
    this.beatThreshold = 1.4;  // current energy must exceed average × threshold
    this.beatCooldown = 0.18;  // seconds between beats

    /** Public, smoothed metrics in ~0..1 (sensitivity applied). */
    this.metrics = { sub: 0, bass: 0, mid: 0, high: 0, rms: 0, energy: 0, beat: false, beatPulse: 0 };

    this._avg = 0;        // running average of low-end energy (beat detector)
    this._sinceBeat = 1;
    this._raw = { sub: 0, bass: 0, mid: 0, high: 0 };

    /** Callbacks */
    this.onBeat = null;   // (strength) => void
    this.onEnded = null;  // () => void   — stream stopped from the browser UI
  }

  static get supported() {
    return !!(window.AudioContext || window.webkitAudioContext) && !!navigator.mediaDevices;
  }

  /** Lazily creates the AudioContext + AnalyserNode (must follow a user gesture). */
  async _ensureContext() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
      const an = this.ctx.createAnalyser();
      an.fftSize = 2048;
      an.smoothingTimeConstant = this._smoothing ?? 0.75; // value set before the context existed
      an.minDecibels = -95;
      an.maxDecibels = -20;
      this.analyser = an;
      this.freqData = new Uint8Array(an.frequencyBinCount);
      this.timeData = new Float32Array(an.fftSize);

      // Precompute FFT bin ranges for each band.
      const hzPerBin = this.ctx.sampleRate / an.fftSize;
      this.bandBins = {};
      for (const [name, [lo, hi]] of Object.entries(BANDS)) {
        const a = Math.max(1, Math.floor(lo / hzPerBin));
        const b = Math.min(an.frequencyBinCount - 1, Math.ceil(hi / hzPerBin));
        this.bandBins[name] = [a, Math.max(a, b)];
      }
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
  }

  set smoothing(v) {
    if (this.analyser) this.analyser.smoothingTimeConstant = v;
    this._smoothing = v;
  }

  async useMicrophone() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new AudioInputError('unsupported', 'Microphone: requires HTTPS or localhost and a modern browser.');
    }
    this.stop();
    let stream;
    try {
      // Disable voice processing: we want the raw signal for analysis.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        video: false,
      });
    } catch (err) {
      throw describeMediaError(err, 'Microphone');
    }
    await this._attach(stream, stream, 'mic');
  }

  async useSystemAudio() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new AudioInputError('unsupported', 'System audio: screen capture is not supported by this browser.');
    }
    this.stop();
    let stream;
    try {
      // Video is mandatory for getDisplayMedia; we only use its audio track.
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        systemAudio: 'include',
        selfBrowserSurface: 'exclude',
      });
    } catch (err) {
      throw describeMediaError(err, 'System audio');
    }
    if (stream.getAudioTracks().length === 0) {
      stream.getTracks().forEach((t) => t.stop());
      throw new AudioInputError(
        'noaudio',
        'No audio was shared. Pick a tab or screen again and enable "Share tab audio" / "Share system audio".',
      );
    }
    const audioOnly = new MediaStream(stream.getAudioTracks());
    await this._attach(audioOnly, stream, 'system');
  }

  async _attach(audioStream, fullStream, mode) {
    await this._ensureContext();
    this.stream = fullStream;
    this.source = this.ctx.createMediaStreamSource(audioStream);
    // Analyser only — never connected to the destination, so there is no feedback loop.
    this.source.connect(this.analyser);
    this.mode = mode;
    this._avg = 0;

    // If the user stops sharing from the browser bar, fall back to "off".
    for (const track of fullStream.getTracks()) {
      track.addEventListener('ended', () => {
        if (this.stream === fullStream) {
          this.stop();
          this.onEnded?.();
        }
      });
    }
  }

  /** Releases the capture devices (track.stop()) and disconnects the graph. */
  stop() {
    if (this.source) {
      this.source.disconnect();
      this.source = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.mode = 'off';
  }

  /** Call once per frame. dt in seconds. */
  update(dt) {
    const m = this.metrics;
    m.beat = false;
    this._sinceBeat += dt;
    m.beatPulse *= Math.exp(-dt * 6);

    if (!this.source) {
      // Relax towards zero when no source is active.
      const k = Math.exp(-dt * 4);
      m.sub *= k; m.bass *= k; m.mid *= k; m.high *= k; m.rms *= k; m.energy *= k;
      return;
    }

    const an = this.analyser;
    an.getByteFrequencyData(this.freqData);
    an.getFloatTimeDomainData(this.timeData);

    // Band averages (0..1).
    const raw = this._raw;
    for (const name in this.bandBins) {
      const [a, b] = this.bandBins[name];
      let sum = 0;
      for (let i = a; i <= b; i++) sum += this.freqData[i];
      raw[name] = sum / ((b - a + 1) * 255);
    }

    // RMS of the waveform.
    let sq = 0;
    const td = this.timeData;
    for (let i = 0; i < td.length; i++) sq += td[i] * td[i];
    const rms = Math.sqrt(sq / td.length);

    // Sensitivity + fast-attack / slow-release envelopes for nicer visuals.
    const s = this.sensitivity;
    const attack = 1 - Math.exp(-dt * 30);
    const release = 1 - Math.exp(-dt * 6);
    m.sub = envelope(m.sub, raw.sub * s, attack, release);
    m.bass = envelope(m.bass, raw.bass * s, attack, release);
    m.mid = envelope(m.mid, raw.mid * 1.2 * s, attack, release);
    m.high = envelope(m.high, raw.high * 1.6 * s, attack, release);
    m.rms = envelope(m.rms, rms * 3.5 * s, attack, release);
    m.energy = (m.sub + m.bass + m.mid + m.high) * 0.25;

    // ---- Beat / onset detection ----
    // Low-end energy compared against its own running average (adapts to loudness).
    const low = raw.sub * 0.6 + raw.bass * 0.4;
    this._avg += (low - this._avg) * (1 - Math.exp(-dt * 1.5));
    if (
      low > this._avg * this.beatThreshold &&
      low * s > 0.12 &&
      this._sinceBeat > this.beatCooldown
    ) {
      this._sinceBeat = 0;
      m.beat = true;
      const strength = Math.min(1.5, (low / Math.max(1e-3, this._avg) - 1) * 2);
      m.beatPulse = Math.max(m.beatPulse, Math.min(1, 0.5 + strength * 0.5));
      this.onBeat?.(strength);
    }
  }

  dispose() {
    this.stop();
    this.ctx?.close();
    this.ctx = null;
  }
}

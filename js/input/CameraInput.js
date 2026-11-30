// Webcam capture: provides a VideoTexture (for the scene) and cheap image metrics
// (brightness + frame-difference motion) computed on a tiny downsampled canvas.
import * as THREE from 'three';

const SAMPLE_W = 32;
const SAMPLE_H = 24;

export class CameraInputError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export class CameraInput {
  /** @param {HTMLVideoElement} video  element used for both preview and texture */
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.texture = null;           // mirrored, for lines
    this.backgroundTexture = null; // mirrored + cover-fitted, for scene.background

    this.metrics = { brightness: 0, motion: 0 };
    this.motionSensitivity = 2;

    // Downsampled frame buffer for motion detection.
    this._canvas = document.createElement('canvas');
    this._canvas.width = SAMPLE_W;
    this._canvas.height = SAMPLE_H;
    this._ctx2d = this._canvas.getContext('2d', { willReadFrequently: true });
    this._prev = new Float32Array(SAMPLE_W * SAMPLE_H);
    this._hasPrev = false;
    this._frame = 0;

    this.onEnded = null;
  }

  get active() { return !!this.stream; }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new CameraInputError('unsupported', 'Camera: requires HTTPS or localhost and a modern browser.');
    }
    if (this.stream) return;

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
    } catch (err) {
      switch (err?.name) {
        case 'NotAllowedError':
        case 'SecurityError':
          throw new CameraInputError('denied', 'Camera: permission denied. Allow camera access in the address bar and try again.');
        case 'NotFoundError':
        case 'OverconstrainedError':
          throw new CameraInputError('notfound', 'Camera: no camera was found on this device.');
        case 'NotReadableError':
        case 'AbortError':
          throw new CameraInputError('busy', 'Camera: the camera is in use by another application.');
        default:
          throw new CameraInputError('unknown', `Camera: ${err?.message || err}`);
      }
    }

    this.stream = stream;
    this.video.srcObject = stream;
    this.video.muted = true;
    try {
      await this.video.play();
    } catch {
      /* autoplay is allowed for muted video; ignore spurious aborts */
    }
    if (this.video.readyState < 1) {
      await new Promise((res) => this.video.addEventListener('loadedmetadata', res, { once: true }));
    }

    this.texture = new THREE.VideoTexture(this.video);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.wrapS = THREE.RepeatWrapping;
    this.texture.repeat.x = -1; // mirror horizontally (selfie view)

    // Clone shares the same image Source, so the frame is uploaded only once.
    this.backgroundTexture = this.texture.clone();
    this.backgroundTexture.wrapS = THREE.ClampToEdgeWrapping;

    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (this.stream === stream) {
        this.stop();
        this.onEnded?.();
      }
    });

    this._hasPrev = false;
  }

  /** Stops all tracks and frees GPU textures. */
  stop() {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.video.pause();
    this.video.srcObject = null;
    this.texture?.dispose();
    this.backgroundTexture?.dispose();
    this.texture = null;
    this.backgroundTexture = null;
    this.metrics.motion = 0;
    this.metrics.brightness = 0;
  }

  /** Mirrored "object-fit: cover" for the background texture. */
  fitBackground(viewAspect) {
    const tex = this.backgroundTexture;
    const v = this.video;
    if (!tex || !v.videoWidth) return;
    const videoAspect = v.videoWidth / v.videoHeight;
    let rx = 1, ry = 1;
    if (viewAspect > videoAspect) ry = videoAspect / viewAspect;
    else rx = viewAspect / videoAspect;
    tex.repeat.set(-rx, ry);
    tex.offset.set((1 + rx) / 2, (1 - ry) / 2);
  }

  /** Computes brightness and motion (mean absolute luma difference) every other frame. */
  update(dt) {
    const m = this.metrics;
    if (!this.stream || this.video.readyState < 2) {
      m.motion *= Math.exp(-dt * 4);
      return;
    }
    if ((this._frame++ & 1) === 0) {
      this._ctx2d.drawImage(this.video, 0, 0, SAMPLE_W, SAMPLE_H);
      const data = this._ctx2d.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data;
      let lum = 0, diff = 0;
      for (let i = 0, p = 0; p < this._prev.length; i += 4, p++) {
        const y = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255;
        lum += y;
        diff += Math.abs(y - this._prev[p]);
        this._prev[p] = y;
      }
      const n = this._prev.length;
      const motion = this._hasPrev ? Math.min(1.5, (diff / n) * 12 * this.motionSensitivity) : 0;
      this._hasPrev = true;
      const k = motion > m.motion ? 0.5 : 0.12;
      m.motion += (motion - m.motion) * k;
      m.brightness += (lum / n - m.brightness) * 0.2;
    }
  }
}

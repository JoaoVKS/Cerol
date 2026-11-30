// Path generators for ribbon spines.
// Every generator is evaluated as f(u, t) with u ∈ [0, 1] along the line and t = time,
// writing into a plain array/typed array — no allocations in the hot path.
import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const SHAPES = ['flow', 'spiral', 'wave', 'knot', 'attractor'];

/** Small deterministic PRNG so a seed always rebuilds the same composition. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const KNOT_PAIRS = [[2, 3], [3, 2], [2, 5], [3, 4], [3, 5], [5, 2], [3, 7]];
const _euler = new THREE.Euler();
const _mat = new THREE.Matrix4();

/**
 * Builds the random parameters for one path. Called only on (re)configuration,
 * so allocating here is fine.
 */
export function createPathParams(shape, rng, spread) {
  const r = (a, b) => a + (b - a) * rng();

  // Per-path orientation baked into a row-major 3x3 rotation.
  _euler.set(r(0, TAU), r(0, TAU), r(0, TAU));
  const e = _mat.makeRotationFromEuler(_euler).elements; // column-major
  const rot = new Float32Array([e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]]);

  const p = {
    shape,
    rot,
    // Usually replaced by RibbonSystem with an evenly distributed position.
    offset: [r(-1, 1) * spread, r(-1, 1) * spread * 0.6, r(-1, 1) * spread],
    // Shape size grows slower than spread, so more spread means more room between lines.
    scale: (0.6 + spread * 0.25) * r(0.8, 1.15),
    phase: r(0, TAU),
    speed: r(0.6, 1.4),
    // Displacement field phases (audio wobble).
    w1: r(0, TAU), w2: r(0, TAU), w3: r(0, TAU),
    wFreq: r(4, 10),
  };

  switch (shape) {
    case 'flow': {
      // 3 axes × 3 harmonics × (amplitude, frequency, speed, phase): a smooth pseudo-noise curve.
      const h = new Float32Array(36);
      for (let axis = 0; axis < 3; axis++) {
        for (let k = 0; k < 3; k++) {
          const o = (axis * 3 + k) * 4;
          h[o] = r(0.35, 1.1) / (k + 1);
          h[o + 1] = r(0.5, 1.6) * (k + 1);
          h[o + 2] = r(-0.8, 0.8);
          h[o + 3] = r(0, TAU);
        }
      }
      p.harmonics = h;
      p.length = r(3, 6);
      break;
    }
    case 'spiral':
      p.radius = r(0.5, 1.3);
      p.turns = r(2, 6);
      p.height = r(2.5, 5);
      p.spin = r(0.5, 1.2) * (rng() < 0.5 ? -1 : 1);
      break;
    case 'wave':
      p.length = r(5, 9);
      p.ampY = r(0.3, 1.0);
      p.ampZ = r(0.2, 0.8);
      p.freqY = r(1, 3);
      p.freqZ = r(0.5, 2.5);
      p.waveSpeed = r(0.8, 2);
      break;
    case 'knot': {
      const [kp, kq] = KNOT_PAIRS[Math.floor(rng() * KNOT_PAIRS.length)];
      p.p = kp;
      p.q = kq;
      p.radius = r(0.55, 0.9);
      p.tube = r(0.25, 0.45);
      p.arc = r(0.55, 0.9); // fraction of the closed loop that is visible
      break;
    }
    case 'attractor':
      p.attScale = r(0.8, 1.2);
      p.init = [r(-0.5, 0.5), r(-0.5, 0.5), r(-0.5, 0.5)];
      break;
  }
  return p;
}

/**
 * Evaluates a parametric path at u (0..1) and time t; writes xyz into out[o..o+2].
 * The attractor shape is not parametric — it is integrated over time by the Ribbon.
 */
export function samplePath(p, u, t, out, o) {
  let x = 0, y = 0, z = 0;

  switch (p.shape) {
    case 'flow': {
      const s = u * TAU;
      const h = p.harmonics;
      for (let k = 0; k < 3; k++) {
        let i = k * 4;
        x += h[i] * Math.sin(h[i + 1] * s + h[i + 2] * t + h[i + 3]);
        i += 12;
        y += h[i] * Math.sin(h[i + 1] * s + h[i + 2] * t + h[i + 3]);
        i += 12;
        z += h[i] * Math.sin(h[i + 1] * s + h[i + 2] * t + h[i + 3]);
      }
      x += (u - 0.5) * p.length; // backbone so the curve stretches instead of balling up
      break;
    }
    case 'spiral': {
      const env = 0.35 + 0.65 * Math.sin(Math.PI * u);
      const rad = p.radius * env * (1 + 0.2 * Math.sin(t * 0.7 + p.phase));
      const a = p.turns * TAU * u + t * p.spin;
      x = rad * Math.cos(a);
      y = rad * Math.sin(a);
      z = (u - 0.5) * p.height;
      break;
    }
    case 'wave': {
      const s = u * TAU;
      x = (u - 0.5) * p.length;
      y = p.ampY * Math.sin(p.freqY * s + t * p.waveSpeed + p.phase)
        + 0.3 * p.ampY * Math.sin(p.freqY * 2.3 * s - t * 1.3);
      z = p.ampZ * Math.cos(p.freqZ * s + t * p.waveSpeed * 0.7);
      break;
    }
    case 'knot': {
      const s = (u * p.arc + t * 0.04) * TAU;
      const rr = p.radius + p.tube * Math.cos(p.q * s);
      x = rr * Math.cos(p.p * s) * 1.6;
      y = rr * Math.sin(p.p * s) * 1.6;
      z = p.tube * Math.sin(p.q * s) * 1.6 * (1 + 0.3 * Math.sin(t * 0.5 + p.phase));
      break;
    }
  }

  writeTransformed(p, x, y, z, out, o);
}

/** Applies the per-path rotation, scale and offset. */
export function writeTransformed(p, x, y, z, out, o) {
  const m = p.rot;
  const s = p.scale;
  out[o] = (m[0] * x + m[1] * y + m[2] * z) * s + p.offset[0];
  out[o + 1] = (m[3] * x + m[4] * y + m[5] * z) * s + p.offset[1];
  out[o + 2] = (m[6] * x + m[7] * y + m[8] * z) * s + p.offset[2];
}

/** One RK2 step of the Aizawa attractor (state is a length-3 array, mutated). */
export function stepAizawa(state, dt) {
  const k1 = _k1, k2 = _k2;
  aizawa(state[0], state[1], state[2], k1);
  aizawa(state[0] + k1[0] * dt * 0.5, state[1] + k1[1] * dt * 0.5, state[2] + k1[2] * dt * 0.5, k2);
  state[0] += k2[0] * dt;
  state[1] += k2[1] * dt;
  state[2] += k2[2] * dt;
}

function aizawa(x, y, z, out) {
  const a = 0.95, b = 0.7, c = 0.6, d = 3.5, e = 0.25, f = 0.1;
  out[0] = (z - b) * x - d * y;
  out[1] = d * x + (z - b) * y;
  out[2] = c + a * z - (z * z * z) / 3 - (x * x + y * y) * (1 + e * z) + f * z * x * x * x;
}
const _k1 = [0, 0, 0];
const _k2 = [0, 0, 0];

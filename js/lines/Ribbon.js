// A single volumetric line: a spine curve skinned with an elliptical cross-section.
//
// Why not TubeGeometry? Rebuilding it every frame allocates new buffers and Frenet frames.
// Here every ribbon owns fixed-size typed arrays that are rewritten in place each frame,
// and the index/uv buffers are shared by all ribbons. The cross-section is an ellipse,
// so "flatness" morphs smoothly from a round tube (1.0) to a flat ribbon (~0.05).
import * as THREE from 'three';
import { samplePath, stepAizawa, writeTransformed, TAU } from './paths.js';

export const SEGMENTS = 220; // samples along the spine
export const RADIAL = 12;    // segments around the cross-section
const RING = RADIAL + 1;     // +1 duplicated seam vertex for clean UVs
const VERTS = SEGMENTS * RING;
const TRAIL = SEGMENTS - 1;  // attractor history length (last spine point is the live head)
const TRAIL_INTERVAL = 0.012; // attractor sim-time between stored trail samples

// ---- Shared, immutable buffers (built once for all ribbons) ----
const sharedIndex = (() => {
  const idx = new Uint32Array((SEGMENTS - 1) * RADIAL * 6);
  let k = 0;
  for (let i = 0; i < SEGMENTS - 1; i++) {
    for (let j = 0; j < RADIAL; j++) {
      const a = i * RING + j;
      const b = (i + 1) * RING + j;
      const c = (i + 1) * RING + j + 1;
      const d = i * RING + j + 1;
      // Winding chosen so faces point outward (see frame orientation in update()).
      idx[k++] = a; idx[k++] = d; idx[k++] = b;
      idx[k++] = b; idx[k++] = d; idx[k++] = c;
    }
  }
  return new THREE.BufferAttribute(idx, 1);
})();

const sharedUV = (() => {
  const uv = new Float32Array(VERTS * 2);
  for (let i = 0; i < SEGMENTS; i++) {
    for (let j = 0; j < RING; j++) {
      const o = (i * RING + j) * 2;
      uv[o] = i / (SEGMENTS - 1);
      uv[o + 1] = j / RADIAL;
    }
  }
  return new THREE.BufferAttribute(uv, 2);
})();

// Cross-section angle table (twist is applied via angle addition, so no per-vertex trig).
const COS_J = new Float32Array(RING);
const SIN_J = new Float32Array(RING);
for (let j = 0; j < RING; j++) {
  COS_J[j] = Math.cos((j / RADIAL) * TAU);
  SIN_J[j] = Math.sin((j / RADIAL) * TAU);
}

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Ribbon {
  constructor(material) {
    this.positions = new Float32Array(VERTS * 3);
    this.normals = new Float32Array(VERTS * 3);

    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage);
    this.nrmAttr = new THREE.BufferAttribute(this.normals, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('normal', this.nrmAttr);
    geo.setAttribute('uv', sharedUV);
    geo.setIndex(sharedIndex);
    this.geometry = geo;

    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false; // vertices move every frame; bounds would be stale anyway
    this.mesh.visible = false;
    this.material = material;

    // Spine + parallel-transport frame (T tangent, N normal, B binormal), flat xyz arrays.
    this.spine = new Float32Array(SEGMENTS * 3);
    this.T = new Float32Array(SEGMENTS * 3);
    this.N = new Float32Array(SEGMENTS * 3);
    this.B = new Float32Array(SEGMENTS * 3);
    this.prevN = new THREE.Vector3(0, 1, 0); // keeps frames temporally coherent

    // Attractor state (ring buffer trail).
    this.trail = new Float32Array(TRAIL * 3);
    this.trailWrite = 0;
    this.trailAcc = 0;
    this.att = [0, 0, 0];

    this.active = false;
    this.transient = false;
    this.age = 0;
    this.life = Infinity;
    this.params = null;
    this.hue = 0;
    this.variant = 0;     // used by the "mixed" material preset
    this.thickMul = 1;
  }

  /** Assigns new path parameters. Allocation-free for the geometry. */
  configure(params, { hue, variant, thickMul, transient = false, life = Infinity }) {
    this.params = params;
    this.hue = hue;
    this.variant = variant;
    this.thickMul = thickMul;
    this.transient = transient;
    this.life = life;
    this.age = 0;
    this.active = true;
    this.mesh.visible = true;
    this.geometry.setDrawRange(0, Infinity);
    if (params.shape === 'attractor') this._initAttractor();
  }

  deactivate() {
    this.active = false;
    this.mesh.visible = false;
  }

  _initAttractor() {
    const s = this.att;
    s[0] = this.params.init[0]; s[1] = this.params.init[1]; s[2] = this.params.init[2];
    for (let i = 0; i < 1500; i++) stepAizawa(s, 0.01); // settle onto the attractor
    for (let i = 0; i < TRAIL; i++) {
      for (let k = 0; k < 3; k++) stepAizawa(s, TRAIL_INTERVAL / 3);
      this._pushTrail();
    }
    this.trailAcc = 0;
  }

  _pushTrail() {
    const o = this.trailWrite * 3;
    this.trail[o] = this.att[0];
    this.trail[o + 1] = this.att[1];
    this.trail[o + 2] = this.att[2] - 0.7; // re-center (Aizawa lives around z≈0.7)
    this.trailWrite = (this.trailWrite + 1) % TRAIL;
  }

  _advanceAttractor(simDt) {
    // Fixed sub-steps keep the integration stable at any frame rate.
    let remaining = Math.min(simDt * 0.35, 0.1);
    while (remaining > 1e-6) {
      const h = Math.min(0.004, remaining);
      stepAizawa(this.att, h);
      remaining -= h;
      this.trailAcc += h;
      if (this.trailAcc >= TRAIL_INTERVAL) {
        this.trailAcc -= TRAIL_INTERVAL;
        this._pushTrail();
      }
    }
  }

  /**
   * Rebuilds spine, frames and skin in place.
   * g: { time, dt, thickness, flatness, twist, wobble, radiusScale }
   */
  update(g) {
    const p = this.params;
    const sp = this.spine;
    const t = g.time * p.speed + p.phase;

    if (this.transient) {
      this.age += g.realDt;
      if (this.age >= this.life) {
        this.deactivate();
        return;
      }
    }

    // ---- 1) Spine positions ----
    if (p.shape === 'attractor') {
      this._advanceAttractor(g.dt * p.speed);
      const sc = p.attScale;
      for (let i = 0; i < TRAIL; i++) {
        const o = ((this.trailWrite + i) % TRAIL) * 3;
        writeTransformed(p, this.trail[o] * sc, this.trail[o + 1] * sc, this.trail[o + 2] * sc, sp, i * 3);
      }
      writeTransformed(p, this.att[0] * sc, this.att[1] * sc, (this.att[2] - 0.7) * sc, sp, TRAIL * 3);
    } else {
      for (let i = 0; i < SEGMENTS; i++) samplePath(p, i / (SEGMENTS - 1), t, sp, i * 3);
    }

    // Audio/camera driven displacement: a cheap travelling sine field, faded at the tips.
    const amp = g.wobble * p.scale;
    if (amp > 1e-4) {
      const f = p.wFreq;
      const ph = g.time * 4;
      for (let i = 0; i < SEGMENTS; i++) {
        const u = i / (SEGMENTS - 1);
        const env = Math.sin(Math.PI * u) * amp;
        const o = i * 3;
        sp[o] += env * Math.sin(u * f + ph + p.w1);
        sp[o + 1] += env * Math.sin(u * f * 1.3 - ph * 1.1 + p.w2);
        sp[o + 2] += env * Math.cos(u * f * 0.7 + ph * 0.9 + p.w3);
      }
    }

    // ---- 2) Parallel-transport frames ----
    const T = this.T, N = this.N, B = this.B;
    const last = SEGMENTS - 1;
    for (let i = 0; i < SEGMENTS; i++) {
      const a = Math.max(0, i - 1) * 3;
      const b = Math.min(last, i + 1) * 3;
      let tx = sp[b] - sp[a], ty = sp[b + 1] - sp[a + 1], tz = sp[b + 2] - sp[a + 2];
      const len = Math.hypot(tx, ty, tz) || 1;
      T[i * 3] = tx / len; T[i * 3 + 1] = ty / len; T[i * 3 + 2] = tz / len;
    }

    // First normal: last frame's normal projected onto the new normal plane (no popping).
    {
      const tx = T[0], ty = T[1], tz = T[2];
      let nx = this.prevN.x, ny = this.prevN.y, nz = this.prevN.z;
      let d = nx * tx + ny * ty + nz * tz;
      nx -= d * tx; ny -= d * ty; nz -= d * tz;
      let len = Math.hypot(nx, ny, nz);
      if (len < 1e-3) {
        // Degenerate: pick any axis not parallel to T.
        if (Math.abs(ty) < 0.9) { nx = 0; ny = 1; nz = 0; } else { nx = 1; ny = 0; nz = 0; }
        d = nx * tx + ny * ty + nz * tz;
        nx -= d * tx; ny -= d * ty; nz -= d * tz;
        len = Math.hypot(nx, ny, nz);
      }
      N[0] = nx / len; N[1] = ny / len; N[2] = nz / len;
      this.prevN.set(N[0], N[1], N[2]);
    }
    for (let i = 0; i < SEGMENTS; i++) {
      const o = i * 3;
      if (i > 0) {
        // Transport previous normal: remove the component along the new tangent.
        let nx = N[o - 3], ny = N[o - 2], nz = N[o - 1];
        const d = nx * T[o] + ny * T[o + 1] + nz * T[o + 2];
        nx -= d * T[o]; ny -= d * T[o + 1]; nz -= d * T[o + 2];
        const len = Math.hypot(nx, ny, nz) || 1;
        N[o] = nx / len; N[o + 1] = ny / len; N[o + 2] = nz / len;
      }
      // B = T × N
      B[o] = T[o + 1] * N[o + 2] - T[o + 2] * N[o + 1];
      B[o + 1] = T[o + 2] * N[o] - T[o] * N[o + 2];
      B[o + 2] = T[o] * N[o + 1] - T[o + 1] * N[o];
    }

    // ---- 3) Skin the cross-sections ----
    let lifeEnv = 1;
    if (this.transient) {
      const k = this.age / this.life;
      lifeEnv = smoothstep(0, 0.12, k) * (1 - smoothstep(0.55, 1, k));
      // Grow the line in from its tail during the first part of its life.
      const reveal = Math.min(1, this.age / (this.life * 0.35));
      const segs = Math.max(1, Math.floor(reveal * (SEGMENTS - 1)));
      this.geometry.setDrawRange(0, segs * RADIAL * 6);
    }

    const baseR = g.thickness * this.thickMul * g.radiusScale * lifeEnv;
    const flat = Math.max(0.03, g.flatness);
    const twist = g.twist * TAU;
    const twistT = t * 0.6 * Math.sign(g.twist || 1);
    const pos = this.positions, nrm = this.normals;

    for (let i = 0; i < SEGMENTS; i++) {
      const u = i / (SEGMENTS - 1);
      const o = i * 3;
      // Tapered tips + a slow organic bulge along the length.
      const taper = smoothstep(0, 0.08, u) * smoothstep(1, 0.9, u);
      const rx = baseR * taper * (1 + 0.25 * Math.sin(u * 9 + t * 1.3 + p.w2));
      const ry = rx * flat;

      const ang = twist * u + twistT;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const px = sp[o], py = sp[o + 1], pz = sp[o + 2];
      const Nx = N[o], Ny = N[o + 1], Nz = N[o + 2];
      const Bx = B[o], By = B[o + 1], Bz = B[o + 2];

      let v = i * RING * 3;
      for (let j = 0; j < RING; j++, v += 3) {
        // cos/sin(θj + ang) by angle addition.
        const c = COS_J[j] * ca - SIN_J[j] * sa;
        const s = SIN_J[j] * ca + COS_J[j] * sa;
        // Ellipse point: N*c*rx + B*s*ry. Ellipse normal ∝ N*c*ry + B*s*rx (here using flat ratio).
        const ox = c * rx, oy = s * ry;
        pos[v] = px + Nx * ox + Bx * oy;
        pos[v + 1] = py + Ny * ox + By * oy;
        pos[v + 2] = pz + Nz * ox + Bz * oy;

        let nx = Nx * c * flat + Bx * s;
        let ny = Ny * c * flat + By * s;
        let nz = Nz * c * flat + Bz * s;
        const l = Math.hypot(nx, ny, nz) || 1;
        nrm[v] = nx / l; nrm[v + 1] = ny / l; nrm[v + 2] = nz / l;
      }
    }

    this.posAttr.needsUpdate = true;
    this.nrmAttr.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}

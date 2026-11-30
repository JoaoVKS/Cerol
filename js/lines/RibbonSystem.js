// Owns a pool of Ribbon instances. Ribbons are created lazily up to MAX_RIBBONS and then
// recycled forever: changing the line count, regenerating or spawning beat pulses never
// allocates new geometry once the pool is warm.
import * as THREE from 'three';
import { Ribbon } from './Ribbon.js';
import { createPathParams, mulberry32, SHAPES } from './paths.js';

export const MAX_RIBBONS = 72;

export class RibbonSystem {
  /**
   * @param {THREE.Object3D} parent
   * @param {() => THREE.Material} createMaterial  factory for per-ribbon materials
   * @param {(ribbon: Ribbon) => void} onConfigure  called after a ribbon gets new params/hue
   */
  constructor(parent, createMaterial, onConfigure) {
    this.group = new THREE.Group();
    parent.add(this.group);
    this.createMaterial = createMaterial;
    this.onConfigure = onConfigure;
    this.pool = [];
    this.seed = (Math.random() * 1e9) | 0;
    this.rng = mulberry32(this.seed);
    this._slot = 0; // index into the even placement sequence
  }

  get ribbons() { return this.pool; }

  _obtain() {
    for (const r of this.pool) if (!r.active) return r;
    if (this.pool.length < MAX_RIBBONS) {
      const r = new Ribbon(this.createMaterial());
      this.pool.push(r);
      this.group.add(r.mesh);
      return r;
    }
    // Pool exhausted: recycle the oldest transient pulse, if any.
    let oldest = null;
    for (const r of this.pool) if (r.transient && (!oldest || r.age > oldest.age)) oldest = r;
    return oldest;
  }

  _pickShape(shape) {
    return shape === 'mixed' ? SHAPES[Math.floor(this.rng() * SHAPES.length)] : shape;
  }

  _configure(ribbon, s, opts = {}) {
    const rng = this.rng;
    const shape = this._pickShape(opts.shape || s.lines.shape);
    const spread = s.lines.spread * (opts.spreadMul || 1);
    const params = createPathParams(shape, rng, spread);
    this._placeEvenly(params.offset, spread);
    ribbon.configure(params, {
      hue: (s.material.hue + (rng() - 0.5) * s.material.hueSpread + 1) % 1,
      variant: Math.floor(rng() * 3),
      thickMul: 0.6 + rng() * 0.8,
      transient: !!opts.transient,
      life: opts.life ?? Infinity,
    });
    this.onConfigure(ribbon);
  }

  /**
   * Golden-angle (Fibonacci sphere) placement: consecutive lines land far apart, so
   * any count covers the volume evenly instead of clumping like independent randoms.
   * Writes into `out` (the params' offset array); the volume is flattened vertically.
   */
  _placeEvenly(out, spread) {
    const k = this._slot++;
    const y = 1 - ((k * 0.618034 + 0.5) % 1) * 2;           // stratified height in [-1, 1]
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const a = k * 2.399963 + this.rng() * 0.4;                // golden angle + jitter
    const rad = spread * (0.75 + this.rng() * 0.75);
    out[0] = Math.cos(a) * ring * rad;
    out[1] = y * rad * 0.55;
    out[2] = Math.sin(a) * ring * rad;
  }

  baseCount() {
    let n = 0;
    for (const r of this.pool) if (r.active && !r.transient) n++;
    return n;
  }

  transientCount() {
    let n = 0;
    for (const r of this.pool) if (r.active && r.transient) n++;
    return n;
  }

  /** Adds or removes persistent lines until `count` are active. */
  setCount(count, s) {
    let current = this.baseCount();
    while (current < count) {
      const r = this._obtain();
      if (!r) break;
      this._configure(r, s);
      current++;
    }
    // Remove from the end of the pool so the oldest lines stay stable.
    for (let i = this.pool.length - 1; i >= 0 && current > count; i--) {
      const r = this.pool[i];
      if (r.active && !r.transient) { r.deactivate(); current--; }
    }
  }

  /** New random seed and new paths for every persistent line. */
  regenerate(s) {
    this.seed = (Math.random() * 1e9) | 0;
    this.rng = mulberry32(this.seed);
    this._slot = 0;
    this.clearTransient();
    for (const r of this.pool) if (r.active) this._configure(r, s);
  }

  /** Short-lived line that grows in and fades out (beat / onset pulses). */
  spawnPulse(s, strength = 1) {
    if (this.transientCount() >= s.lines.pulseLimit) return;
    const r = this._obtain();
    if (!r) return;
    this._configure(r, s, {
      transient: true,
      life: s.lines.pulseLife * (0.7 + 0.6 * Math.min(1, strength)),
      spreadMul: 0.8 + this.rng() * 0.5,
    });
  }

  clearTransient() {
    for (const r of this.pool) if (r.transient) r.deactivate();
  }

  clearAll() {
    for (const r of this.pool) r.deactivate();
  }

  /** Re-applies hues (after hue/spread edits) without changing paths. */
  recolor(s) {
    const rng = mulberry32(this.seed ^ 0x9e3779b9);
    for (const r of this.pool) {
      r.hue = (s.material.hue + (rng() - 0.5) * s.material.hueSpread + 1) % 1;
      if (r.active) this.onConfigure(r);
    }
  }

  update(g) {
    for (const r of this.pool) if (r.active) r.update(g);
  }
}

// Stylised screen effects in a single full-screen pass (runs after tone mapping, in display
// space): glitch, pixelate, chromatic aberration, colour grading, vignette, scanlines, grain.
// Every effect is neutral at its default value; postfx.js skips the pass when all are neutral.

import { Vector2 } from 'three';

export const EffectsShader = {
  name: 'CerolEffectsShader',

  uniforms: {
    tDiffuse: { value: null },
    resolution: { value: new Vector2(1, 1) }, // drawing-buffer size in device pixels
    pixelRatio: { value: 1 },
    time: { value: 0 },

    saturation: { value: 1 },
    contrast: { value: 1 },
    hueShift: { value: 0 },        // in turns (0..1)
    aberration: { value: 0 },
    grain: { value: 0 },
    grainSize: { value: 1.5 },     // CSS pixels
    vignette: { value: 0 },
    pixelate: { value: 1 },        // block size in CSS pixels, 1 = off
    scanlines: { value: 0 },
    glitch: { value: 0 },
  },

  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,

  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 resolution;
    uniform float pixelRatio;
    uniform float time;

    uniform float saturation;
    uniform float contrast;
    uniform float hueShift;
    uniform float aberration;
    uniform float grain;
    uniform float grainSize;
    uniform float vignette;
    uniform float pixelate;
    uniform float scanlines;
    uniform float glitch;

    varying vec2 vUv;

    // Sine-free hash (stable for large inputs).
    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    // Rotates a colour around the grey axis (hue shift that keeps luminance roughly intact).
    vec3 hueRotate(vec3 c, float angle) {
      const vec3 k = vec3(0.57735026);
      float ca = cos(angle);
      return c * ca + cross(k, c) * sin(angle) + k * dot(k, c) * (1.0 - ca);
    }

    void main() {
      vec2 uv = vUv;

      // ---- Glitch: during short bursts, random horizontal slices jump sideways ----
      float slice = 0.0;
      if (glitch > 0.0) {
        float t = floor(time * 15.0);                              // new pattern 15×/s
        float burst = step(1.0 - min(glitch, 1.0), hash12(vec2(t, 7.31)));
        float rows = floor(mix(8.0, 48.0, hash12(vec2(t, 2.17))));
        float row = floor(uv.y * rows);
        float moves = step(0.6, hash12(vec2(row, t)));             // ~40% of the slices
        slice = burst * moves * (hash12(vec2(row, t + 9.0)) - 0.5) * 0.2 * (0.4 + glitch);
        uv.x = fract(uv.x + slice);
      }

      // ---- Pixelate: snap the lookup to a coarse grid ----
      if (pixelate > 1.0) {
        vec2 cell = pixelate * pixelRatio / resolution;
        uv = (floor(uv / cell) + 0.5) * cell;
      }

      // ---- Chromatic aberration: radial RGB split, stronger towards the edges ----
      vec2 offset = (uv - 0.5) * aberration * 0.03 + vec2(slice * 0.25, 0.0);
      vec3 col;
      if (dot(offset, offset) > 0.0) {
        col.r = texture2D(tDiffuse, uv + offset).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, uv - offset).b;
      } else {
        col = texture2D(tDiffuse, uv).rgb;
      }

      // ---- Colour grading ----
      col = (col - 0.5) * contrast + 0.5;
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, saturation);
      if (hueShift != 0.0) col = hueRotate(col, hueShift * 6.2831853);

      // ---- Vignette ----
      col *= 1.0 - vignette * smoothstep(0.2, 0.75, length(vUv - 0.5));

      // ---- Scanlines (3 CSS px period) ----
      if (scanlines > 0.0) {
        float line = 0.5 + 0.5 * cos(gl_FragCoord.y / pixelRatio * 2.0943951);
        col *= 1.0 - scanlines * (1.0 - line) * 0.7;
      }

      // ---- Film grain (24 fps, so it flickers like film rather than TV static) ----
      if (grain > 0.0) {
        vec2 cellPos = floor(gl_FragCoord.xy / max(1.0, grainSize * pixelRatio));
        float n = hash12(cellPos + mod(floor(time * 24.0), 97.0) * vec2(17.0, 59.0)) - 0.5;
        col += n * grain * 0.35;
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

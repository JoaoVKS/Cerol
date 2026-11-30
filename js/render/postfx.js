// Post-processing chain:
//   scene → UnrealBloom → OutputPass (tone mapping + sRGB) → FXAA | SMAA → Effects
// The scene renders into a half-float target so emissive values > 1 survive until bloom.
// Anti-aliasing is selectable:
//   - MSAA smooths geometry edges, but it is resolved in HDR before tone mapping, so very bright
//     edges (neon, chrome highlights) can still look jagged.
//   - FXAA / SMAA run after tone mapping, on the final image, and catch those edges too.
//   - MSAA + SMAA combines both.
// FXAA / SMAA come before the stylised effects so grain, scanlines and pixels stay crisp.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { EffectsShader } from './effectsShader.js';

/** Anti-aliasing modes for the panel (label → value). */
export const AA_MODES = {
  Off: 'off',
  'FXAA (fast)': 'fxaa',
  SMAA: 'smaa',
  'MSAA 4×': 'msaa',
  'MSAA 4× + SMAA (best)': 'msaa+smaa',
};

/**
 * @param {object} s  full settings object (reads s.bloom and s.effects)
 */
export function createPostFX(renderer, scene, camera, s) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const w0 = Math.max(1, size.x), h0 = Math.max(1, size.y);
  const maxSamples = renderer.capabilities.maxSamples || 0;

  const target = new THREE.WebGLRenderTarget(w0, h0, { type: THREE.HalfFloatType });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));

  const bloom = new UnrealBloomPass(new THREE.Vector2(w0, h0), s.bloom.strength, s.bloom.radius, s.bloom.threshold);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const fxaa = new ShaderPass(FXAAShader);
  composer.addPass(fxaa);

  const smaa = new SMAAPass(w0, h0);
  composer.addPass(smaa);

  const effects = new ShaderPass(EffectsShader);
  composer.addPass(effects);

  /** Extra effect amounts added on top of the settings each frame (audio reactivity). */
  const drive = { aberration: 0, glitch: 0 };

  let samples = -1;
  let time = 0;

  function updateSizeUniforms() {
    const buf = renderer.getDrawingBufferSize(new THREE.Vector2());
    const bw = Math.max(1, buf.x), bh = Math.max(1, buf.y);
    fxaa.material.uniforms.resolution.value.set(1 / bw, 1 / bh);
    effects.uniforms.resolution.value.set(bw, bh);
    effects.uniforms.pixelRatio.value = renderer.getPixelRatio();
  }

  const api = {
    composer,
    bloom,
    drive,

    /** @param {'off'|'fxaa'|'smaa'|'msaa'|'msaa+smaa'} mode */
    setAntialias(mode) {
      const want = mode.startsWith('msaa') ? Math.min(4, maxSamples) : 0;
      if (want !== samples) {
        samples = want;
        // A render target's sample count is fixed at allocation: dispose so it is rebuilt.
        for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
          rt.samples = want;
          rt.dispose();
        }
      }
      fxaa.enabled = mode === 'fxaa';
      smaa.enabled = mode === 'smaa' || mode === 'msaa+smaa';
    },

    setSize(width, height) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(width, height);
      updateSizeUniforms();
    },

    render(dt) {
      time += dt;
      const e = s.effects;
      const u = effects.uniforms;
      const aberration = e.aberration + drive.aberration;
      const glitch = e.glitch + drive.glitch;

      u.time.value = time;
      u.saturation.value = e.saturation;
      u.contrast.value = e.contrast;
      u.hueShift.value = e.hueShift;
      u.aberration.value = aberration;
      u.grain.value = e.grain;
      u.grainSize.value = e.grainSize;
      u.vignette.value = e.vignette;
      u.pixelate.value = e.pixelate;
      u.scanlines.value = e.scanlines;
      u.glitch.value = glitch;

      // Skip the pass entirely when every effect is at its neutral value.
      effects.enabled = e.enabled && (
        e.saturation !== 1 || e.contrast !== 1 || e.hueShift !== 0 || aberration > 0 ||
        e.grain > 0 || e.vignette > 0 || e.pixelate > 1 || e.scanlines > 0 || glitch > 0
      );

      composer.render(dt);
    },
  };

  updateSizeUniforms();
  return api;
}

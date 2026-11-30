// Material presets for the ribbons. Every ribbon owns one MeshPhysicalMaterial so the
// "mixed" preset and per-line hues work; presets only flip properties on it.
//
// Note: toggling transmission / clearcoat / dispersion between 0 and >0 bumps
// material.version internally and triggers a shader recompile, so that only happens on
// preset changes. Per-frame modulation only touches plain uniforms (roughness, emissive…).
import * as THREE from 'three';

export const PRESETS = ['glass', 'chrome', 'neon', 'mixed'];
const VARIANTS = ['glass', 'chrome', 'neon'];
const _color = new THREE.Color();

export function createRibbonMaterial() {
  return new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide });
}

/** Resolves the concrete look for a ribbon given the global preset. */
export function kindFor(preset, ribbon) {
  return preset === 'mixed' ? VARIANTS[ribbon.variant % 3] : preset;
}

/**
 * Applies a preset to a material. Resets every property another preset may have set.
 * @param {THREE.MeshPhysicalMaterial} m
 * @param {'glass'|'chrome'|'neon'} kind
 * @param {number} hue 0..1
 * @param {object} s  settings.material
 * @param {THREE.Texture|null} videoTex  webcam texture when "video on lines" is enabled
 */
export function applyPreset(m, kind, hue, s, videoTex) {
  const prevMap = m.map;
  const prevEmissiveMap = m.emissiveMap;

  // Common reset.
  m.map = null;
  m.emissiveMap = null;
  m.emissive.setRGB(0, 0, 0);
  m.emissiveIntensity = 0;
  m.transmission = 0;
  m.thickness = 0;
  m.clearcoat = 0;
  m.clearcoatRoughness = 0;
  m.dispersion = 0;
  m.iridescence = 0;
  m.attenuationDistance = Infinity;
  m.attenuationColor.setRGB(1, 1, 1);
  m.specularIntensity = 1;
  m.transparent = false;
  m.opacity = 1;

  switch (kind) {
    case 'glass':
      // Refraction: transmission + IOR + thickness, tinted by Beer–Lambert attenuation.
      m.color.setRGB(1, 1, 1);
      m.metalness = 0;
      m.roughness = s.glassRoughness;
      m.transmission = 1;
      m.ior = s.glassIor;
      m.thickness = s.glassThickness;
      m.dispersion = s.glassDispersion;
      // Light tint over a long distance: thin lines stay clear instead of turning pastel-opaque.
      m.attenuationColor.setHSL(hue, 0.45, 0.88);
      m.attenuationDistance = 6;
      m.clearcoat = 1;
      m.clearcoatRoughness = 0.03;
      // Thin-film sheen keeps edges readable as glass even in front of dark areas.
      m.iridescence = s.glassIridescence;
      m.iridescenceIOR = 1.3;
      m.iridescenceThicknessRange = [150, 450];
      m.envMapIntensity = s.envIntensity * 1.2;
      if (videoTex) m.map = videoTex;
      break;

    case 'chrome':
      // Pure metal: all color comes from the environment reflection.
      m.color.setHSL(hue, 0.18, 0.86);
      m.metalness = 1;
      m.roughness = s.chromeRoughness;
      m.ior = 1.5;
      m.clearcoat = 0.4;
      m.clearcoatRoughness = 0.1;
      m.envMapIntensity = s.envIntensity * 1.1;
      if (videoTex) m.map = videoTex;
      break;

    case 'neon':
      // Dark body + strong emissive; HDR values above the bloom threshold glow.
      m.color.setRGB(0.02, 0.02, 0.025);
      m.metalness = 0.2;
      m.roughness = 0.35;
      m.ior = 1.5;
      m.envMapIntensity = s.envIntensity * 0.5;
      if (videoTex) {
        m.emissive.setRGB(1, 1, 1);
        m.emissiveMap = videoTex;
      } else {
        m.emissive.copy(_color.setHSL(hue, 1, 0.55));
      }
      m.emissiveIntensity = s.emissiveIntensity;
      break;
  }

  m.userData.kind = kind;
  // Texture slots changing (null ↔ texture) need a recompile.
  if (prevMap !== m.map || prevEmissiveMap !== m.emissiveMap) m.needsUpdate = true;
}

/**
 * Cheap per-frame modulation (uniform-only changes).
 * d: { emissive (multiplier, ~0.7..1.5), roughness (0..1) } from audio/camera
 */
export function modulate(m, s, d) {
  switch (m.userData.kind) {
    case 'neon':
      m.emissiveIntensity = s.emissiveIntensity * d.emissive;
      break;
    case 'chrome':
      m.roughness = Math.min(1, s.chromeRoughness + d.roughness * 0.45);
      break;
    case 'glass':
      m.roughness = Math.min(1, s.glassRoughness + d.roughness * 0.35);
      break;
  }
}

// Collapsible control panel (lil-gui) bound to the shared settings object.
import GUI from 'lil-gui';
import { PRESETS } from '../render/materials.js';
import { ENVIRONMENTS } from '../render/environment.js';
import { SHAPES } from '../lines/paths.js';
import { AA_MODES } from '../render/postfx.js';

/**
 * @param {object} s        settings
 * @param {object} actions  callbacks implemented in main.js
 */
export function createPanel(s, actions) {
  const gui = new GUI({ title: 'Cerol' });
  if (window.innerWidth < 700) gui.close();

  // ---------- Presets (saved looks, localStorage) ----------
  const presets = actions.presets;
  const ui = { selected: presets.active(), name: '' };
  const fp = gui.addFolder('Presets');

  // lil-gui can't change a dropdown's options in place, so the picker is rebuilt inside
  // its own sub-folder (keeps it at the top of the Presets section).
  const fpick = fp.addFolder('Saved looks');
  let picker = null;
  const rebuildPicker = () => {
    picker?.destroy();
    picker = fpick
      .add(ui, 'selected', [presets.defaultName, ...presets.list()])
      .name('Active')
      .onChange((name) => presets.load(name));
  };
  rebuildPicker();

  fp.add(ui, 'name').name('New name');
  fp.add({
    save() {
      const name = ui.name.trim() || (ui.selected !== presets.defaultName ? ui.selected : '');
      if (!name) return presets.notify('Type a name for the preset first.', 'warn');
      if (name === presets.defaultName) return presets.notify(`"${name}" is reserved.`, 'warn');
      if (presets.save(name)) {
        ui.selected = name;
        ui.name = '';
        rebuildPicker();
        nameRefresh();
      }
    },
  }, 'save').name('💾 Save preset');
  fp.add({
    remove() {
      if (ui.selected === presets.defaultName) return presets.notify('The Default look can\'t be deleted.', 'warn');
      if (!window.confirm(`Delete preset "${ui.selected}"?`)) return;
      presets.remove(ui.selected);
      ui.selected = presets.defaultName;
      rebuildPicker();
      presets.load(presets.defaultName);
    },
  }, 'remove').name('🗑 Delete active preset');
  fp.add(actions, 'copySettings').name('⧉ Copy settings');
  fp.add(actions, 'pasteSettings').name('📋 Paste & apply settings');
  fp.add(actions, 'downloadSettings').name('⬇ Download user-defaults.js');
  const nameRefresh = () => fp.controllers.forEach((c) => c.updateDisplay());

  // ---------- Audio ----------
  const fa = gui.addFolder('Audio');
  fa.add(s.audio, 'source', { Off: 'off', Microphone: 'mic', 'System / Tab audio': 'system' })
    .name('Source')
    .onChange((v) => actions.setAudioSource(v));
  fa.add(s.audio, 'sensitivity', 0.2, 5, 0.05).name('Sensitivity').onChange(actions.updateAudio);
  fa.add(s.audio, 'smoothing', 0, 0.95, 0.01).name('FFT smoothing').onChange(actions.updateAudio);
  fa.add(s.audio, 'beatThreshold', 1.1, 2.5, 0.01).name('Beat threshold').onChange(actions.updateAudio);

  const fm = fa.addFolder('Audio drives…');
  fm.add(s.audio, 'toDisplacement').name('Line waves');
  fm.add(s.audio, 'toThickness').name('Thickness pulse');
  fm.add(s.audio, 'toSpeed').name('Flow speed');
  fm.add(s.audio, 'toSpawn').name('Spawn lines on beat');
  fm.add(s.audio, 'toEmissive').name('Emissive + bloom');
  fm.add(s.audio, 'toRoughness').name('Roughness (highs)');
  fm.add(s.audio, 'presetOnBeat').name('Cycle preset on beat');

  // ---------- Camera ----------
  const fc = gui.addFolder('Camera');
  fc.add(s.camera, 'enabled').name('Webcam on').onChange((v) => actions.setCameraEnabled(v));
  fc.add(s.camera, 'preview').name('Show preview').onChange(actions.updateCameraView);
  fc.add(s.camera, 'background').name('As background').onChange(actions.updateCameraView);
  fc.add(s.camera, 'backgroundIntensity', 0.05, 1.5, 0.01).name('Background level').onChange(actions.updateCameraView);
  fc.add(s.camera, 'onLines').name('As line texture').onChange(actions.applyMaterials);
  fc.add(s.camera, 'motionSensitivity', 0.2, 6, 0.1).name('Motion sensitivity').onChange(actions.updateCameraView);
  fc.add(s.camera, 'motionToDisplacement').name('Motion → waves');
  fc.add(s.camera, 'motionToSpawn').name('Motion → spawn');
  fc.close();

  // ---------- Lines ----------
  const fl = gui.addFolder('Lines');
  fl.add(s.lines, 'count', 0, 48, 1).name('Count').onChange((v) => actions.setCount(v));
  fl.add(s.lines, 'shape', ['mixed', ...SHAPES]).name('Shape').onChange(actions.regenerate);
  fl.add(s.lines, 'thickness', 0.005, 0.25, 0.001).name('Thickness');
  fl.add(s.lines, 'flatness', 0.03, 1, 0.01).name('Tube ↔ ribbon');
  fl.add(s.lines, 'twist', -6, 6, 0.1).name('Twist');
  fl.add(s.lines, 'speed', 0, 4, 0.01).name('Speed');
  fl.add(s.lines, 'wobble', 0, 0.5, 0.005).name('Base wobble');
  fl.add(s.lines, 'spread', 0.4, 3, 0.05).name('Spread').onFinishChange(actions.regenerate);
  fl.add(s.lines, 'pulseLimit', 0, 48, 1).name('Max pulse lines');
  fl.add(s.lines, 'pulseLife', 0.5, 8, 0.1).name('Pulse life (s)');
  fl.add(actions, 'addLine').name('＋ Add line');
  fl.add(actions, 'removeLine').name('－ Remove line');
  fl.add(actions, 'spawnPulse').name('✦ Spawn pulse');
  fl.add(actions, 'regenerate').name('↻ Regenerate');
  fl.add(actions, 'clearAll').name('✕ Clear all');

  // ---------- Material ----------
  const fmat = gui.addFolder('Material');
  fmat.add(s.material, 'preset', PRESETS).name('Preset').onChange(actions.applyMaterials);
  fmat.add(s.material, 'hue', 0, 1, 0.001).name('Hue').onChange(actions.recolor);
  fmat.add(s.material, 'hueSpread', 0, 1, 0.01).name('Hue spread').onChange(actions.recolor);
  fmat.add(s.material, 'emissiveIntensity', 0, 8, 0.05).name('Neon intensity');
  fmat.add(s.material, 'chromeRoughness', 0, 1, 0.01).name('Chrome roughness').onChange(actions.applyMaterials);
  fmat.add(s.material, 'glassRoughness', 0, 1, 0.01).name('Glass roughness').onChange(actions.applyMaterials);
  fmat.add(s.material, 'glassIor', 1, 2.333, 0.01).name('Glass IOR').onChange(actions.applyMaterials);
  fmat.add(s.material, 'glassThickness', 0, 3, 0.01).name('Glass thickness').onChange(actions.applyMaterials);
  fmat.add(s.material, 'glassDispersion', 0, 1, 0.01).name('Glass dispersion').onChange(actions.applyMaterials);
  fmat.add(s.material, 'glassIridescence', 0, 1, 0.01).name('Glass iridescence').onChange(actions.applyMaterials);
  fmat.add(s.material, 'environment', ENVIRONMENTS).name('Environment').onChange(actions.setEnvironment);
  fmat.add(s.material, 'envIntensity', 0, 3, 0.01).name('Env intensity').onChange(actions.applyMaterials);
  fmat.add(s.material, 'showEnvironment').name('Show env backdrop').onChange(actions.updateBackground);
  fmat.add(s.material, 'backgroundBlur', 0, 1, 0.01).name('Backdrop blur').onChange(actions.updateBackground);
  fmat.add(s.material, 'backgroundIntensity', 0, 1, 0.01).name('Backdrop level').onChange(actions.updateBackground);
  fmat.close();

  // ---------- Bloom / render ----------
  const fb = gui.addFolder('Bloom & view');
  fb.add(s.bloom, 'enabled').name('Bloom').onChange(actions.updateBloom);
  fb.add(s.bloom, 'strength', 0, 3, 0.01).name('Strength');
  fb.add(s.bloom, 'radius', 0, 1, 0.01).name('Radius').onChange(actions.updateBloom);
  fb.add(s.bloom, 'threshold', 0, 2, 0.01).name('Threshold').onChange(actions.updateBloom);
  fb.add(s.bloom, 'exposure', 0.2, 2.5, 0.01).name('Exposure').onChange(actions.updateBloom);
  fb.add(s.view, 'autoRotate').name('Auto-rotate').onChange(actions.updateControls);
  fb.add(s.view, 'autoRotateSpeed', -3, 3, 0.01).name('Rotate speed').onChange(actions.updateControls);
  fb.close();

  // ---------- Render quality ----------
  const fq = gui.addFolder('Render quality');
  fq.add(s.render, 'antialias', AA_MODES).name('Anti-aliasing').onChange(actions.updateRender);
  fq.add(s.render, 'resolution', 0.5, 2, 0.05).name('Render scale').onFinishChange(actions.updateRender);
  fq.close();

  // ---------- Screen effects ----------
  const fe = gui.addFolder('Effects');
  fe.add(s.effects, 'enabled').name('Effects on');
  fe.add(s.effects, 'saturation', 0, 2.5, 0.01).name('Saturation');
  fe.add(s.effects, 'contrast', 0.5, 2, 0.01).name('Contrast');
  fe.add(s.effects, 'hueShift', -0.5, 0.5, 0.005).name('Hue shift');
  fe.add(s.effects, 'aberration', 0, 1, 0.01).name('Chromatic aberration');
  fe.add(s.effects, 'grain', 0, 1, 0.01).name('Grain');
  fe.add(s.effects, 'grainSize', 1, 4, 0.1).name('Grain size');
  fe.add(s.effects, 'vignette', 0, 1, 0.01).name('Vignette');
  fe.add(s.effects, 'pixelate', 1, 24, 1).name('Pixelate');
  fe.add(s.effects, 'scanlines', 0, 1, 0.01).name('Scanlines');
  fe.add(s.effects, 'glitch', 0, 1, 0.01).name('Glitch');
  fe.add(s.effects, 'audioAmount', 0, 1, 0.01).name('Audio → effects');
  fe.add(actions, 'resetEffects').name('↺ Reset effects');
  fe.close();

  return {
    gui,
    /** Re-syncs every widget after settings were changed programmatically. */
    refresh() {
      for (const c of gui.controllersRecursive()) c.updateDisplay();
    },
    /** Shows `name` as the active preset without triggering a load. */
    setActivePreset(name) {
      ui.selected = name;
      picker.updateDisplay();
    },
  };
}

// Cerol — entry point. Wires renderer, ribbons, inputs, UI and the frame loop.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import { settings as s } from './settings.js';
import {
  BUILTIN_DEFAULTS, applyUserDefaults, mergeInto, snapshot, toModuleSource,
  loadSnapshotInto, startupSnapshot, parseSettingsText,
} from './config.js';
import { PresetStore, DEFAULT_PRESET } from './presets.js';
import { RibbonSystem } from './lines/RibbonSystem.js';
import { createRibbonMaterial, applyPreset, modulate, kindFor, PRESETS } from './render/materials.js';
import { EnvironmentManager } from './render/environment.js';
import { createPostFX } from './render/postfx.js';
import { AudioInput } from './input/AudioInput.js';
import { CameraInput } from './input/CameraInput.js';
import { Hud } from './ui/hud.js';
import { createPanel } from './ui/panel.js';
import { showAudioPrompt } from './ui/audioPrompt.js';

// Merge js/user-defaults.js over the built-in defaults before anything reads settings,
// then restore the last preset picked in the panel (kept in localStorage), if any.
applyUserDefaults();
const presetStore = new PresetStore();
if (presetStore.active !== DEFAULT_PRESET) {
  loadSnapshotInto(s, presetStore.get(presetStore.active));
}

// ---------------------------------------------------------------- Renderer & scene
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });

/** Device pixel ratio (capped at 2) × render scale; capped at 3 so supersampling stays affordable. */
function pixelRatio() {
  return Math.min(3, Math.max(0.25, Math.min(window.devicePixelRatio, 2) * s.render.resolution));
}
renderer.setPixelRatio(pixelRatio());
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; // applied by OutputPass
renderer.toneMappingExposure = s.bloom.exposure;

const scene = new THREE.Scene();
const BG_COLOR = new THREE.Color(0x05060a);
scene.background = BG_COLOR;

const view = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.05, 200);
view.position.fromArray(s.view.cameraPosition);

const controls = new OrbitControls(view, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 2;
controls.maxDistance = 40;
controls.autoRotate = s.view.autoRotate;
controls.autoRotateSpeed = s.view.autoRotateSpeed;
controls.target.fromArray(s.view.cameraTarget);

const env = new EnvironmentManager(renderer, scene);
env.set(s.material.environment);

const post = createPostFX(renderer, scene, view, s);

// ---------------------------------------------------------------- Inputs & UI
const hud = new Hud();
const audio = new AudioInput();
const webcam = new CameraInput(document.getElementById('cam-preview'));

// ---------------------------------------------------------------- Ribbons
const ribbons = new RibbonSystem(scene, createRibbonMaterial, (ribbon) => {
  applyPreset(ribbon.material, kindFor(s.material.preset, ribbon), ribbon.hue, s.material, videoTextureForLines());
});

function videoTextureForLines() {
  return s.camera.onLines && webcam.texture ? webcam.texture : null;
}

ribbons.setCount(s.lines.count, s);

// ---------------------------------------------------------------- Actions (UI callbacks)
const actions = {
  /** Switches the audio input. Resolves to { ok, error } so callers (e.g. the modal) can react. */
  async setAudioSource(source) {
    hud.showNotice(null);
    try {
      if (source === 'mic') {
        await audio.useMicrophone();
        hud.setSource('microphone');
        hud.toast('Microphone connected.');
      } else if (source === 'system') {
        hud.showNotice(
          '<strong>Sharing system / tab audio</strong><br>' +
          'In the browser dialog pick a <b>tab</b> (or the entire screen on Windows/ChromeOS) and ' +
          'turn on <b>“Share tab audio”</b> / <b>“Share system audio”</b>. ' +
          'Only the audio is analysed — the video is ignored.',
        );
        await audio.useSystemAudio();
        hud.showNotice(null);
        hud.setSource('system / tab');
        hud.toast('System audio connected. Stop sharing from the browser bar to end.');
      } else {
        audio.stop();
        hud.setSource('off');
      }
      return { ok: true, error: null };
    } catch (err) {
      audio.stop();
      s.audio.source = 'off';
      panel.refresh();
      hud.setSource('off');
      hud.showNotice(null);
      hud.toast(err.message, err.code === 'denied' || err.code === 'noaudio' ? 'warn' : 'error', 7000);
      return { ok: false, error: err };
    }
  },

  updateAudio() {
    audio.sensitivity = s.audio.sensitivity;
    audio.smoothing = s.audio.smoothing;
    audio.beatThreshold = s.audio.beatThreshold;
  },

  async setCameraEnabled(on) {
    if (on) {
      try {
        await webcam.start();
        hud.toast('Camera on.');
      } catch (err) {
        s.camera.enabled = false;
        panel.refresh();
        hud.toast(err.message, err.code === 'denied' ? 'warn' : 'error', 7000);
      }
    } else {
      webcam.stop();
    }
    actions.updateCameraView();
    actions.applyMaterials(); // add/remove the video map on lines
  },

  updateCameraView() {
    const video = webcam.video;
    video.hidden = !(webcam.active && s.camera.preview);
    webcam.motionSensitivity = s.camera.motionSensitivity;
    actions.updateBackground();
  },

  updateBackground() {
    if (webcam.active && s.camera.background && webcam.backgroundTexture) {
      webcam.fitBackground(window.innerWidth / window.innerHeight);
      scene.background = webcam.backgroundTexture;
      scene.backgroundBlurriness = 0;
      scene.backgroundIntensity = s.camera.backgroundIntensity;
    } else if (s.material.showEnvironment && env.texture) {
      scene.background = env.texture;
      scene.backgroundBlurriness = s.material.backgroundBlur;
      scene.backgroundIntensity = s.material.backgroundIntensity;
    } else {
      scene.background = BG_COLOR;
      scene.backgroundIntensity = 1;
    }
  },

  applyMaterials() {
    const tex = videoTextureForLines();
    for (const r of ribbons.ribbons) {
      applyPreset(r.material, kindFor(s.material.preset, r), r.hue, s.material, tex);
    }
  },

  recolor() { ribbons.recolor(s); },

  setEnvironment(kind) {
    env.set(kind);
    actions.updateBackground();
  },

  updateBloom() {
    post.bloom.enabled = s.bloom.enabled;
    post.bloom.radius = s.bloom.radius;
    post.bloom.threshold = s.bloom.threshold;
    renderer.toneMappingExposure = s.bloom.exposure;
  },

  updateControls() {
    controls.autoRotate = s.view.autoRotate;
    controls.autoRotateSpeed = s.view.autoRotateSpeed;
  },

  /** Anti-aliasing mode + render scale. */
  updateRender() {
    post.setAntialias(s.render.antialias);
    if (renderer.getPixelRatio() !== pixelRatio()) onResize();
  },

  /** Every effect back to neutral (built-in values), keeping the master switch. */
  resetEffects() {
    Object.assign(s.effects, BUILTIN_DEFAULTS.effects, { enabled: s.effects.enabled });
    panel.refresh();
  },

  setCount(n) { ribbons.setCount(n, s); },
  addLine() { s.lines.count = Math.min(48, s.lines.count + 1); ribbons.setCount(s.lines.count, s); panel.refresh(); },
  removeLine() { s.lines.count = Math.max(0, s.lines.count - 1); ribbons.setCount(s.lines.count, s); panel.refresh(); },
  spawnPulse() { ribbons.spawnPulse(s, 1); },
  regenerate() { ribbons.regenerate(s); ribbons.setCount(s.lines.count, s); },
  clearAll() { s.lines.count = 0; ribbons.clearAll(); panel.refresh(); },

  // Settings / presets (implemented in the "Settings & presets" section below).
  copySettings: () => copySettings(),
  pasteSettings: () => pasteSettings(),
  downloadSettings: () => downloadSettings(),
  presets: {
    defaultName: DEFAULT_PRESET,
    list: () => presetStore.list(),
    active: () => presetStore.active,
    load: (name) => loadPreset(name),
    save: (name) => savePreset(name),
    remove: (name) => presetStore.remove(name),
    notify: (msg, type) => hud.toast(msg, type),
  },
};

const panel = createPanel(s, actions);
actions.updateAudio();
actions.updateBloom();
actions.updateBackground();
post.setAntialias(s.render.antialias);

// Audio events
let lastPresetSwap = 0;
audio.onBeat = (strength) => {
  if (s.audio.toSpawn) ribbons.spawnPulse(s, strength);
  const now = performance.now();
  if (s.audio.presetOnBeat && strength > 0.6 && now - lastPresetSwap > 1200) {
    lastPresetSwap = now;
    const cycle = PRESETS.filter((p) => p !== 'mixed');
    s.material.preset = cycle[(cycle.indexOf(s.material.preset) + 1) % cycle.length];
    actions.applyMaterials();
    panel.refresh();
  }
};
audio.onEnded = () => {
  s.audio.source = 'off';
  panel.refresh();
  hud.setSource('off');
  hud.toast('Audio capture ended.', 'warn');
};
webcam.onEnded = () => {
  s.camera.enabled = false;
  panel.refresh();
  actions.updateCameraView();
  actions.applyMaterials();
  hud.toast('Camera stream ended.', 'warn');
};

// ---------------------------------------------------------------- Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (e.code === 'KeyH') document.body.classList.toggle('ui-hidden');
  else if (e.code === 'KeyR') actions.regenerate();
  else if (e.code === 'Space') { e.preventDefault(); actions.spawnPulse(); }
});

// ---------------------------------------------------------------- Resize
function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  view.aspect = w / h;
  view.updateProjectionMatrix();
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(w, h);
  post.setSize(w, h);
  webcam.fitBackground(w / h);
}
window.addEventListener('resize', onResize);

// Release capture devices when leaving the page.
window.addEventListener('pagehide', () => {
  audio.dispose();
  webcam.stop();
});

// ---------------------------------------------------------------- Frame loop
// Reused per-frame objects (no allocations inside the loop).
const frame = { time: 0, dt: 0, realDt: 0, thickness: 0, flatness: 1, twist: 0, wobble: 0, radiusScale: 1 };
const drive = { emissive: 0, roughness: 0 };
let last = performance.now();
let motionCooldown = 0;

function tick(now) {
  // Skip frames while the canvas has no size (hidden/minimized container).
  if (canvas.clientWidth === 0 || canvas.clientHeight === 0) { last = now; return; }
  const dt = Math.min(0.05, (now - last) / 1000); // clamp after tab switches
  last = now;

  audio.update(dt);
  webcam.update(dt);
  const a = audio.metrics;
  const motion = webcam.active ? webcam.metrics.motion : 0;

  // ---- Map inputs to visual parameters ----
  const speedBoost = s.audio.toSpeed ? 1 + a.energy * 1.5 + a.beatPulse * 0.6 : 1;
  frame.realDt = dt;
  frame.dt = dt * s.lines.speed * speedBoost;
  frame.time += frame.dt;

  let wobble = s.lines.wobble;
  if (s.audio.toDisplacement) wobble += Math.min(0.35, a.bass * 0.18 + a.mid * 0.1 + a.beatPulse * 0.06);
  if (s.camera.motionToDisplacement) wobble += motion * 0.25;
  frame.wobble = wobble;

  frame.radiusScale = s.audio.toThickness ? 1 + Math.min(0.8, a.rms * 0.6 + a.beatPulse * 0.35) : 1;
  frame.thickness = s.lines.thickness;
  frame.flatness = s.lines.flatness;
  frame.twist = s.lines.twist;

  ribbons.update(frame);

  if (s.camera.motionToSpawn && webcam.active) {
    motionCooldown -= dt;
    if (motion > 0.45 && motionCooldown <= 0) {
      ribbons.spawnPulse(s, motion);
      motionCooldown = 0.35;
    }
  }

  // ---- Materials & bloom ----
  // Audio boosts are capped so loud passages glow brighter without blowing out to white.
  drive.emissive = s.audio.toEmissive ? 0.7 + Math.min(0.8, a.high * 0.6 + a.beatPulse * 0.5) : 1;
  drive.roughness = s.audio.toRoughness ? Math.min(1, a.high) : 0;
  for (const r of ribbons.ribbons) if (r.active) modulate(r.material, s.material, drive);

  const bloomBoost = s.audio.toEmissive ? Math.min(0.6, a.bass * 0.25 + a.beatPulse * 0.35) : 0;
  post.bloom.strength = s.bloom.strength * (1 + bloomBoost);

  // Audio → screen effects: bass widens the colour split, beats fire glitch bursts.
  const fxAmount = s.effects.audioAmount;
  post.drive.aberration = fxAmount * Math.min(0.8, a.bass * 0.6 + a.beatPulse * 0.3);
  post.drive.glitch = fxAmount * a.beatPulse * 0.8;

  controls.update(dt);
  post.render(dt);
  hud.update(dt, a, webcam.metrics);
}

renderer.setAnimationLoop(tick);

// ---------------------------------------------------------------- Settings & presets
// Snapshots are diffs against settings.js. They can be copied (paste into
// js/user-defaults.js to change the default look) or saved as named presets in localStorage.

/** Copies the orbit camera into settings so snapshots include the current framing. */
function captureView() {
  s.view.cameraPosition = view.position.toArray();
  s.view.cameraTarget = controls.target.toArray();
}

/** Re-applies every setting to the running scene (after load / import / reset). */
function applyAllSettings() {
  actions.updateAudio();
  actions.updateBloom();
  actions.updateControls();
  actions.updateRender();
  env.set(s.material.environment);
  view.position.fromArray(s.view.cameraPosition);
  controls.target.fromArray(s.view.cameraTarget);
  ribbons.regenerate(s);         // shape / spread are baked into the paths
  ribbons.setCount(s.lines.count, s);
  actions.applyMaterials();
  actions.updateCameraView();    // also refreshes the background
  panel.refresh();
}

function settingsSource({ full = false } = {}) {
  captureView();
  return toModuleSource(snapshot({ full }));
}

/** Replaces the live settings with built-in defaults + `snap` and applies them. */
function applySnapshot(snap) {
  const warnings = loadSnapshotInto(s, snap);
  warnings.forEach((w) => console.warn(`[cerol] ${w}`));
  applyAllSettings();
  return warnings;
}

function loadPreset(name) {
  if (name === DEFAULT_PRESET) {
    applySnapshot(startupSnapshot());
  } else {
    const snap = presetStore.get(name);
    if (!snap) return hud.toast(`Preset "${name}" not found.`, 'error');
    applySnapshot(snap);
  }
  presetStore.active = name;
  panel.setActivePreset(name);
}

function savePreset(name) {
  captureView();
  const existed = presetStore.has(name);
  if (!presetStore.save(name, snapshot())) {
    hud.toast('Could not save: browser storage is unavailable or full.', 'error');
    return false;
  }
  presetStore.active = name;
  hud.toast(existed ? `Preset "${name}" updated.` : `Preset "${name}" saved.`);
  return true;
}

/** Async Clipboard API first, then the legacy textarea + execCommand path (embedded webviews). */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

async function copySettings() {
  const src = settingsSource();
  if (await copyText(src)) {
    hud.toast('Settings copied. Paste over js/user-defaults.js to make them the default.');
  } else {
    console.log(src);
    hud.toast('Clipboard blocked — the settings were printed to the console instead.', 'warn');
  }
}

async function pasteSettings() {
  let text = null;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    // Clipboard read denied or unsupported: ask for the text instead.
    text = window.prompt('Paste exported settings (user-defaults.js text or JSON):');
  }
  if (!text) return;
  try {
    const warnings = applySnapshot(parseSettingsText(text));
    presetStore.active = DEFAULT_PRESET;
    panel.setActivePreset(DEFAULT_PRESET);
    hud.toast(
      warnings.length ? `Settings applied with ${warnings.length} warning(s) — see console.` : 'Settings applied. Save them as a preset to keep them.',
      warnings.length ? 'warn' : 'info',
    );
  } catch (err) {
    hud.toast(`Clipboard doesn't contain valid settings (${err.message}).`, 'error', 6000);
  }
}

/** Saves the export as a user-defaults.js file (move it into the js/ folder). */
function downloadSettings({ full = false } = {}) {
  const blob = new Blob([settingsSource({ full })], { type: 'text/javascript' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'user-defaults.js';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Console API (DevTools): copy(cerol.settingsSource()), cerol.importSettings({...}), …
window.cerol = {
  settings: s, actions, ribbons, audio, webcam, presets: presetStore,

  /** Source text for js/user-defaults.js (use with DevTools: copy(cerol.settingsSource())). */
  settingsSource,

  /** Prints the current settings as a ready-to-paste js/user-defaults.js. */
  exportSettings({ full = false } = {}) {
    console.log(settingsSource({ full }));
    console.info('[cerol] Run copy(cerol.settingsSource()) to copy it, or use "Copy settings" in the panel.');
  },

  downloadSettings,

  /** Merges a settings object (same shape as an export) over the current settings. */
  importSettings(obj) {
    mergeInto(s, obj).forEach((w) => console.warn(`[cerol] ${w}`));
    applyAllSettings();
  },

  /** Back to the startup look: settings.js + user-defaults.js. */
  resetSettings() { loadPreset(DEFAULT_PRESET); },
};

// Ask for an audio source right away (the button click is the gesture capture requires).
showAudioPrompt(async (source) => {
  s.audio.source = source;
  panel.refresh();
  return actions.setAudioSource(source);
});

if (!window.isSecureContext) {
  hud.toast('Not a secure context: camera and audio capture need HTTPS or http://localhost.', 'warn', 9000);
}

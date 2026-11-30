// Single source of truth for every tweakable value. The GUI binds directly to this object.
export const settings = {
  audio: {
    source: 'off',          // 'off' | 'mic' | 'system'
    sensitivity: 1.6,
    smoothing: 0.75,        // AnalyserNode.smoothingTimeConstant
    beatThreshold: 1.4,
    // What the audio drives:
    toDisplacement: true,   // waves / wobble of the lines
    toThickness: true,      // radius pulse with RMS + beats
    toSpeed: true,          // flow speed follows energy
    toSpawn: true,          // beats spawn short-lived pulse lines
    toEmissive: true,       // neon intensity + bloom strength
    toRoughness: false,     // highs make chrome/glass rougher
    presetOnBeat: false,    // cycle material presets on strong beats
  },
  camera: {
    enabled: false,
    preview: true,
    background: false,      // webcam as scene background (refracted by glass)
    onLines: false,         // webcam as texture / emissive map on the lines
    backgroundIntensity: 0.6,
    motionSensitivity: 2,
    motionToDisplacement: true,
    motionToSpawn: false,
  },
  lines: {
    count: 12,
    shape: 'mixed',         // 'mixed' | 'flow' | 'spiral' | 'wave' | 'knot' | 'attractor'
    thickness: 0.055,
    flatness: 1,            // 1 = round tube, → 0 = flat ribbon
    twist: 1.5,
    speed: 1,
    spread: 1.8,
    wobble: 0.04,           // base displacement without audio
    pulseLimit: 24,
    pulseLife: 3,
  },
  material: {
    preset: 'mixed',        // 'glass' | 'chrome' | 'neon' | 'mixed'
    hue: 0.55,
    hueSpread: 0.45,
    glassRoughness: 0.04,
    glassIor: 1.5,
    glassThickness: 0.22,
    glassDispersion: 0.25,
    glassIridescence: 0.35,
    chromeRoughness: 0.06,
    emissiveIntensity: 1.8,
    environment: 'studio',  // 'studio' | 'room'
    envIntensity: 1,
    showEnvironment: true,  // blurred env as backdrop
    backgroundBlur: 0.2,      // low blur keeps the light bars visible for refraction
    backgroundIntensity: 0.3,
  },
  bloom: {
    enabled: true,
    strength: 0.55,
    radius: 0.45,
    threshold: 1.0,
    exposure: 1,
  },
  render: {
    antialias: 'msaa+smaa', // 'off' | 'fxaa' | 'smaa' | 'msaa' | 'msaa+smaa'
    resolution: 1,          // render scale × device pixel ratio (>1 = supersampling)
  },
  effects: {
    enabled: true,
    saturation: 1,          // 0 = greyscale, >1 = boosted
    contrast: 1,
    hueShift: 0,            // turns of the colour wheel
    aberration: 0,          // chromatic aberration (radial RGB split)
    grain: 0,
    grainSize: 1.5,         // CSS pixels
    vignette: 0,
    pixelate: 1,            // block size in CSS pixels, 1 = off
    scanlines: 0,
    glitch: 0,
    audioAmount: 0,         // bass → aberration, beats → glitch bursts
  },
  view: {
    autoRotate: true,
    autoRotateSpeed: 0.35,
    cameraPosition: [0, 1.6, 12.5], // captured from the orbit camera on export
    cameraTarget: [0, 0, 0],
  },
};

# Cerol
<img src="https://github.com/JoaoVKS/Cerol/blob/main/print.png" alt="sample" width="600">
Audio- and camera-reactive volumetric 3D lines (tubes / ribbons) in Three.js, with glass, chrome and neon materials plus bloom.

**Live demo: https://joaovks.github.io/Cerol/** (best in Chrome or Edge on desktop; for music from another tab pick *Tab / system audio*).

## Run locally

```bash
node server.mjs        # or: npm start
```

Open http://localhost:5173. You need a local server: ES modules don't load from `file://`, and camera and audio capture only work in a secure context (HTTPS or `localhost`). There are no dependencies to install, because Three.js and lil-gui load from a CDN through an import map.

## Controls

- **Audio → Source**: *Off*, *Microphone*, or *System / Tab audio*. For system audio, the browser shows a sharing dialog. Pick a tab (or the entire screen on Windows/ChromeOS) and turn on **"Share tab audio" / "Share system audio"**. macOS browsers can usually share only tab audio.
- **Audio drives…** lets you choose what the audio changes: line waves, thickness pulse, flow speed, extra lines spawned on beats, emissive/bloom, roughness, and preset cycling.
- **Camera** turns the webcam on and off. You can show a PIP preview, use the webcam as the background (glass refracts it) or as a texture on the lines. Webcam motion can drive the line waves and spawn new lines.
- **Lines**: count, shape (flow, spiral, wave, knot, attractor or mixed), thickness, tube↔ribbon flatness, twist, speed, spread, plus add/remove/regenerate/clear.
- **Material**: Glass / Chrome / Neon / Mixed presets, hue, the procedural environment (studio strips or RoomEnvironment), and the env backdrop.
- **Render quality**: anti-aliasing (*Off*, *FXAA*, *SMAA*, *MSAA 4×*, or *MSAA 4× + SMAA*, the default and best) and *Render scale*. Raise the scale above 1 for supersampling (sharper, but heavier on the GPU) or lower it for speed.
- **Effects**: saturation, contrast, hue shift, chromatic aberration, grain, vignette, pixelate, scanlines and glitch, all applied in one pass. *Audio → effects* makes bass widen the color split and beats fire glitch bursts. *↺ Reset effects* sets everything back to neutral.
- **Keys**: `H` hides the UI, `R` regenerates, `Space` spawns a pulse line. Drag to orbit and scroll to zoom.

## Presets and your default look

The **Presets** section at the top of the panel manages saved looks:

- **Active** switches between looks. *Default* is the startup look (`settings.js` + `user-defaults.js`). The others are your saved presets, stored in the browser's localStorage. The last look you picked comes back after a reload.
- **💾 Save preset** saves the current settings, including the camera framing. It uses the name in *New name*, or overwrites the active preset if that field is empty.
- **🗑 Delete active preset** deletes the selected preset and goes back to Default.
- **⧉ Copy settings** copies the current look as a ready-to-paste `js/user-defaults.js`.
- **📋 Paste & apply settings** applies copied settings (exported text or JSON) from the clipboard.
- **⬇ Download user-defaults.js** saves the same text as a file.

To change the **default** look for everyone (it's a project file, not browser storage), copy the settings, paste them over `js/user-defaults.js` and reload. That file is merged over `js/settings.js` at startup. Only the values that differ from `settings.js` get exported. Audio source and webcam on/off are never saved, because they need a permission click. Presets are stored the same way, so loading one gives you `settings.js` + that preset, whatever `user-defaults.js` contains.

Console equivalents (DevTools):

| Command | What it does |
| --- | --- |
| `copy(cerol.settingsSource())` | Copies the `user-defaults.js` text |
| `cerol.exportSettings()` | Prints the file contents |
| `cerol.settingsSource({ full: true })` | Every setting, not just the changes |
| `cerol.downloadSettings()` | Downloads `user-defaults.js` (move it into `js/`) |
| `cerol.importSettings({...})` | Applies a settings object live, to try it out |
| `cerol.resetSettings()` | Back to the startup look (`settings.js` + `user-defaults.js`) |

Unknown keys or wrong value types in `user-defaults.js` are ignored, with a console warning.

## Structure

```
index.html              import map, HUD markup
css/style.css
js/main.js              renderer, scene, frame loop, input → visual mapping
js/settings.js          all tweakable values (bound to the GUI)
js/user-defaults.js     your saved default look (merged over settings.js)
js/config.js            settings export / import / merge helpers
js/presets.js           named presets in localStorage
js/lines/paths.js       parametric path generators + Aizawa attractor
js/lines/Ribbon.js      in-place tube/ribbon skinning (parallel-transport frames)
js/lines/RibbonSystem.js  pooled ribbons, beat pulses
js/render/materials.js  glass / chrome / neon presets, per-frame modulation
js/render/environment.js  PMREM procedural environments
js/render/postfx.js     EffectComposer + UnrealBloom + OutputPass
js/input/AudioInput.js  mic / display audio, bands, RMS, beat detection
js/input/CameraInput.js webcam VideoTexture + motion/brightness metrics
js/ui/panel.js, hud.js  lil-gui panel, meters and toasts
```

`window.cerol` exposes the settings and actions in the devtools console, for tweaking.

## License

[MIT](LICENSE)

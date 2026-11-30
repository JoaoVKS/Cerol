// Named setting presets persisted in localStorage.
// Each preset is a snapshot diff against the built-in defaults (see config.js), so it stays
// small and loading it is "built-in defaults + preset" — independent of user-defaults.js.

const STORE_KEY = 'cerol.presets.v1';
const ACTIVE_KEY = 'cerol.activePreset';

// Keys used before the project was renamed from "SpecLines"; moved over once.
const LEGACY_STORE_KEY = 'speclines.presets.v1';
const LEGACY_ACTIVE_KEY = 'speclines.activePreset';

/** Reserved name for the startup look (settings.js + user-defaults.js). */
export const DEFAULT_PRESET = 'Default';

function storage() {
  try {
    return window.localStorage; // throws in some privacy modes
  } catch {
    return null;
  }
}

/** Merges presets saved under the old name into the new keys; on a name clash the newer one wins. */
function migrateLegacyKeys() {
  const st = storage();
  if (!st) return;
  try {
    const oldPresets = st.getItem(LEGACY_STORE_KEY);
    if (oldPresets !== null) {
      const merged = { ...JSON.parse(oldPresets), ...JSON.parse(st.getItem(STORE_KEY) || '{}') };
      st.setItem(STORE_KEY, JSON.stringify(merged));
      st.removeItem(LEGACY_STORE_KEY);
    }
    const oldActive = st.getItem(LEGACY_ACTIVE_KEY);
    if (oldActive !== null) {
      if (st.getItem(ACTIVE_KEY) === null) st.setItem(ACTIVE_KEY, oldActive);
      st.removeItem(LEGACY_ACTIVE_KEY);
    }
  } catch (err) {
    console.warn('[cerol] Could not migrate old presets:', err);
  }
}

export class PresetStore {
  constructor() {
    migrateLegacyKeys();
    this.items = this._read();
  }

  _read() {
    try {
      const data = JSON.parse(storage()?.getItem(STORE_KEY) || '{}');
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
      return {};
    }
  }

  _write() {
    try {
      storage()?.setItem(STORE_KEY, JSON.stringify(this.items));
      return true;
    } catch (err) {
      console.warn('[cerol] Could not save presets:', err);
      return false;
    }
  }

  /** Saved preset names, alphabetical. */
  list() {
    return Object.keys(this.items).sort((a, b) => a.localeCompare(b));
  }

  has(name) { return Object.prototype.hasOwnProperty.call(this.items, name); }

  get(name) { return this.has(name) ? structuredClone(this.items[name]) : null; }

  /** Stores (or overwrites) a preset. Returns false if storage failed. */
  save(name, snapshot) {
    this.items[name] = snapshot;
    return this._write();
  }

  remove(name) {
    delete this.items[name];
    if (this.active === name) this.active = DEFAULT_PRESET;
    return this._write();
  }

  /** Name of the last loaded preset; restored on the next page load. */
  get active() {
    const name = storage()?.getItem(ACTIVE_KEY);
    return name && this.has(name) ? name : DEFAULT_PRESET;
  }

  set active(name) {
    try {
      if (!name || name === DEFAULT_PRESET) storage()?.removeItem(ACTIVE_KEY);
      else storage()?.setItem(ACTIVE_KEY, name);
    } catch { /* storage unavailable: just don't remember */ }
  }
}

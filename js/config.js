// Settings persistence helpers: snapshot the live settings, diff them against the built-in
// defaults, and emit the result as the source of js/user-defaults.js. That file is merged
// over settings.js at startup, so an export pasted there becomes the new default look.
import { settings } from './settings.js';
import userDefaults from './user-defaults.js';

/** Values that need a user gesture / permission to take effect — never exported. */
const RUNTIME_ONLY = { audio: ['source'], camera: ['enabled'] };

/** Pristine copy of settings.js, taken before user defaults are merged in. */
export const BUILTIN_DEFAULTS = structuredClone(settings);

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Rounds slider noise (0.30000000004 → 0.3) so exports stay clean and diffs stable. */
function clean(value) {
  if (typeof value === 'number') return Math.round(value * 1e4) / 1e4;
  if (Array.isArray(value)) return value.map(clean);
  if (isPlainObject(value)) {
    const out = {};
    for (const k in value) out[k] = clean(value[k]);
    return out;
  }
  return value;
}

function stripRuntime(obj) {
  for (const group in RUNTIME_ONLY) {
    for (const key of RUNTIME_ONLY[group]) if (obj[group]) delete obj[group][key];
  }
  return obj;
}

/** Leaves of `current` that differ from `base` (nested objects only where something changed). */
function diff(current, base) {
  const out = {};
  for (const k in current) {
    const a = current[k], b = base?.[k];
    if (isPlainObject(a)) {
      const d = diff(a, b);
      if (Object.keys(d).length) out[k] = d;
    } else if (JSON.stringify(a) !== JSON.stringify(b)) {
      out[k] = a;
    }
  }
  return out;
}

/**
 * Deep-merges `src` into `target`, accepting only keys and types that already exist in
 * settings, so a stale or mistyped file can't break the app. Returns a list of warnings.
 */
export function mergeInto(target, src, path = '', warnings = []) {
  for (const k in src) {
    const where = path ? `${path}.${k}` : k;
    if (!(k in target)) { warnings.push(`unknown setting "${where}" ignored`); continue; }
    const t = target[k], v = src[k];
    if (isPlainObject(t)) {
      if (isPlainObject(v)) mergeInto(t, v, where, warnings);
      else warnings.push(`"${where}" should be an object`);
    } else if (Array.isArray(t)) {
      if (Array.isArray(v) && v.length === t.length) target[k] = v.slice();
      else warnings.push(`"${where}" should be an array of ${t.length}`);
    } else if (typeof v === typeof t) {
      target[k] = v;
    } else {
      warnings.push(`"${where}" should be a ${typeof t}`);
    }
  }
  return warnings;
}

/** Merges js/user-defaults.js over the built-in defaults. Call once, before setup. */
export function applyUserDefaults() {
  const warnings = mergeInto(settings, userDefaults);
  for (const w of warnings) console.warn(`[cerol] user-defaults.js: ${w}`);
}

/** Current settings as a plain object: only changes vs. settings.js, or everything with full. */
export function snapshot({ full = false } = {}) {
  const current = stripRuntime(clean(structuredClone(settings)));
  return full ? current : diff(current, stripRuntime(clean(structuredClone(BUILTIN_DEFAULTS))));
}

/**
 * Replaces `target` with built-in defaults + `snap` (a snapshot/diff), keeping the
 * runtime-only values (active audio source, webcam state) untouched.
 */
export function loadSnapshotInto(target, snap) {
  const keep = {};
  for (const group in RUNTIME_ONLY) {
    keep[group] = {};
    for (const key of RUNTIME_ONLY[group]) keep[group][key] = target[group][key];
  }
  const warnings = mergeInto(target, structuredClone(BUILTIN_DEFAULTS));
  warnings.push(...mergeInto(target, snap));
  mergeInto(target, keep);
  return warnings;
}

/** The startup look (settings.js + user-defaults.js) as a snapshot. */
export function startupSnapshot() {
  return structuredClone(userDefaults);
}

/**
 * Parses pasted settings: either the exported module text (`export default {...};`
 * with // comment lines) or plain JSON.
 */
export function parseSettingsText(text) {
  const body = text
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n')
    .replace(/^\s*export\s+default\s+/, '')
    .replace(/;\s*$/, '');
  const obj = JSON.parse(body);
  if (!isPlainObject(obj)) throw new Error('Settings must be an object.');
  return obj;
}

/** Source text for js/user-defaults.js. */
export function toModuleSource(obj) {
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  return (
    `// Exported from Cerol on ${stamp}.\n` +
    `// Merged over js/settings.js at startup — only the values listed here change.\n` +
    `export default ${JSON.stringify(obj, null, 2)};\n`
  );
}

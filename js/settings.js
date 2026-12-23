/**
 * Persistent user settings store for Compass Bellows.
 * Safely reads/writes JSON preferences in localStorage with validation.
 */

const SETTINGS_STORAGE_KEY = 'compass_bellows_settings';

export const DEFAULT_SETTINGS = Object.freeze({
  musicEnabled: true,
  sfxEnabled: true,
  masterVolume: 0.7,
  reducedAnimations: false,
});

function clampVolume(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return DEFAULT_SETTINGS.masterVolume;
  }
  return Math.max(0, Math.min(1, num));
}

export class SettingsManager {
  constructor(storageKey = SETTINGS_STORAGE_KEY) {
    this.storageKey = storageKey;
    this.values = { ...DEFAULT_SETTINGS };
    this._listeners = new Set();
    this.load();
  }

  load() {
    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (!raw) {
        this.values = { ...DEFAULT_SETTINGS };
        return this.values;
      }
      const parsed = JSON.parse(raw);
      this.values = {
        musicEnabled: typeof parsed.musicEnabled === 'boolean'
          ? parsed.musicEnabled
          : DEFAULT_SETTINGS.musicEnabled,
        sfxEnabled: typeof parsed.sfxEnabled === 'boolean'
          ? parsed.sfxEnabled
          : DEFAULT_SETTINGS.sfxEnabled,
        masterVolume: clampVolume(parsed.masterVolume),
        reducedAnimations: typeof parsed.reducedAnimations === 'boolean'
          ? parsed.reducedAnimations
          : DEFAULT_SETTINGS.reducedAnimations,
      };
    } catch {
      this.values = { ...DEFAULT_SETTINGS };
    }
    return this.values;
  }

  save() {
    try {
      window.localStorage.setItem(this.storageKey, JSON.stringify(this.values));
    } catch {
      // Ignore restricted storage environments
    }
  }

  get() {
    return { ...this.values };
  }

  update(patch = {}) {
    const next = { ...this.values };
    if (typeof patch.musicEnabled === 'boolean') next.musicEnabled = patch.musicEnabled;
    if (typeof patch.sfxEnabled === 'boolean') next.sfxEnabled = patch.sfxEnabled;
    if (patch.masterVolume !== undefined) next.masterVolume = clampVolume(patch.masterVolume);
    if (typeof patch.reducedAnimations === 'boolean') next.reducedAnimations = patch.reducedAnimations;

    this.values = next;
    this.save();
    for (const listener of this._listeners) {
      listener(this.get());
    }
    return this.get();
  }

  onChange(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }
}

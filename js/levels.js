/**
 * Level environment configurations and progression manager.
 *
 * Phase 3 updates the 4 chart cards with official names, descriptions,
 * difficulties, and localStorage-backed unlock progression. Full level
 * win/loss gameplay remains reserved for later phases.
 */

const PROGRESS_STORAGE_KEY = 'compass_bellows_progress';

export const TOTAL_LEVELS = 4;

export const LEVEL_MANIFEST = Object.freeze([
  Object.freeze({
    id: 1,
    name: 'Calm Waters',
    difficulty: 'Easy',
    description: 'Gentle trade winds and twin linked hearths. Learn to aim the azimuth compass and balance steady forge heat.',
    subtitle: 'Calm trade winds · Twin linked hearths',
    implemented: true,
    bellows: Object.freeze({
      maximumPressure: 100,
      compressionStrength: 60,
      airflowStrength: 1,
      refillSpeed: 5.4,
      pressureDecayRate: 32,
    }),
    environment: Object.freeze({
      ambientTemp: 28,
      expansionDuration: 10,
      contractionDuration: 8,
      windIntensity: 0.18,
      windDirection: 0.42,
      declinationStorm: Object.freeze({
        active: false,
        intensity: 0.0,
        driftAngle: 0.0,
        label: 'Clear',
      }),
    }),
    hearths: Object.freeze([
      Object.freeze({
        id: 'hearth-west',
        label: 'West Forge',
        x: 235,
        y: 418,
        initialTemp: 52,
        safeMin: 42,
        safeMax: 74,
        warningLow: 28,
        warningHigh: 86,
        coolRate: 3.1,
        efficiency: 1.0,
      }),
      Object.freeze({
        id: 'hearth-east',
        label: 'East Forge',
        x: 1045,
        y: 418,
        initialTemp: 46,
        safeMin: 42,
        safeMax: 74,
        warningLow: 28,
        warningHigh: 86,
        coolRate: 3.6,
        efficiency: 1.0,
      }),
    ]),
  }),
  Object.freeze({
    id: 2,
    name: 'Split Currents',
    difficulty: 'Medium',
    description: 'Shifting coastal gusts cool each furnace at different speeds. Keep both chambers steady through uneven tides.',
    subtitle: 'Shifting gusts · Asymmetric cooling',
    implemented: true,
    bellows: Object.freeze({
      maximumPressure: 110,
      compressionStrength: 56,
      airflowStrength: 0.95,
      refillSpeed: 5.1,
      pressureDecayRate: 34,
    }),
    environment: Object.freeze({
      ambientTemp: 24,
      expansionDuration: 9,
      contractionDuration: 9,
      windIntensity: 0.38,
      windDirection: -0.65,
      declinationStorm: Object.freeze({
        active: false,
        intensity: 0.15,
        driftAngle: 0.08,
        label: 'Slight Drift',
      }),
    }),
    hearths: Object.freeze([
      Object.freeze({
        id: 'hearth-port',
        label: 'Port Foundry',
        x: 235,
        y: 392,
        initialTemp: 54,
        safeMin: 45,
        safeMax: 75,
        warningLow: 30,
        warningHigh: 86,
        coolRate: 3.9,
        efficiency: 0.95,
      }),
      Object.freeze({
        id: 'hearth-starboard',
        label: 'Starboard Kiln',
        x: 1045,
        y: 446,
        initialTemp: 44,
        safeMin: 45,
        safeMax: 75,
        warningLow: 30,
        warningHigh: 86,
        coolRate: 4.5,
        efficiency: 1.05,
      }),
    ]),
  }),
  Object.freeze({
    id: 3,
    name: 'Declination Storm',
    difficulty: 'Hard',
    description: 'Squalls deflect the brass compass needle while three linked hearths demand rapid, precise bellows bursts.',
    subtitle: 'Strong crosswinds · Three linked hearths',
    implemented: true,
    bellows: Object.freeze({
      maximumPressure: 120,
      compressionStrength: 52,
      airflowStrength: 0.9,
      refillSpeed: 4.8,
      pressureDecayRate: 36,
    }),
    environment: Object.freeze({
      ambientTemp: 21,
      expansionDuration: 8,
      contractionDuration: 10,
      windIntensity: 0.6,
      windDirection: 1.1,
      declinationStorm: Object.freeze({
        active: true,
        intensity: 0.35,
        driftAngle: 0.16,
        label: 'Squall Watch',
      }),
    }),
    hearths: Object.freeze([
      Object.freeze({
        id: 'hearth-nw',
        label: 'North-West',
        x: 225,
        y: 356,
        initialTemp: 50,
        safeMin: 46,
        safeMax: 74,
        warningLow: 32,
        warningHigh: 85,
        coolRate: 4.4,
        efficiency: 0.92,
      }),
      Object.freeze({
        id: 'hearth-ne',
        label: 'North-East',
        x: 1055,
        y: 356,
        initialTemp: 48,
        safeMin: 46,
        safeMax: 74,
        warningLow: 32,
        warningHigh: 85,
        coolRate: 4.8,
        efficiency: 0.95,
      }),
      Object.freeze({
        id: 'hearth-south',
        label: 'Keel Hearth',
        x: 930,
        y: 558,
        initialTemp: 56,
        safeMin: 48,
        safeMax: 76,
        warningLow: 34,
        warningHigh: 86,
        coolRate: 4.1,
        efficiency: 1.0,
      }),
    ]),
  }),
  Object.freeze({
    id: 4,
    name: 'Master Cartographer',
    difficulty: 'Expert',
    description: 'Command four ancient forge hearths through fierce magnetic storms and punishing contraction sweeps.',
    subtitle: 'Storm front · Four linked hearths',
    implemented: true,
    bellows: Object.freeze({
      maximumPressure: 130,
      compressionStrength: 48,
      airflowStrength: 0.85,
      refillSpeed: 4.5,
      pressureDecayRate: 38,
    }),
    environment: Object.freeze({
      ambientTemp: 18,
      expansionDuration: 7,
      contractionDuration: 11,
      windIntensity: 0.82,
      windDirection: -1.4,
      declinationStorm: Object.freeze({
        active: true,
        intensity: 0.72,
        driftAngle: 0.28,
        label: 'Storm Active',
      }),
    }),
    hearths: Object.freeze([
      Object.freeze({
        id: 'hearth-nw',
        label: 'Helm Forge',
        x: 215,
        y: 340,
        initialTemp: 52,
        safeMin: 48,
        safeMax: 73,
        warningLow: 34,
        warningHigh: 84,
        coolRate: 5.0,
        efficiency: 0.9,
      }),
      Object.freeze({
        id: 'hearth-sw',
        label: 'Bilge Kiln',
        x: 255,
        y: 550,
        initialTemp: 49,
        safeMin: 48,
        safeMax: 73,
        warningLow: 34,
        warningHigh: 84,
        coolRate: 5.2,
        efficiency: 0.92,
      }),
      Object.freeze({
        id: 'hearth-ne',
        label: 'Mast Foundry',
        x: 1065,
        y: 340,
        initialTemp: 50,
        safeMin: 48,
        safeMax: 73,
        warningLow: 34,
        warningHigh: 84,
        coolRate: 5.4,
        efficiency: 0.9,
      }),
      Object.freeze({
        id: 'hearth-se',
        label: 'Stern Hearth',
        x: 1025,
        y: 550,
        initialTemp: 47,
        safeMin: 48,
        safeMax: 73,
        warningLow: 34,
        warningHigh: 84,
        coolRate: 5.6,
        efficiency: 0.94,
      }),
    ]),
  }),
]);

export class LevelManager {
  constructor(manifest = LEVEL_MANIFEST) {
    if (!Array.isArray(manifest) || manifest.length === 0) {
      throw new Error('LevelManager requires a non-empty level manifest.');
    }
    this.manifest = manifest;
    this.currentIndex = 0;
    this.unlockedLevel = this._readUnlockedLevel();
  }

  _readUnlockedLevel() {
    try {
      const raw = window.localStorage.getItem(PROGRESS_STORAGE_KEY);
      if (!raw) {
        return 1;
      }
      const parsed = JSON.parse(raw);
      const level = Number(parsed.unlockedLevel);
      if (Number.isInteger(level) && level >= 1 && level <= this.manifest.length) {
        return level;
      }
      return 1;
    } catch {
      return 1;
    }
  }

  _saveProgress() {
    try {
      window.localStorage.setItem(
        PROGRESS_STORAGE_KEY,
        JSON.stringify({ unlockedLevel: this.unlockedLevel })
      );
    } catch {
      // Ignore storage errors
    }
  }

  get totalLevels() {
    return this.manifest.length;
  }

  get currentLevelNumber() {
    return this.currentIndex + 1;
  }

  getManifest() {
    return this.manifest;
  }

  getCurrentLevel() {
    return this.manifest[this.currentIndex];
  }

  getCurrentEnvironment() {
    return this.getCurrentLevel().environment;
  }

  getCurrentHearths() {
    return this.getCurrentLevel().hearths;
  }

  isUnlocked(levelNumber) {
    return Number.isInteger(levelNumber) && levelNumber >= 1 && levelNumber <= this.unlockedLevel;
  }

  unlockUpTo(levelNumber) {
    const clamped = Math.max(1, Math.min(this.manifest.length, Math.floor(levelNumber)));
    if (clamped > this.unlockedLevel) {
      this.unlockedLevel = clamped;
      this._saveProgress();
    }
    return this.unlockedLevel;
  }

  unlockNextAfterCurrent() {
    return this.unlockUpTo(this.currentLevelNumber + 1);
  }

  resetProgress() {
    this.unlockedLevel = 1;
    this.currentIndex = 0;
    this._saveProgress();
    return this.getCurrentLevel();
  }

  setLevel(levelNumber) {
    const index = levelNumber - 1;
    if (!Number.isInteger(index) || index < 0 || index >= this.manifest.length) {
      throw new RangeError(`Level number must be between 1 and ${this.manifest.length}.`);
    }
    this.currentIndex = index;
    return this.getCurrentLevel();
  }

  hasNextLevel() {
    return this.currentIndex < this.manifest.length - 1;
  }

  nextLevel() {
    if (!this.hasNextLevel()) {
      return null;
    }
    this.currentIndex += 1;
    return this.getCurrentLevel();
  }

  reset() {
    this.currentIndex = 0;
    return this.getCurrentLevel();
  }
}

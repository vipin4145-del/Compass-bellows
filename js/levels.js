/**
 * Level environment configurations and progression manager.
 *
 * Phase 2 provides declarative environment parameters and linked-hearth layouts
 * for all 4 planned charts (increasing in complexity) without implementing
 * Phase 3 win/loss gameplay loops.
 */

export const TOTAL_LEVELS = 4;

export const LEVEL_MANIFEST = Object.freeze([
  Object.freeze({
    id: 1,
    name: 'Chart I: Lantern Shoals',
    subtitle: 'Calm trade winds · Twin linked hearths',
    implemented: false,
    environment: Object.freeze({
      ambientTemp: 28,
      expansionDuration: 10,
      contractionDuration: 8,
      windIntensity: 0.18,
      windDirection: 0.42, // radians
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
    name: 'Chart II: Copper Strait',
    subtitle: 'Shifting gusts · Asymmetric cooling',
    implemented: false,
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
    name: 'Chart III: Ember Archipelago',
    subtitle: 'Strong crosswinds · Three linked hearths',
    implemented: false,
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
    name: 'Chart IV: Declination Reef',
    subtitle: 'Storm front · Four linked hearths',
    implemented: false,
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
  }

  get totalLevels() {
    return this.manifest.length;
  }

  get currentLevelNumber() {
    return this.currentIndex + 1;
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

/**
 * Levels manifest and progression manager.
 * Phase 1 defines the 4-level contract without implementing full level gameplay.
 */

export const TOTAL_LEVELS = 4;

export const LEVEL_MANIFEST = Object.freeze([
  Object.freeze({ id: 1, name: 'Chart I', subtitle: 'Planned for upcoming phase', implemented: false }),
  Object.freeze({ id: 2, name: 'Chart II', subtitle: 'Planned for upcoming phase', implemented: false }),
  Object.freeze({ id: 3, name: 'Chart III', subtitle: 'Planned for upcoming phase', implemented: false }),
  Object.freeze({ id: 4, name: 'Chart IV', subtitle: 'Planned for upcoming phase', implemented: false }),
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

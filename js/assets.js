/**
 * Asset manager for Compass Bellows.
 * Preloads optimized SVG/PNG assets with caching and safe per-asset fallbacks.
 */

export const IMAGE_MANIFEST = Object.freeze({
  compassRose: './assets/images/compass-rose.svg',
  seaCurrent: './assets/images/sea-current.svg',
  victorySeal: './assets/images/victory-seal.svg',
  gameOverAnchor: './assets/images/gameover-anchor.svg',
  warningSigil: './assets/images/warning-sigil.svg',
  navMarker: './assets/images/nav-marker.svg',
});

export class AssetManager {
  constructor(manifest = IMAGE_MANIFEST) {
    this.manifest = manifest;
    this.images = new Map();
    this.failed = new Set();
    this.loaded = false;
  }

  get(key) {
    return this.images.get(key) ?? null;
  }

  isLoaded(key) {
    const img = this.images.get(key);
    return Boolean(img && img.complete && img.naturalWidth > 0);
  }

  getStatus() {
    return {
      total: Object.keys(this.manifest).length,
      loaded: this.images.size,
      failed: Array.from(this.failed),
    };
  }

  preloadAll() {
    const entries = Object.entries(this.manifest);
    const tasks = entries.map(([key, src]) => this._loadImage(key, src));
    return Promise.all(tasks).then(() => {
      this.loaded = true;
      return this.getStatus();
    });
  }

  _loadImage(key, src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';

      const onDone = (ok) => {
        img.onload = null;
        img.onerror = null;
        if (ok) {
          this.images.set(key, img);
        } else {
          this.failed.add(key);
        }
        resolve(ok);
      };

      img.onload = () => onDone(true);
      img.onerror = () => onDone(false);
      img.src = src;
    });
  }
}

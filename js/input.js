/**
 * Shared keyboard, pointer, and focus-loss input state for Compass Bellows.
 */

export class InputManager {
  constructor() {
    this.keys = new Set();
    this.aimMode = 'player';
    this.pointer = {
      x: 640,
      y: 274,
      down: false,
      pointerId: null,
      active: false,
    };
    this.selectedHearthId = null;
    this.hoveredHearthId = null;

    this.canvas = null;
    this._listeners = [];
  }

  attach(canvas, handlers = {}) {
    if (this.canvas) {
      if (this.canvas === canvas) {
        return;
      }
      throw new Error('InputManager is already attached to another canvas.');
    }
    if (!canvas || typeof canvas.addEventListener !== 'function') {
      throw new Error('InputManager requires a valid canvas element.');
    }

    this.canvas = canvas;
    this._listen(window, 'keydown', handlers.onKeyDown);
    this._listen(window, 'keyup', handlers.onKeyUp);
    this._listen(window, 'blur', handlers.onBlur);
    this._listen(document, 'visibilitychange', () => {
      if (document.hidden) {
        handlers.onBlur?.();
      }
    });
    this._listen(canvas, 'pointermove', handlers.onPointerMove);
    this._listen(canvas, 'pointerdown', handlers.onPointerDown);
    this._listen(window, 'pointerup', handlers.onPointerUp);
    this._listen(window, 'pointercancel', handlers.onPointerUp);
    this._listen(canvas, 'pointerleave', handlers.onPointerLeave);
    this._listen(canvas, 'lostpointercapture', handlers.onPointerUp);
  }

  _listen(target, type, callback) {
    if (typeof callback !== 'function') {
      return;
    }
    target.addEventListener(type, callback);
    this._listeners.push({ target, type, callback });
  }

  clear() {
    this.keys.clear();
    this.pointer.down = false;
    this.pointer.pointerId = null;
  }

  detach() {
    for (const { target, type, callback } of this._listeners) {
      target.removeEventListener(type, callback);
    }
    this._listeners = [];
    this.canvas = null;
    this.clear();
  }
}

/**
 * Core game engine for Compass Bellows (Phase 1 foundation).
 * Provides:
 * - Game state machine (main menu, playing, paused, level completed, game over)
 * - Responsive DPR-aware HTML5 Canvas 2D scaling
 * - requestAnimationFrame loop with clamped delta time
 * - Keyboard and mouse input handling
 * - Nautical cartographer background rendering and module coordination
 */

import { AudioManager } from './audio.js';
import { Bellows } from './bellows.js';
import { LevelManager } from './levels.js';
import { Player } from './player.js';
import { TemperatureSystem } from './temperature.js';
import { UI } from './ui.js';

export const GAME_STATES = Object.freeze({
  MAIN_MENU: 'main_menu',
  PLAYING: 'playing',
  PAUSED: 'paused',
  LEVEL_COMPLETED: 'level_completed',
  GAME_OVER: 'game_over',
});

const VALID_TRANSITIONS = Object.freeze({
  [GAME_STATES.MAIN_MENU]: new Set([GAME_STATES.PLAYING]),
  [GAME_STATES.PLAYING]: new Set([
    GAME_STATES.PAUSED,
    GAME_STATES.LEVEL_COMPLETED,
    GAME_STATES.GAME_OVER,
    GAME_STATES.MAIN_MENU,
  ]),
  [GAME_STATES.PAUSED]: new Set([
    GAME_STATES.PLAYING,
    GAME_STATES.MAIN_MENU,
  ]),
  [GAME_STATES.LEVEL_COMPLETED]: new Set([
    GAME_STATES.PLAYING,
    GAME_STATES.MAIN_MENU,
  ]),
  [GAME_STATES.GAME_OVER]: new Set([
    GAME_STATES.PLAYING,
    GAME_STATES.MAIN_MENU,
  ]),
});

export const LOGICAL_WIDTH = 1280;
export const LOGICAL_HEIGHT = 720;
const MAX_DELTA_SECONDS = 0.05;
const CHART_MARGIN = 44;

const PREVENT_DEFAULT_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);

export class Game {
  constructor(canvas, options = {}) {
    if (!canvas || typeof canvas.getContext !== 'function') {
      throw new Error('A valid HTMLCanvasElement is required to start the game.');
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to acquire 2D rendering context from canvas.');
    }

    this.canvas = canvas;
    this.ctx = ctx;
    this.onError = options.onError ?? null;

    this.state = GAME_STATES.MAIN_MENU;
    this.elapsedTime = 0;
    this.lastTimestamp = 0;
    this.rafId = null;
    this.isRunning = false;

    this.viewport = {
      cssWidth: LOGICAL_WIDTH,
      cssHeight: LOGICAL_HEIGHT,
      dpr: 1,
      scale: 1,
      offsetX: 0,
      offsetY: 0,
    };

    this.chartBounds = {
      x: CHART_MARGIN,
      y: CHART_MARGIN + 22,
      width: LOGICAL_WIDTH - CHART_MARGIN * 2,
      height: LOGICAL_HEIGHT - (CHART_MARGIN * 2 + 22),
    };

    this.input = {
      keys: new Set(),
      pointer: {
        x: LOGICAL_WIDTH * 0.5,
        y: LOGICAL_HEIGHT * 0.5,
        down: false,
        active: false,
      },
    };

    this.audio = new AudioManager();
    this.levels = new LevelManager();
    this.player = new Player(LOGICAL_WIDTH * 0.5, LOGICAL_HEIGHT * 0.5 + 10);
    this.bellows = new Bellows();
    this.temperature = new TemperatureSystem();

    this.ui = new UI({
      onStart: () => this.startGame(),
      onResume: () => this.resumeGame(),
      onTogglePause: () => this.togglePause(),
      onRestart: () => this.restartLevel(),
      onNextLevel: () => this.advanceLevel(),
      onMainMenu: () => this.returnToMenu(),
      onToggleMute: () => this.toggleMute(),
    });

    this.ui.updateMute(this.audio.isMuted());
    this.ui.syncState(this.state, {
      levelNumber: this.levels.currentLevelNumber,
      totalLevels: this.levels.totalLevels,
      hasNextLevel: this.levels.hasNextLevel(),
    });
    this.ui.updateTemperature(this.temperature.value);

    this._boundLoop = (timestamp) => this._loop(timestamp);
    this._boundResize = () => this.resize();
    this._boundKeyDown = (event) => this._handleKeyDown(event);
    this._boundKeyUp = (event) => this._handleKeyUp(event);
    this._boundBlur = () => this._clearInputs();
    this._boundPointerMove = (event) => this._handlePointerMove(event);
    this._boundPointerDown = (event) => this._handlePointerDown(event);
    this._boundPointerUp = () => this._handlePointerUp();
    this._boundPointerLeave = () => {
      this.input.pointer.active = false;
      this.input.pointer.down = false;
    };

    this._resizeObserver = null;
    this._attachListeners();
    this.resize();
  }

  _attachListeners() {
    window.addEventListener('resize', this._boundResize);
    window.addEventListener('keydown', this._boundKeyDown);
    window.addEventListener('keyup', this._boundKeyUp);
    window.addEventListener('blur', this._boundBlur);

    this.canvas.addEventListener('pointermove', this._boundPointerMove);
    this.canvas.addEventListener('pointerdown', this._boundPointerDown);
    window.addEventListener('pointerup', this._boundPointerUp);
    this.canvas.addEventListener('pointerleave', this._boundPointerLeave);

    if (typeof ResizeObserver === 'function' && this.canvas.parentElement) {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.canvas.parentElement);
    }
  }

  _detachListeners() {
    window.removeEventListener('resize', this._boundResize);
    window.removeEventListener('keydown', this._boundKeyDown);
    window.removeEventListener('keyup', this._boundKeyUp);
    window.removeEventListener('blur', this._boundBlur);

    this.canvas.removeEventListener('pointermove', this._boundPointerMove);
    this.canvas.removeEventListener('pointerdown', this._boundPointerDown);
    window.removeEventListener('pointerup', this._boundPointerUp);
    this.canvas.removeEventListener('pointerleave', this._boundPointerLeave);

    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
  }

  _clearInputs() {
    this.input.keys.clear();
    this.input.pointer.down = false;
  }

  _toLogicalCoords(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const x = (localX - this.viewport.offsetX) / this.viewport.scale;
    const y = (localY - this.viewport.offsetY) / this.viewport.scale;
    return {
      x: Math.max(0, Math.min(LOGICAL_WIDTH, x)),
      y: Math.max(0, Math.min(LOGICAL_HEIGHT, y)),
    };
  }

  _handlePointerMove(event) {
    const coords = this._toLogicalCoords(event.clientX, event.clientY);
    this.input.pointer.x = coords.x;
    this.input.pointer.y = coords.y;
    this.input.pointer.active = true;
  }

  _handlePointerDown(event) {
    if (event.button !== 0) {
      return;
    }
    this.audio.unlock();
    const coords = this._toLogicalCoords(event.clientX, event.clientY);
    this.input.pointer.x = coords.x;
    this.input.pointer.y = coords.y;
    this.input.pointer.active = true;
    this.input.pointer.down = true;
    this.canvas.focus({ preventScroll: true });

    if (this.state === GAME_STATES.PLAYING) {
      this.triggerBellows();
    }
  }

  _handlePointerUp() {
    this.input.pointer.down = false;
  }

  _handleKeyDown(event) {
    const { code } = event;
    if (PREVENT_DEFAULT_KEYS.has(code)) {
      event.preventDefault();
    }

    const isRepeat = event.repeat;
    this.input.keys.add(code);

    if (isRepeat) {
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (code === 'KeyP' || code === 'Escape') {
      if (this.state === GAME_STATES.PLAYING || this.state === GAME_STATES.PAUSED) {
        this.togglePause();
      }
      return;
    }

    if (code === 'Enter' && this.state === GAME_STATES.MAIN_MENU) {
      this.startGame();
      return;
    }

    if (code === 'Space' && this.state === GAME_STATES.PLAYING) {
      this.triggerBellows();
    }
  }

  _handleKeyUp(event) {
    this.input.keys.delete(event.code);
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const cssWidth = Math.max(1, Math.round(rect.width));
    const cssHeight = Math.max(1, Math.round(rect.height));
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));

    const targetWidth = Math.round(cssWidth * dpr);
    const targetHeight = Math.round(cssHeight * dpr);

    if (this.canvas.width !== targetWidth || this.canvas.height !== targetHeight) {
      this.canvas.width = targetWidth;
      this.canvas.height = targetHeight;
    }

    const scale = Math.min(cssWidth / LOGICAL_WIDTH, cssHeight / LOGICAL_HEIGHT);
    const offsetX = (cssWidth - LOGICAL_WIDTH * scale) * 0.5;
    const offsetY = (cssHeight - LOGICAL_HEIGHT * scale) * 0.5;

    this.viewport = { cssWidth, cssHeight, dpr, scale, offsetX, offsetY };
  }

  setState(nextState) {
    if (!Object.values(GAME_STATES).includes(nextState)) {
      throw new Error(`Invalid game state: "${nextState}"`);
    }

    if (nextState === this.state) {
      return true;
    }

    const allowed = VALID_TRANSITIONS[this.state];
    if (!allowed || !allowed.has(nextState)) {
      return false;
    }

    this.state = nextState;
    if (nextState !== GAME_STATES.PLAYING) {
      this._clearInputs();
    }

    this.ui.syncState(this.state, {
      levelNumber: this.levels.currentLevelNumber,
      totalLevels: this.levels.totalLevels,
      hasNextLevel: this.levels.hasNextLevel(),
    });
    this.audio.playStateChange();
    return true;
  }

  resetSessionEntities() {
    this.player.reset(
      this.chartBounds.x + this.chartBounds.width * 0.5,
      this.chartBounds.y + this.chartBounds.height * 0.5
    );
    this.bellows.reset();
    this.temperature.reset();
    this.ui.updateTemperature(this.temperature.value);
  }

  startGame() {
    this.audio.unlock();
    this.audio.playUiClick();
    this.levels.reset();
    this.resetSessionEntities();
    this.setState(GAME_STATES.PLAYING);
    this.canvas.focus({ preventScroll: true });
  }

  resumeGame() {
    this.audio.playUiClick();
    this.setState(GAME_STATES.PLAYING);
    this.canvas.focus({ preventScroll: true });
  }

  togglePause() {
    this.audio.playUiClick();
    if (this.state === GAME_STATES.PLAYING) {
      this.setState(GAME_STATES.PAUSED);
    } else if (this.state === GAME_STATES.PAUSED) {
      this.setState(GAME_STATES.PLAYING);
      this.canvas.focus({ preventScroll: true });
    }
  }

  restartLevel() {
    this.audio.playUiClick();
    this.resetSessionEntities();
    this.setState(GAME_STATES.PLAYING);
    this.canvas.focus({ preventScroll: true });
  }

  advanceLevel() {
    this.audio.playUiClick();
    if (!this.levels.nextLevel()) {
      this.levels.reset();
    }
    this.resetSessionEntities();
    this.setState(GAME_STATES.PLAYING);
    this.canvas.focus({ preventScroll: true });
  }

  returnToMenu() {
    this.audio.playUiClick();
    this.resetSessionEntities();
    this.setState(GAME_STATES.MAIN_MENU);
  }

  toggleMute() {
    const muted = this.audio.toggleMute();
    this.ui.updateMute(muted);
  }

  triggerBellows() {
    if (!this.bellows.pump(this.player.x, this.player.y)) {
      return false;
    }
    this.temperature.addHeat(this.bellows.heatPerPump);
    this.ui.updateTemperature(this.temperature.value);
    this.audio.playBellowsPulse();
    return true;
  }

  start() {
    if (this.isRunning) {
      return;
    }
    this.isRunning = true;
    this.lastTimestamp = performance.now();
    this.rafId = window.requestAnimationFrame(this._boundLoop);
  }

  stop() {
    this.isRunning = false;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  destroy() {
    this.stop();
    this._detachListeners();
    this.ui.destroy();
  }

  getSnapshot() {
    return {
      state: this.state,
      level: this.levels.currentLevelNumber,
      totalLevels: this.levels.totalLevels,
      temperature: Math.round(this.temperature.value),
      player: { x: Math.round(this.player.x), y: Math.round(this.player.y) },
      muted: this.audio.isMuted(),
      canvas: { width: this.canvas.width, height: this.canvas.height },
    };
  }

  _loop(timestamp) {
    if (!this.isRunning) {
      return;
    }

    try {
      const rawDt = (timestamp - this.lastTimestamp) / 1000;
      this.lastTimestamp = timestamp;
      const dt = Number.isFinite(rawDt) ? Math.max(0, Math.min(MAX_DELTA_SECONDS, rawDt)) : 0;

      this.update(dt);
      this.render();
    } catch (error) {
      this.stop();
      const message = error instanceof Error ? error.message : String(error);
      this.ui.showError(message);
      this.onError?.(error);
      return;
    }

    this.rafId = window.requestAnimationFrame(this._boundLoop);
  }

  update(dt) {
    this.elapsedTime += dt;

    if (this.state === GAME_STATES.PLAYING) {
      this.player.update(dt, this.input, this.chartBounds);
      this.bellows.update(dt);
      this.temperature.update(dt);
      this.ui.updateTemperature(this.temperature.value);
    }
  }

  render() {
    const { ctx } = this;
    const { dpr, scale, offsetX, offsetY } = this.viewport;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Clear with deep ocean backdrop
    ctx.fillStyle = '#06131f';
    ctx.fillRect(0, 0, this.viewport.cssWidth, this.viewport.cssHeight);

    // Apply logical coordinate transform (1280 x 720)
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    this._renderBackground(ctx);

    if (this.state !== GAME_STATES.MAIN_MENU) {
      this.bellows.render(ctx);
      this.player.render(ctx, this.bellows.pressure);
      this.temperature.render(ctx, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    }

    ctx.restore();
  }

  _renderBackground(ctx) {
    const { x, y, width, height } = this.chartBounds;
    const cx = x + width * 0.5;
    const cy = y + height * 0.5;

    // Outer ocean vignette
    const seaGrad = ctx.createRadialGradient(cx, cy, 120, cx, cy, 820);
    seaGrad.addColorStop(0, '#12324c');
    seaGrad.addColorStop(1, '#06131f');
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Antique parchment chart surface
    const parchmentGrad = ctx.createRadialGradient(cx, cy, 80, cx, cy, 680);
    parchmentGrad.addColorStop(0, '#f2e4c2');
    parchmentGrad.addColorStop(0.65, '#dfca98');
    parchmentGrad.addColorStop(1, '#be9b63');
    ctx.fillStyle = parchmentGrad;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 10);
    ctx.fill();

    // Subtle warm forge corner glow clipped to chart
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 10);
    ctx.clip();

    const heatGlow = ctx.createRadialGradient(cx, y + height, 30, cx, y + height, 460);
    const glowAlpha = 0.08 + this.temperature.normalized * 0.16;
    heatGlow.addColorStop(0, `rgba(242, 139, 48, ${glowAlpha.toFixed(3)})`);
    heatGlow.addColorStop(1, 'rgba(242, 139, 48, 0)');
    ctx.fillStyle = heatGlow;
    ctx.fillRect(x, y, width, height);

    // Cartographic latitude/longitude grid
    ctx.strokeStyle = 'rgba(78, 56, 36, 0.16)';
    ctx.lineWidth = 1;
    const gridStep = 64;
    ctx.beginPath();
    for (let gx = x + gridStep; gx < x + width; gx += gridStep) {
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + height);
    }
    for (let gy = y + gridStep; gy < y + height; gy += gridStep) {
      ctx.moveTo(x, gy);
      ctx.lineTo(x + width, gy);
    }
    ctx.stroke();

    // Rhumb lines radiating from the compass rose center
    ctx.strokeStyle = 'rgba(110, 76, 34, 0.14)';
    ctx.lineWidth = 1;
    const rayCount = 16;
    ctx.beginPath();
    for (let i = 0; i < rayCount; i += 1) {
      const angle = (i / rayCount) * Math.PI * 2;
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * 760, cy + Math.sin(angle) * 760);
    }
    ctx.stroke();

    // Decorative central compass rose
    this._renderCompassRose(ctx, cx, cy);

    // Inner cartographic border vignette
    const edgeGrad = ctx.createRadialGradient(cx, cy, width * 0.34, cx, cy, width * 0.66);
    edgeGrad.addColorStop(0, 'rgba(37, 25, 15, 0)');
    edgeGrad.addColorStop(1, 'rgba(37, 25, 15, 0.32)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(x, y, width, height);

    ctx.restore();

    // Double brass chart frame
    ctx.strokeStyle = '#d4a145';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 10);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(78, 56, 36, 0.55)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.roundRect(x + 8, y + 8, width - 16, height - 16, 6);
    ctx.stroke();

    // Subtle degree ticks along outer border
    ctx.strokeStyle = 'rgba(78, 56, 36, 0.35)';
    ctx.lineWidth = 1;
    for (let tx = x + 32; tx <= x + width - 32; tx += 32) {
      const tall = ((tx - x) % 128 === 0) ? 7 : 4;
      ctx.beginPath();
      ctx.moveTo(tx, y + 8);
      ctx.lineTo(tx, y + 8 + tall);
      ctx.moveTo(tx, y + height - 8);
      ctx.lineTo(tx, y + height - 8 - tall);
      ctx.stroke();
    }
  }

  _renderCompassRose(ctx, cx, cy) {
    ctx.save();
    ctx.translate(cx, cy);

    // Outer graduated circles
    ctx.strokeStyle = 'rgba(139, 96, 28, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 148, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(139, 96, 28, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, 128, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle tick ring
    for (let i = 0; i < 36; i += 1) {
      const angle = (i / 36) * Math.PI * 2;
      const inner = i % 3 === 0 ? 132 : 140;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * 148, Math.sin(angle) * 148);
      ctx.strokeStyle = i % 9 === 0 ? 'rgba(139, 96, 28, 0.65)' : 'rgba(139, 96, 28, 0.32)';
      ctx.lineWidth = i % 9 === 0 ? 2 : 1;
      ctx.stroke();
    }

    // Eight-point rose star
    const roseRotation = this.state === GAME_STATES.MAIN_MENU
      ? Math.sin(this.elapsedTime * 0.45) * 0.08
      : 0;
    ctx.rotate(roseRotation);

    for (let i = 0; i < 8; i += 1) {
      const isCardinal = i % 2 === 0;
      const outer = isCardinal ? 116 : 74;
      const halfWidth = isCardinal ? 16 : 11;

      ctx.save();
      ctx.rotate((i * Math.PI) / 4);

      // Dark half
      ctx.beginPath();
      ctx.moveTo(0, -outer);
      ctx.lineTo(halfWidth, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = isCardinal ? 'rgba(37, 25, 15, 0.35)' : 'rgba(139, 96, 28, 0.28)';
      ctx.fill();

      // Light/gold half
      ctx.beginPath();
      ctx.moveTo(0, -outer);
      ctx.lineTo(-halfWidth, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = isCardinal ? 'rgba(212, 161, 69, 0.52)' : 'rgba(212, 161, 69, 0.26)';
      ctx.fill();

      ctx.restore();
    }

    // Cardinal labels
    ctx.rotate(-roseRotation);
    ctx.fillStyle = 'rgba(78, 56, 36, 0.72)';
    ctx.font = '700 18px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', 0, -168);
    ctx.fillText('S', 0, 168);
    ctx.fillText('E', 168, 0);
    ctx.fillText('W', -168, 0);

    // Subtle needle tracking pointer during menu for visual life
    if (this.state === GAME_STATES.MAIN_MENU) {
      const needleAngle = this.input.pointer.active
        ? Math.atan2(this.input.pointer.y - cy, this.input.pointer.x - cx)
        : -Math.PI / 2 + Math.sin(this.elapsedTime * 0.7) * 0.28;

      ctx.rotate(needleAngle);
      ctx.beginPath();
      ctx.moveTo(92, 0);
      ctx.lineTo(0, -6);
      ctx.lineTo(0, 6);
      ctx.closePath();
      ctx.fillStyle = 'rgba(217, 78, 31, 0.45)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(-76, 0);
      ctx.lineTo(0, -5);
      ctx.lineTo(0, 5);
      ctx.closePath();
      ctx.fillStyle = 'rgba(13, 37, 56, 0.36)';
      ctx.fill();
    }

    ctx.restore();
  }
}

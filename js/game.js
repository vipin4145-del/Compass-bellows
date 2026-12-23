/**
 * Core game engine and main world scene for Compass Bellows (Phase 2).
 *
 * Preserves Phase 1 architecture (state machine, DPR-aware canvas scaling,
 * clamped-dt animation loop, keyboard & mouse input) while implementing:
 * - Nautical cartographer sea chart with islands, contours & navigation routes
 * - Central animated golden azimuth compass mechanism
 * - Copper manifold pipes connecting the mechanical bellows to linked hearths
 * - Environmental system (ambient temp, expansion/contraction phase, wind, storm)
 * - Mini navigation chart & environmental telemetry plaque
 * - Atmospheric firelight pools and drifting forge embers
 */

import { AssetManager } from './assets.js';
import { AudioManager } from './audio.js';
import { Bellows } from './bellows.js';
import { drawBrassRivet, drawCornerFiligree, EffectsSystem } from './effects.js';
import { InputManager } from './input.js';
import { LevelManager } from './levels.js';
import { Player } from './player.js';
import { SettingsManager } from './settings.js';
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
const STABILITY_GOAL_SECONDS = 8;
const COMPASS_TURN_SPEED = 1.8;
const HELD_PUMP_INTERVAL = 0.55;
const HELD_PUMP_HEAT_SCALE = 0.45;

const COMPASS_POS = Object.freeze({ x: 640, y: 274, radius: 102 });
const BELLOWS_POS = Object.freeze({ x: 640, y: 530 });

const PREVENT_DEFAULT_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);

// Stylized nautical archipelago islands anchored clear of UI plaques & machinery
const ISLANDS = Object.freeze([
  Object.freeze({
    x: 410,
    y: 162,
    rx: 74,
    ry: 34,
    rot: -0.18,
    label: 'SHOAL ISLE',
    peaks: [[-18, -2], [12, -8], [32, 4]],
  }),
  Object.freeze({
    x: 874,
    y: 170,
    rx: 66,
    ry: 30,
    rot: 0.24,
    label: 'BRASS CAY',
    peaks: [[-14, 2], [8, -7]],
  }),
  Object.freeze({
    x: 422,
    y: 604,
    rx: 62,
    ry: 26,
    rot: 0.14,
    label: 'ASH ATOLL',
    peaks: [[-10, 0], [16, -4]],
  }),
  Object.freeze({
    x: 858,
    y: 598,
    rx: 70,
    ry: 28,
    rot: -0.15,
    label: 'COPPER REEF',
    peaks: [[-20, 2], [2, -6], [24, 3]],
  }),
]);

function normalizeAngleDelta(target, current) {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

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
      x: 38,
      y: 66,
      width: LOGICAL_WIDTH - 76,
      height: LOGICAL_HEIGHT - 104,
    };

    this.input = new InputManager();
    this._heldPumpTimer = 0;

    // Animated central azimuth compass state
    this.compass = {
      angle: 0, // Current smoothed heading (radians, 0 = East, -PI/2 = North)
      targetAngle: 0,
      velocity: 0,
      pulseFlash: 0,
      hovered: false,
    };

    // Environmental simulation state prepared for future phases
    this.environment = {
      ambientTemp: 28,
      expansionDuration: 10,
      contractionDuration: 8,
      thermalPhase: 'expansion',
      phaseTimer: 0,
      windIntensity: 0.18,
      windDirection: 0.42,
      declinationStorm: {
        active: false,
        intensity: 0,
        driftAngle: 0,
        label: 'Clear',
      },
    };

    this.assets = new AssetManager();
    this.effects = new EffectsSystem(LOGICAL_WIDTH, LOGICAL_HEIGHT);
    this._chartCache = null;
    this.playTime = 0;
    this.score = 0;
    this.stabilityTime = 0;

    this.audio = new AudioManager();
    this.settings = new SettingsManager();
    this.audio.applySettings(this.settings.get());
    this.levels = new LevelManager();
    this.player = new Player(COMPASS_POS.x + 150, COMPASS_POS.y + 42);
    this.bellows = new Bellows({ x: BELLOWS_POS.x, y: BELLOWS_POS.y });
    this.temperature = new TemperatureSystem({ hearths: this.levels.getCurrentHearths() });
    this._applyLevelEnvironment();
    this._loadingTimer = null;

    this.assets.preloadAll().then(() => {
      this._chartCache = null;
    });

    this.ui = new UI({
      onStartLevel: (levelId) => this.startLevelWithTransition(levelId),
      onOpenLevelSelect: () => this.openLevelSelect(),
      onOpenSubScreen: (name) => this.openSubScreen(name),
      onCloseSubScreen: () => this.closeSubScreen(),
      onConfirmExit: () => this.confirmExit(),
      onLockedLevelClick: () => this.audio.playLockedBump(),
      onToggleMusic: () => this.toggleMusicSetting(),
      onToggleSfx: () => this.toggleSfxSetting(),
      onVolumeChange: (val) => this.setMasterVolume(val),
      onToggleAnimations: () => this.toggleAnimationsSetting(),
      onResetProgress: () => this.resetSavedProgress(),
      onHover: () => this.audio.playUiHover(),
      onClickSfx: () => this.audio.playUiClick(),
      onResume: () => this.resumeGame(),
      onTogglePause: () => this.togglePause(),
      onRestart: () => this.restartLevel(),
      onNextLevel: () => this.advanceLevel(),
      onMainMenu: () => this.returnToMenu(),
      onToggleMute: () => this.toggleMute(),
    });

    this.ui.syncSettings(this.settings.get());
    this.ui.renderLevelSelect(this.levels.getManifest(), this.levels.unlockedLevel);
    this.ui.updateMute(this.audio.isMuted());
    this.ui.syncState(this.state, {
      levelNumber: this.levels.currentLevelNumber,
      totalLevels: this.levels.totalLevels,
      hasNextLevel: this.levels.hasNextLevel(),
      levelName: this.levels.getCurrentLevel().name,
    });
    this.ui.updateEnvironment(this.environment.thermalPhase);
    this.ui.updateTemperature(this.temperature.value);
    this.ui.updateBellows(this.bellows);
    this.ui.updateStability(0, STABILITY_GOAL_SECONDS);

    this._boundLoop = (timestamp) => this._loop(timestamp);
    this._boundResize = () => this.resize();

    this._resizeObserver = null;
    this._attachListeners();
    this.resize();
  }

  _applyLevelEnvironment() {
    const env = this.levels.getCurrentEnvironment();
    this.bellows.configurePressure(this.levels.getCurrentLevel().bellows);
    this.environment = {
      ambientTemp: env.ambientTemp,
      expansionDuration: env.expansionDuration,
      contractionDuration: env.contractionDuration,
      thermalPhase: 'expansion',
      phaseTimer: 0,
      windIntensity: env.windIntensity,
      windDirection: env.windDirection,
      declinationStorm: { ...env.declinationStorm },
    };
    this.temperature.configureHearths(this.levels.getCurrentHearths());
    this._chartCache = null;
  }

  _attachListeners() {
    window.addEventListener('resize', this._boundResize);
    this.input.attach(this.canvas, {
      onKeyDown: (event) => this._handleKeyDown(event),
      onKeyUp: (event) => this._handleKeyUp(event),
      onBlur: () => this._clearInputs(),
      onPointerMove: (event) => this._handlePointerMove(event),
      onPointerDown: (event) => this._handlePointerDown(event),
      onPointerUp: (event) => this._handlePointerUp(event),
      onPointerLeave: () => this._handlePointerLeave(),
    });

    if (typeof ResizeObserver === 'function' && this.canvas.parentElement) {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.canvas.parentElement);
    }
  }

  _detachListeners() {
    window.removeEventListener('resize', this._boundResize);
    this.input.detach();

    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
  }

  _clearInputs() {
    if (this.input.pointer.pointerId !== null &&
      this.canvas.hasPointerCapture?.(this.input.pointer.pointerId)) {
      this.canvas.releasePointerCapture(this.input.pointer.pointerId);
    }
    this.input.clear();
    this._heldPumpTimer = 0;
    this.bellows.setHeld(false);
  }

  _handlePointerLeave() {
    if (!this.input.pointer.down) {
      this.input.pointer.active = false;
    }
    this.bellows.hovered = false;
    this.compass.hovered = false;
    this.input.hoveredHearthId = null;
    this.canvas.style.cursor = 'crosshair';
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
    if (!this.input.pointer.down) {
      this.input.aimMode = 'pointer';
      this.input.selectedHearthId = null;
    }
    this.player.movedByKeys = false;
    this.bellows.hovered = this.bellows.containsPoint(coords.x, coords.y);
    this.compass.hovered = Math.hypot(coords.x - COMPASS_POS.x, coords.y - COMPASS_POS.y) <= COMPASS_POS.radius + 16;
    this.input.hoveredHearthId = this._getHearthAtPoint(coords.x, coords.y)?.id ?? null;
    this.canvas.style.cursor = this.bellows.hovered || this.compass.hovered || this.input.hoveredHearthId
      ? 'pointer'
      : 'crosshair';
  }

  _handlePointerDown(event) {
    if (event.button !== 0 && event.pointerType !== 'touch') {
      return;
    }
    this.audio.unlock();
    const coords = this._toLogicalCoords(event.clientX, event.clientY);
    this.input.pointer.x = coords.x;
    this.input.pointer.y = coords.y;
    this.input.pointer.active = true;
    this.player.movedByKeys = false;
    this.canvas.focus({ preventScroll: true });

    if (this.state !== GAME_STATES.PLAYING) {
      return;
    }

    const hearth = this._getHearthAtPoint(coords.x, coords.y);
    if (hearth) {
      this.input.aimMode = 'hearth';
      this.input.selectedHearthId = hearth.id;
      this.compass.targetAngle = Math.atan2(hearth.y - COMPASS_POS.y, hearth.x - COMPASS_POS.x);
      this.compass.pulseFlash = 0.55;
      return;
    }

    const onCompass = Math.hypot(coords.x - COMPASS_POS.x, coords.y - COMPASS_POS.y) <= COMPASS_POS.radius + 16;
    if (onCompass) {
      this.input.aimMode = 'pointer';
      this.input.selectedHearthId = null;
      return;
    }

    if (this.bellows.containsPoint(coords.x, coords.y)) {
      this.input.pointer.down = true;
      this.input.pointer.pointerId = event.pointerId ?? null;
      this.bellows.setHeld(true);
      this._heldPumpTimer = HELD_PUMP_INTERVAL;
      if (typeof this.canvas.setPointerCapture === 'function' && event.pointerId !== undefined) {
        this.canvas.setPointerCapture(event.pointerId);
      }
      this.triggerBellows();
    }
  }

  _handlePointerUp(event) {
    if (!this.input.pointer.down ||
      (event?.pointerId !== undefined && this.input.pointer.pointerId !== event.pointerId)) {
      return;
    }
    if (event && this.canvas.hasPointerCapture?.(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }
    this.input.pointer.down = false;
    this.input.pointer.pointerId = null;
    this._syncBellowsHeld();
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

    if (code === 'Escape') {
      if (this.state === GAME_STATES.MAIN_MENU && this.ui.activeSubScreen && this.ui.activeSubScreen !== 'loading') {
        this.closeSubScreen();
        return;
      }
    }

    if (code === 'KeyP' || code === 'Escape') {
      if (this.state === GAME_STATES.PLAYING || this.state === GAME_STATES.PAUSED) {
        this.togglePause();
      }
      return;
    }

    if (code === 'KeyR' && [
      GAME_STATES.PLAYING,
      GAME_STATES.PAUSED,
      GAME_STATES.LEVEL_COMPLETED,
      GAME_STATES.GAME_OVER,
    ].includes(this.state)) {
      this.restartLevel();
      return;
    }

    if (code === 'Enter' && this.state === GAME_STATES.MAIN_MENU && !this.ui.activeSubScreen) {
      event.preventDefault();
      this.startLevelWithTransition(1);
      return;
    }

    if (code === 'Enter' && this.state === GAME_STATES.PAUSED) {
      event.preventDefault();
      this.resumeGame();
      return;
    }

    if (code === 'Enter' && this.state === GAME_STATES.GAME_OVER) {
      event.preventDefault();
      this.restartLevel();
      return;
    }

    if (code === 'Enter' && this.state === GAME_STATES.LEVEL_COMPLETED) {
      event.preventDefault();
      if (this.levels.hasNextLevel()) {
        this.advanceLevel();
      } else {
        this.returnToMenu();
      }
      return;
    }

    if (code === 'Space' && this.state === GAME_STATES.PLAYING) {
      this.input.aimMode = this.player.movedByKeys ? 'player' : this.input.aimMode;
      this.input.selectedHearthId = null;
      this._heldPumpTimer = HELD_PUMP_INTERVAL;
      this.bellows.setHeld(true);
      this.triggerBellows();
      return;
    }

    if ((code === 'ArrowLeft' || code === 'ArrowRight') && this.state === GAME_STATES.PLAYING) {
      if (this.input.aimMode !== 'compass') {
        this.compass.targetAngle = this.compass.angle;
      }
      this.input.aimMode = 'compass';
      this.input.selectedHearthId = null;
      this.input.pointer.active = false;
      this.player.movedByKeys = false;
      return;
    }

    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown'].includes(code) &&
      this.state === GAME_STATES.PLAYING) {
      this.input.aimMode = 'player';
      this.input.selectedHearthId = null;
      this.input.pointer.active = false;
    }
  }

  _handleKeyUp(event) {
    this.input.keys.delete(event.code);
    if (event.code === 'Space') {
      this._syncBellowsHeld();
    }
  }

  _syncBellowsHeld() {
    const isHeld = this.input.pointer.down || this.input.keys.has('Space');
    this.bellows.setHeld(isHeld);
    if (!isHeld) {
      this._heldPumpTimer = 0;
    }
  }

  _getHearthAtPoint(x, y) {
    return this.temperature.hearths.find((hearth) =>
      Math.abs(x - hearth.x) <= 80 &&
      y >= hearth.y - 88 &&
      y <= hearth.y + 94
    ) ?? null;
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

    if (nextState === GAME_STATES.LEVEL_COMPLETED) {
      this.levels.unlockNextAfterCurrent();
      this.ui.renderLevelSelect(this.levels.getManifest(), this.levels.unlockedLevel);
    }

    this.ui.syncState(this.state, {
      levelNumber: this.levels.currentLevelNumber,
      totalLevels: this.levels.totalLevels,
      hasNextLevel: this.levels.hasNextLevel(),
      levelName: this.levels.getCurrentLevel().name,
    });
    this.audio.playStateChange();
    return true;
  }

  openSubScreen(name) {
    this.audio.unlock();
    this.audio.playUiClick();
    this.ui.showSubScreen(name);
  }

  openLevelSelect() {
    this.audio.unlock();
    this.audio.playUiClick();
    this.ui.renderLevelSelect(this.levels.getManifest(), this.levels.unlockedLevel);
    this.ui.showSubScreen('level_select');
  }

  closeSubScreen() {
    this.audio.playUiClick();
    this.ui.closeSubScreen();
  }

  confirmExit() {
    this.audio.playUiClick();
    this.ui.showSubScreen('farewell');
  }

  toggleMusicSetting() {
    this.audio.unlock();
    const next = this.settings.update({ musicEnabled: !this.settings.get().musicEnabled });
    this.audio.applySettings(next);
    this.ui.syncSettings(next);
    this.audio.playUiClick();
  }

  toggleSfxSetting() {
    this.audio.unlock();
    const next = this.settings.update({ sfxEnabled: !this.settings.get().sfxEnabled });
    this.audio.applySettings(next);
    this.ui.syncSettings(next);
    if (next.sfxEnabled) {
      this.audio.playUiClick();
    }
  }

  setMasterVolume(volume) {
    this.audio.unlock();
    const next = this.settings.update({ masterVolume: volume });
    this.audio.applySettings(next);
    this.ui.syncSettings(next);
  }

  toggleAnimationsSetting() {
    const next = this.settings.update({ reducedAnimations: !this.settings.get().reducedAnimations });
    this.ui.syncSettings(next);
    this.audio.playUiClick();
  }

  resetSavedProgress() {
    this.levels.resetProgress();
    this.ui.renderLevelSelect(this.levels.getManifest(), this.levels.unlockedLevel);
    this.audio.playUiClick();
  }

  startLevelWithTransition(levelId = 1) {
    if (!this.levels.isUnlocked(levelId)) {
      this.audio.playLockedBump();
      return;
    }
    this.audio.unlock();
    this.audio.playUiClick();

    if (this._loadingTimer !== null) {
      window.clearTimeout(this._loadingTimer);
      this._loadingTimer = null;
    }

    const level = this.levels.setLevel(levelId);
    this.resetSessionEntities();
    this.ui.showLoading(level);

    const delay = this.settings.get().reducedAnimations ? 120 : 650;
    this._loadingTimer = window.setTimeout(() => {
      this._loadingTimer = null;
      this.setState(GAME_STATES.PLAYING);
      this.canvas.focus({ preventScroll: true });
    }, delay);
  }

  resetSessionEntities() {
    this._clearInputs();
    this.input.aimMode = 'player';
    this.input.pointer.active = false;
    this.input.selectedHearthId = null;
    this.input.hoveredHearthId = null;
    this.compass.hovered = false;
    this._applyLevelEnvironment();
    this.player.reset(COMPASS_POS.x + 150, COMPASS_POS.y + 42);
    this.bellows.reset();
    this.temperature.reset();
    this.effects.reset();
    this.compass.pulseFlash = 0;
    this.playTime = 0;
    this.score = 0;
    this.stabilityTime = 0;
    this.ui.updateEnvironment(this.environment.thermalPhase);
    this.ui.updateTemperature(this.temperature.value);
    this.ui.updateBellows(this.bellows);
    this.ui.updateSessionMetrics(this.playTime, this.score);
    this.ui.updateStability(this.stabilityTime, STABILITY_GOAL_SECONDS);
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

  triggerBellows(heatScale = 1) {
    const aimAngle = this._getAimAngle();
    const targeted = this._getTargetedHearth();

    const targets = this.temperature.hearths.map((hearth) => ({
      x: hearth.x,
      y: hearth.y,
      isTargeted: hearth === targeted,
    }));

    if (!this.bellows.pump(this.bellows.x, this.bellows.y, targets)) {
      return false;
    }

    const hit = this.temperature.distributeAirflow(
      this.bellows.heatPerPump * heatScale * Math.max(0.25, this.bellows.airflowOutput),
      COMPASS_POS.x,
      COMPASS_POS.y,
      aimAngle
    );
    if (hit) {
      this.effects.emitForgeSparks(hit.x, hit.y, 8);
    }
    this.compass.pulseFlash = 1;
    this.ui.updateTemperature(this.temperature.value);
    this.audio.playBellowsPulse();
    return true;
  }

  _getTargetedHearth() {
    if (this.input.aimMode === 'hearth') {
      const selected = this.temperature.hearths.find(
        (hearth) => hearth.id === this.input.selectedHearthId
      );
      if (selected) {
        return selected;
      }
    }
    return this.temperature.getTargetedHearth(
      COMPASS_POS.x,
      COMPASS_POS.y,
      this._getAimAngle()
    );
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
    if (this._loadingTimer !== null) {
      window.clearTimeout(this._loadingTimer);
      this._loadingTimer = null;
    }
    this.stop();
    this._detachListeners();
    this.ui.destroy();
  }

  getSnapshot() {
    return {
      state: this.state,
      level: this.levels.currentLevelNumber,
      totalLevels: this.levels.totalLevels,
      levelName: this.levels.getCurrentLevel().name,
      temperature: Math.round(this.temperature.value),
      hearths: this.temperature.hearths.map((h) => ({
        id: h.id,
        label: h.label,
        temp: Math.round(h.temp),
        status: h.getStatus(),
      })),
      environment: {
        ambientTemp: this.environment.ambientTemp,
        phase: this.environment.thermalPhase,
        windIntensity: this.environment.windIntensity,
        stormActive: this.environment.declinationStorm.active,
      },
      compassHeadingDeg: Math.round(((this.compass.angle * 180) / Math.PI + 450) % 360),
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

  _updateEnvironment(dt) {
    const env = this.environment;
    env.phaseTimer += dt;
    const duration = env.thermalPhase === 'expansion'
      ? env.expansionDuration
      : env.contractionDuration;

    if (env.phaseTimer >= duration) {
      env.phaseTimer -= duration;
      env.thermalPhase = env.thermalPhase === 'expansion' ? 'contraction' : 'expansion';
      this.ui.updateEnvironment(env.thermalPhase);
    }
  }

  _getAimAngle() {
    const { input, player } = this;
    if (input.aimMode === 'compass') {
      return this.compass.targetAngle;
    }
    if (input.aimMode === 'hearth') {
      const selectedHearth = this.temperature.hearths.find(
        (hearth) => hearth.id === input.selectedHearthId
      );
      if (selectedHearth) {
        return Math.atan2(
          selectedHearth.y - COMPASS_POS.y,
          selectedHearth.x - COMPASS_POS.x
        );
      }
    }

    const stormDrift = this.environment.declinationStorm.active
      ? Math.sin(this.elapsedTime * 2.1) * this.environment.declinationStorm.driftAngle
      : 0;

    if (player.movedByKeys) {
      return Math.atan2(player.y - COMPASS_POS.y, player.x - COMPASS_POS.x) + stormDrift;
    }

    if (input.pointer.active) {
      const dx = input.pointer.x - COMPASS_POS.x;
      const dy = input.pointer.y - COMPASS_POS.y;
      if (dx * dx + dy * dy > 16) {
        return Math.atan2(dy, dx) + stormDrift;
      }
    }

    return Math.atan2(player.y - COMPASS_POS.y, player.x - COMPASS_POS.x) + stormDrift;
  }

  _updateCompass(dt) {
    const { compass } = this;
    const stormDrift = this.environment.declinationStorm.active
      ? Math.sin(this.elapsedTime * 2.1) * this.environment.declinationStorm.driftAngle
      : 0;

    if (this.state === GAME_STATES.MAIN_MENU) {
      // Gently sway compass on the main menu (calmer when reduced animations enabled)
      const swayRate = this.settings.get().reducedAnimations ? 0.16 : 0.55;
      const swayAmp = this.settings.get().reducedAnimations ? 0.15 : 0.9;
      compass.targetAngle = Math.sin(this.elapsedTime * swayRate) * swayAmp - Math.PI * 0.25 + stormDrift;
    } else if (this.input.aimMode === 'compass') {
      const direction = Number(this.input.keys.has('ArrowRight')) -
        Number(this.input.keys.has('ArrowLeft'));
      compass.targetAngle += direction * COMPASS_TURN_SPEED * dt;
    } else {
      compass.targetAngle = this._getAimAngle();
    }

    // Smooth spring-damped needle rotation
    const diff = normalizeAngleDelta(compass.targetAngle, compass.angle);
    compass.velocity += diff * 42 * dt;
    compass.velocity *= Math.exp(-8.5 * dt);
    compass.angle += compass.velocity * dt;
    compass.pulseFlash = Math.max(0, compass.pulseFlash - dt * 2.6);
  }

  update(dt) {
    this.elapsedTime += dt;
    const motionScale = this.settings.get().reducedAnimations ? 0.22 : 1.0;

    this._updateCompass(dt);
    this.effects.update(dt, this.elapsedTime, this.environment, this.temperature.hearths, motionScale);

    if (this.state === GAME_STATES.MAIN_MENU) {
      this.bellows.update(dt, 'expansion');
      for (const hearth of this.temperature.hearths) {
        hearth.time += dt;
      }
      return;
    }

    if (this.state === GAME_STATES.PLAYING) {
      this.playTime += dt;
      this._updateEnvironment(dt);
      this.player.update(dt, this.input, this.chartBounds);
      const isBellowsHeld = this.input.pointer.down || this.input.keys.has('Space');
      if (isBellowsHeld) {
        this._heldPumpTimer -= dt;
      } else {
        this._heldPumpTimer = 0;
      }
      const targetedHearth = this._getTargetedHearth();
      const airflowTargets = this.temperature.hearths.map((hearth) => ({
        x: hearth.x,
        y: hearth.y,
        isTargeted: hearth === targetedHearth,
      }));
      this.bellows.update(dt, this.environment.thermalPhase, airflowTargets);
      this.ui.updateBellows(this.bellows);
      if (isBellowsHeld && this._heldPumpTimer <= 0 && this.bellows.canPump()) {
        this._heldPumpTimer = HELD_PUMP_INTERVAL;
        this.triggerBellows(HELD_PUMP_HEAT_SCALE);
      }
      if (this.temperature.isOverheated()) {
        this.setState(GAME_STATES.GAME_OVER);
        return;
      }
      this.temperature.update(dt, this.environment);

      if (this.temperature.isColdOut()) {
        this.setState(GAME_STATES.GAME_OVER);
        return;
      }

      const safeCount = this.temperature.getSafeCount();
      if (safeCount === this.temperature.hearths.length) {
        this.stabilityTime += dt;
      } else {
        this.stabilityTime = 0;
      }

      this.ui.updateStability(this.stabilityTime, STABILITY_GOAL_SECONDS);
      if (safeCount > 0) {
        this.score += safeCount * 10 * dt;
      }

      this.ui.updateTemperature(this.temperature.value);
      this.ui.updateSessionMetrics(this.playTime, this.score);

      if (this.stabilityTime >= STABILITY_GOAL_SECONDS) {
        this.setState(GAME_STATES.LEVEL_COMPLETED);
        return;
      }
    }
  }

  render() {
    const { ctx } = this;
    const { dpr, scale, offsetX, offsetY } = this.viewport;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Clear with deep dark navy ocean backdrop
    ctx.fillStyle = '#05121d';
    ctx.fillRect(0, 0, this.viewport.cssWidth, this.viewport.cssHeight);

    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    this._renderOceanAndChart(ctx);
    this.effects.renderWind(ctx, this.environment.windIntensity);
    this._renderCopperConduits(ctx);
    this.bellows.renderPipeAirflow(ctx);

    const targeted = this.state === GAME_STATES.PLAYING
      ? this._getTargetedHearth()
      : null;

    this._renderAzimuthCompass(ctx);
    this.effects.renderSmoke(ctx);
    this.temperature.renderHearths(
      ctx,
      targeted ? targeted.id : null,
      this.input.hoveredHearthId
    );
    this.effects.renderSparks(ctx);
    this.bellows.render(ctx, this.elapsedTime);

    this.effects.renderStormClouds(ctx, this.environment);
    this.effects.renderEmbers(ctx, this.temperature.normalized);
    this._renderCriticalEdgeGlow(ctx);
    this._renderInfoPlaques(ctx, targeted);

    if (this.state !== GAME_STATES.MAIN_MENU) {
      this.player.render(ctx, this.bellows.pressure);
    }

    ctx.restore();
  }

  _ensureChartCache() {
    if (this._chartCache) {
      return this._chartCache;
    }

    const offscreen = document.createElement('canvas');
    offscreen.width = LOGICAL_WIDTH;
    offscreen.height = LOGICAL_HEIGHT;
    const c = offscreen.getContext('2d');
    if (!c) {
      return null;
    }

    const { x, y, width, height } = this.chartBounds;
    const cx = COMPASS_POS.x;
    const cy = COMPASS_POS.y;

    const parchmentGrad = c.createRadialGradient(cx, cy + 70, 90, cx, cy + 70, 740);
    parchmentGrad.addColorStop(0, '#f4e7c6');
    parchmentGrad.addColorStop(0.6, '#e1cb97');
    parchmentGrad.addColorStop(1, '#ba965c');
    c.fillStyle = parchmentGrad;
    c.beginPath();
    c.roundRect(x, y, width, height, 10);
    c.fill();

    c.save();
    c.beginPath();
    c.roundRect(x, y, width, height, 10);
    c.clip();

    // Subtle procedural parchment grain speckles
    for (let i = 0; i < 240; i += 1) {
      const gx = x + ((i * 73) % width);
      const gy = y + ((i * 41 + Math.floor(i / 12) * 19) % height);
      const gr = (i % 3) + 0.6;
      c.fillStyle = i % 2 === 0 ? 'rgba(92, 66, 36, 0.045)' : 'rgba(255, 246, 220, 0.06)';
      c.beginPath();
      c.arc(gx, gy, gr, 0, Math.PI * 2);
      c.fill();
    }

    // Latitude / longitude grid
    c.strokeStyle = 'rgba(78, 56, 36, 0.14)';
    c.lineWidth = 1;
    c.beginPath();
    for (let gx = x + 64; gx < x + width; gx += 64) {
      c.moveTo(gx, y);
      c.lineTo(gx, y + height);
    }
    for (let gy = y + 64; gy < y + height; gy += 64) {
      c.moveTo(x, gy);
      c.lineTo(x + width, gy);
    }
    c.stroke();

    // Radiating rhumb lines
    c.strokeStyle = 'rgba(110, 76, 34, 0.12)';
    c.lineWidth = 1;
    c.beginPath();
    for (let i = 0; i < 16; i += 1) {
      const angle = (i / 16) * Math.PI * 2;
      c.moveTo(cx, cy);
      c.lineTo(cx + Math.cos(angle) * 860, cy + Math.sin(angle) * 860);
    }
    c.stroke();

    // Preloaded SVG compass rose watermark behind central compass
    const roseImg = this.assets.get('compassRose');
    if (roseImg) {
      c.save();
      c.globalAlpha = 0.24;
      c.drawImage(roseImg, cx - 156, cy - 156, 312, 312);
      c.restore();
    }

    // Subtle sea contour tint
    const coastalWash = c.createLinearGradient(0, y, 0, y + height);
    coastalWash.addColorStop(0, 'rgba(30, 82, 106, 0.08)');
    coastalWash.addColorStop(0.5, 'rgba(30, 82, 106, 0)');
    coastalWash.addColorStop(1, 'rgba(30, 82, 106, 0.1)');
    c.fillStyle = coastalWash;
    c.fillRect(x, y, width, height);

    const seaCurrent = this.assets.get('seaCurrent');
    if (seaCurrent) {
      c.save();
      c.globalAlpha = 0.34;
      c.translate(x + 78, y + height - 112);
      c.rotate(-0.12);
      c.drawImage(seaCurrent, -54, -54, 108, 108);
      c.restore();
    }

    this._renderIslands(c);
    this._renderNavigationRoutes(c);

    // Subtle ancient cartographer markings
    c.fillStyle = 'rgba(78, 56, 36, 0.44)';
    c.font = 'italic 600 12px Georgia, serif';
    c.textAlign = 'center';
    c.fillText('MARE IGNIS', 640, 114);
    c.font = '700 9.5px Georgia, serif';
    c.textAlign = 'left';
    c.fillText('LAT 34°N · LON 18°W', x + 28, y + height - 50);

    // Aged parchment edge vignette
    const edgeGrad = c.createRadialGradient(cx, cy + 80, width * 0.32, cx, cy + 80, width * 0.68);
    edgeGrad.addColorStop(0, 'rgba(37, 25, 15, 0)');
    edgeGrad.addColorStop(1, 'rgba(37, 25, 15, 0.32)');
    c.fillStyle = edgeGrad;
    c.fillRect(x, y, width, height);

    this._renderScaleBar(c, x + 26, y + height - 28);
    c.restore();

    // Outer brass chart border + inner ink frame
    c.strokeStyle = '#d4a145';
    c.lineWidth = 3;
    c.beginPath();
    c.roundRect(x, y, width, height, 10);
    c.stroke();

    c.strokeStyle = 'rgba(78, 56, 36, 0.58)';
    c.lineWidth = 1.25;
    c.beginPath();
    c.roundRect(x + 8, y + 8, width - 16, height - 16, 6);
    c.stroke();

    // Ornate corner brass filigree brackets
    drawCornerFiligree(c, x + 2, y + 2, 26, 1, 1);
    drawCornerFiligree(c, x + width - 2, y + 2, 26, -1, 1);
    drawCornerFiligree(c, x + 2, y + height - 2, 26, 1, -1);
    drawCornerFiligree(c, x + width - 2, y + height - 2, 26, -1, -1);

    // Border degree ticks
    c.strokeStyle = 'rgba(78, 56, 36, 0.42)';
    c.lineWidth = 1;
    for (let tx = x + 32; tx <= x + width - 32; tx += 32) {
      const tall = (tx - x) % 128 === 0 ? 7 : 4;
      c.beginPath();
      c.moveTo(tx, y + 8);
      c.lineTo(tx, y + 8 + tall);
      c.moveTo(tx, y + height - 8);
      c.lineTo(tx, y + height - 8 - tall);
      c.stroke();
    }

    this._chartCache = offscreen;
    return offscreen;
  }

  _renderOceanAndChart(ctx) {
    const { x, y, width, height } = this.chartBounds;
    const cx = COMPASS_POS.x;
    const cy = COMPASS_POS.y;
    const waveSpeed = this.settings.get().reducedAnimations ? 0.2 : 0.6;

    const seaGrad = ctx.createRadialGradient(cx, cy, 140, cx, cy, 860);
    seaGrad.addColorStop(0, '#10324c');
    seaGrad.addColorStop(1, '#05121d');
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Animated ocean waves outside chart border
    ctx.strokeStyle = 'rgba(130, 182, 218, 0.1)';
    ctx.lineWidth = 1.1;
    for (let wy = 18; wy < LOGICAL_HEIGHT; wy += 32) {
      ctx.beginPath();
      for (let wx = 0; wx <= LOGICAL_WIDTH; wx += 48) {
        const dy = Math.sin(wx * 0.02 + this.elapsedTime * waveSpeed + wy) * 3.2;
        if (wx === 0) ctx.moveTo(wx, wy + dy);
        else ctx.lineTo(wx, wy + dy);
      }
      ctx.stroke();
    }

    // Moving underwater caustics outside the chart glass
    if (!this.settings.get().reducedAnimations) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 7; i += 1) {
        const bandX = ((this.elapsedTime * (10 + i * 2) + i * 210) % (LOGICAL_WIDTH + 280)) - 140;
        const bandY = 118 + i * 78 + Math.sin(this.elapsedTime * 0.42 + i) * 12;
        ctx.strokeStyle = `rgba(122, 193, 220, ${0.025 + (i % 3) * 0.012})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(bandX - 90, bandY);
        ctx.bezierCurveTo(
          bandX - 30,
          bandY - 18,
          bandX + 30,
          bandY + 18,
          bandX + 90,
          bandY
        );
        ctx.stroke();
      }
      ctx.restore();
    }

    const cache = this._ensureChartCache();
    if (cache) {
      ctx.drawImage(cache, 0, 0);
    }

    // Dynamic atmospheric overlays clipped to chart interior
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 10);
    ctx.clip();

    const glowAlpha = 0.08 + this.temperature.normalized * 0.16;
    const forgeWash = ctx.createRadialGradient(BELLOWS_POS.x, BELLOWS_POS.y, 40, BELLOWS_POS.x, BELLOWS_POS.y, 500);
    forgeWash.addColorStop(0, `rgba(242, 139, 48, ${glowAlpha.toFixed(3)})`);
    forgeWash.addColorStop(1, 'rgba(242, 139, 48, 0)');
    ctx.fillStyle = forgeWash;
    ctx.fillRect(x, y, width, height);

    if (this.environment.declinationStorm.active) {
      const stormAlpha = 0.1 + this.environment.declinationStorm.intensity * 0.12;
      ctx.fillStyle = `rgba(12, 34, 54, ${stormAlpha.toFixed(3)})`;
      ctx.fillRect(x, y, width, height);
    }
    ctx.restore();
  }

  _renderCriticalEdgeGlow(ctx) {
    if (this.state !== GAME_STATES.PLAYING) return;
    const hasCritical = this.temperature.hearths.some((h) => h.getStatus() === 'critical');
    if (!hasCritical) return;

    const pulse = 0.12 + (0.5 + 0.5 * Math.sin(this.elapsedTime * 6)) * 0.14;
    ctx.save();
    const grad = ctx.createRadialGradient(
      LOGICAL_WIDTH * 0.5,
      LOGICAL_HEIGHT * 0.5,
      LOGICAL_WIDTH * 0.34,
      LOGICAL_WIDTH * 0.5,
      LOGICAL_HEIGHT * 0.5,
      LOGICAL_WIDTH * 0.62
    );
    grad.addColorStop(0, 'rgba(217, 78, 31, 0)');
    grad.addColorStop(1, `rgba(217, 62, 24, ${pulse.toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    ctx.restore();
  }

  _renderIslands(ctx) {
    for (const isl of ISLANDS) {
      ctx.save();
      ctx.translate(isl.x, isl.y);
      ctx.rotate(isl.rot);

      // Bathymetry / shallow water contour rings
      ctx.strokeStyle = 'rgba(42, 104, 130, 0.24)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, isl.rx + 18, isl.ry + 13, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(42, 104, 130, 0.36)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.ellipse(0, 0, isl.rx + 9, isl.ry + 7, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Island landmass fill
      ctx.fillStyle = '#c8aa74';
      ctx.strokeStyle = 'rgba(78, 56, 36, 0.56)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-isl.rx, 4);
      ctx.bezierCurveTo(-isl.rx, -isl.ry * 1.1, -isl.rx * 0.2, -isl.ry * 1.2, isl.rx * 0.22, -isl.ry * 0.9);
      ctx.bezierCurveTo(isl.rx * 0.85, -isl.ry * 0.8, isl.rx * 1.1, -isl.ry * 0.1, isl.rx * 0.92, isl.ry * 0.55);
      ctx.bezierCurveTo(isl.rx * 0.5, isl.ry * 1.15, -isl.rx * 0.45, isl.ry * 1.12, -isl.rx * 0.86, isl.ry * 0.56);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Tiny inked cartographic mountain ridges
      ctx.strokeStyle = 'rgba(78, 56, 36, 0.5)';
      ctx.fillStyle = 'rgba(138, 102, 58, 0.35)';
      ctx.lineWidth = 1.2;
      for (const [px, py] of isl.peaks) {
        ctx.beginPath();
        ctx.moveTo(px - 10, py + 7);
        ctx.lineTo(px, py - 8);
        ctx.lineTo(px + 10, py + 7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Italic sepia label
      ctx.rotate(-isl.rot);
      ctx.fillStyle = 'rgba(78, 56, 36, 0.62)';
      ctx.font = 'italic 700 10px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText(isl.label, 0, isl.ry + 24);

      ctx.restore();
    }
  }

  _renderNavigationRoutes(ctx) {
    ctx.save();
    ctx.strokeStyle = 'rgba(130, 56, 26, 0.34)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([7, 7]);

    const routes = [
      [[235, 340], [340, 220], [410, 162]],
      [[410, 162], [640, 138], [874, 170]],
      [[874, 170], [978, 250], [1045, 340]],
      [[235, 500], [326, 564], [422, 604]],
      [[1045, 500], [954, 562], [858, 598]],
    ];

    for (const [p0, ctrl, p1] of routes) {
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.quadraticCurveTo(ctrl[0], ctrl[1], p1[0], p1[1]);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Small route waypoint markers (uses SVG nav-marker when loaded)
    const markerImg = this.assets.get('navMarker');
    for (const isl of ISLANDS) {
      if (markerImg) {
        ctx.drawImage(markerImg, isl.x - 9, isl.y - 9, 18, 18);
      } else {
        ctx.fillStyle = '#9b3c1b';
        ctx.beginPath();
        ctx.arc(isl.x, isl.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  _renderScaleBar(ctx, x, y) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 38, 22, 0.72)';
    ctx.fillStyle = 'rgba(56, 38, 22, 0.78)';
    ctx.lineWidth = 1.5;

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 120, y);
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x, y + 5);
    ctx.moveTo(x + 60, y - 4);
    ctx.lineTo(x + 60, y + 4);
    ctx.moveTo(x + 120, y - 5);
    ctx.lineTo(x + 120, y + 5);
    ctx.stroke();

    ctx.font = '700 10px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText('0', x - 2, y - 9);
    ctx.textAlign = 'center';
    ctx.fillText('5', x + 60, y - 9);
    ctx.textAlign = 'right';
    ctx.fillText('10 NM', x + 132, y - 9);
    ctx.restore();
  }

  _renderCopperConduits(ctx) {
    ctx.save();
    for (const hearth of this.temperature.hearths) {
      const startX = this.bellows.x + (hearth.x < this.bellows.x ? -82 : 82);
      const startY = this.bellows.y - 6;
      const endX = hearth.x + (hearth.x < this.bellows.x ? 46 : -46);
      const endY = hearth.y + 18;
      const midX = (startX + endX) * 0.5;
      const ctrlY = Math.max(startY, endY) + 34;

      // Cast shadow under pipe
      ctx.beginPath();
      ctx.moveTo(startX, startY + 5);
      ctx.quadraticCurveTo(midX, ctrlY + 5, endX, endY + 5);
      ctx.strokeStyle = 'rgba(20, 12, 6, 0.25)';
      ctx.lineWidth = 18;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Dark bronze casing
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.quadraticCurveTo(midX, ctrlY, endX, endY);
      ctx.strokeStyle = '#3d220f';
      ctx.lineWidth = 18;
      ctx.stroke();

      // Copper main body
      ctx.strokeStyle = '#b97338';
      ctx.lineWidth = 13;
      ctx.stroke();

      // Specular highlight along top of copper pipe
      ctx.strokeStyle = 'rgba(245, 209, 120, 0.48)';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Riveted flange collar at midpoint
      const px = 0.25 * startX + 0.5 * midX + 0.25 * endX;
      const py = 0.25 * startY + 0.5 * ctrlY + 0.25 * endY;
      ctx.fillStyle = '#d4a145';
      ctx.strokeStyle = '#3d220f';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderAzimuthCompass(ctx) {
    const { x, y, radius } = COMPASS_POS;
    const { angle, pulseFlash } = this.compass;

    ctx.save();
    ctx.translate(x, y);

    // Subtle ground shadow
    ctx.beginPath();
    ctx.arc(0, 6, radius + 12, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(20, 12, 6, 0.34)';
    ctx.fill();

    // Feedback flash ring on bellows interaction
    if (pulseFlash > 0.01) {
      ctx.beginPath();
      ctx.arc(0, 0, radius + 14 + (1 - pulseFlash) * 26, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 198, 92, ${(pulseFlash * 0.65).toFixed(3)})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    if (this.compass.hovered) {
      ctx.beginPath();
      ctx.arc(0, 0, radius + 16, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(124, 196, 232, 0.76)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Outer metallic golden bezel
    const bezelGrad = ctx.createLinearGradient(-radius, -radius, radius, radius);
    bezelGrad.addColorStop(0, '#f5d178');
    bezelGrad.addColorStop(0.35, '#a87222');
    bezelGrad.addColorStop(0.7, '#e2b150');
    bezelGrad.addColorStop(1, '#6b4512');
    ctx.fillStyle = bezelGrad;
    ctx.strokeStyle = '#3b240b';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, radius + 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Deep navy compass dial face
    const dialGrad = ctx.createRadialGradient(0, -14, 10, 0, 0, radius);
    dialGrad.addColorStop(0, '#174060');
    dialGrad.addColorStop(0.7, '#0b2236');
    dialGrad.addColorStop(1, '#061421');
    ctx.fillStyle = dialGrad;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();

    // Inner gold degree ring
    ctx.strokeStyle = 'rgba(245, 209, 120, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, radius - 14, 0, Math.PI * 2);
    ctx.stroke();

    // Brass calibration ring with a slow mechanical sweep
    ctx.save();
    ctx.rotate(this.elapsedTime * (this.settings.get().reducedAnimations ? 0 : 0.035));
    ctx.setLineDash([2, 8]);
    ctx.strokeStyle = 'rgba(245, 209, 120, 0.34)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, radius - 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (radius - 24), Math.sin(a) * (radius - 24));
      ctx.lineTo(Math.cos(a) * (radius - 19), Math.sin(a) * (radius - 19));
      ctx.strokeStyle = i % 3 === 0 ? '#f5d178' : 'rgba(212, 161, 69, 0.55)';
      ctx.lineWidth = i % 3 === 0 ? 2 : 1;
      ctx.stroke();
    }
    ctx.restore();

    // 72 degree ticks around bezel
    for (let i = 0; i < 72; i += 1) {
      const a = (i / 72) * Math.PI * 2;
      const isMajor = i % 18 === 0;
      const isMid = i % 9 === 0;
      const inner = isMajor ? radius - 18 : isMid ? radius - 13 : radius - 8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
      ctx.lineTo(Math.cos(a) * (radius - 2), Math.sin(a) * (radius - 2));
      ctx.strokeStyle = isMajor ? '#f5d178' : isMid ? '#d4a145' : 'rgba(212, 161, 69, 0.45)';
      ctx.lineWidth = isMajor ? 2.4 : isMid ? 1.6 : 1;
      ctx.stroke();
    }

    // Subtle 8-point brass star inside dial
    for (let i = 0; i < 8; i += 1) {
      const isCardinal = i % 2 === 0;
      const len = isCardinal ? 62 : 40;
      const halfW = isCardinal ? 9 : 6;
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(halfW, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = isCardinal ? 'rgba(212, 161, 69, 0.28)' : 'rgba(212, 161, 69, 0.14)';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(-halfW, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = isCardinal ? 'rgba(245, 209, 120, 0.42)' : 'rgba(245, 209, 120, 0.2)';
      ctx.fill();
      ctx.restore();
    }

    // Cardinal direction markings (N, E, S, W)
    ctx.fillStyle = '#f5d178';
    ctx.font = '700 18px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', 0, -radius + 31);
    ctx.fillText('S', 0, radius - 31);
    ctx.fillText('E', radius - 31, 0);
    ctx.fillText('W', -radius + 31, 0);

    // Rotating golden azimuth needle
    ctx.save();
    ctx.rotate(angle);

    // Needle drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.moveTo(radius - 16, 4);
    ctx.lineTo(-10, -7);
    ctx.lineTo(-(radius - 28), 4);
    ctx.lineTo(-10, 12);
    ctx.closePath();
    ctx.fill();

    // Forward forge-orange & gold pointer half
    ctx.beginPath();
    ctx.moveTo(radius - 16, 0);
    ctx.lineTo(-4, -10);
    ctx.lineTo(6, 0);
    ctx.closePath();
    ctx.fillStyle = pulseFlash > 0.2 ? '#ffbf59' : '#f28b30';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(radius - 16, 0);
    ctx.lineTo(-4, 10);
    ctx.lineTo(6, 0);
    ctx.closePath();
    ctx.fillStyle = '#d95e1e';
    ctx.fill();

    // Rear polished brass tail
    ctx.beginPath();
    ctx.moveTo(-(radius - 28), 0);
    ctx.lineTo(-4, -8);
    ctx.lineTo(6, 0);
    ctx.closePath();
    ctx.fillStyle = '#efe0bd';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(-(radius - 28), 0);
    ctx.lineTo(-4, 8);
    ctx.lineTo(6, 0);
    ctx.closePath();
    ctx.fillStyle = '#bfa069';
    ctx.fill();

    ctx.restore();

    // Center brass cap / jewel pivot
    const capGrad = ctx.createRadialGradient(-3, -3, 1, 0, 0, 13);
    capGrad.addColorStop(0, '#fff2c2');
    capGrad.addColorStop(0.55, '#d4a145');
    capGrad.addColorStop(1, '#6b4512');
    ctx.fillStyle = capGrad;
    ctx.strokeStyle = '#331c0b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Decorative rivets on outer bezel
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      drawBrassRivet(ctx, Math.cos(a) * (radius + 5), Math.sin(a) * (radius + 5), 2.3);
    }

    // Subtle domed glass specular sheen
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, radius - 2, 0, Math.PI * 2);
    ctx.clip();
    const lensGrad = ctx.createLinearGradient(-radius, -radius, radius * 0.4, radius * 0.4);
    lensGrad.addColorStop(0, 'rgba(255, 248, 224, 0.16)');
    lensGrad.addColorStop(0.45, 'rgba(255, 248, 224, 0.03)');
    lensGrad.addColorStop(0.46, 'rgba(255, 248, 224, 0)');
    ctx.fillStyle = lensGrad;
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
    ctx.restore();

    // Small live bearing readout chip directly below bezel
    const headingDeg = Math.round(((angle * 180) / Math.PI + 450) % 360)
      .toString()
      .padStart(3, '0');
    ctx.fillStyle = 'rgba(9, 24, 38, 0.9)';
    ctx.strokeStyle = 'rgba(212, 161, 69, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-44, radius + 16, 88, 22, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f5d178';
    ctx.font = '700 11px "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.fillText(`HDG ${headingDeg}°`, 0, radius + 27);

    ctx.restore();
  }

  _renderInfoPlaques(ctx, targeted) {
    // 1. Top-Left: Environmental Telemetry Plaque
    this._renderEnvironmentPlaque(ctx, 62, 88, 226, 112);

    // 2. Top-Right: Mini Navigation Chart Inset
    this._renderMiniMap(ctx, 992, 88, 226, 112);

    // 3. Bottom-Right status readout pill (linked hearths summary)
    const safeCount = this.temperature.getSafeCount();
    const totalCount = this.temperature.hearths.length;
    ctx.save();
    ctx.fillStyle = 'rgba(9, 24, 38, 0.86)';
    ctx.strokeStyle = 'rgba(212, 161, 69, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(994, 636, 222, 28, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f6ecd3';
    ctx.font = '700 11px "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const targetText = targeted ? `AIM: ${targeted.label.toUpperCase()} · ` : '';
    ctx.fillText(`${targetText}${safeCount}/${totalCount} SAFE`, 1105, 650);
    ctx.restore();
  }

  _renderEnvironmentPlaque(ctx, x, y, w, h) {
    const env = this.environment;
    const isExp = env.thermalPhase === 'expansion';
    const dur = isExp ? env.expansionDuration : env.contractionDuration;
    const progress = Math.min(1, env.phaseTimer / Math.max(1, dur));
    const windKnots = Math.round(env.windIntensity * 30);

    ctx.save();
    ctx.fillStyle = 'rgba(9, 24, 38, 0.88)';
    ctx.strokeStyle = 'rgba(212, 161, 69, 0.68)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f5d178';
    ctx.font = '700 10.5px "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('ENVIRONMENT LOG', x + 14, y + 20);

    ctx.font = '600 11.5px "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.fillStyle = '#d8ccb0';
    ctx.fillText(`Ambient`, x + 14, y + 42);
    ctx.fillText(`Wind`, x + 14, y + 62);
    ctx.fillText(`Declination`, x + 14, y + 82);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f6ecd3';
    ctx.fillText(`${env.ambientTemp}°C`, x + w - 14, y + 42);
    ctx.fillText(`${windKnots} kt`, x + w - 14, y + 62);
    ctx.fillStyle = env.declinationStorm.active ? '#ff8b4a' : '#7de2a3';
    ctx.fillText(env.declinationStorm.label, x + w - 14, y + 82);

    // Thermal phase bar
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.roundRect(x + 14, y + 93, w - 28, 7, 4);
    ctx.fill();

    ctx.fillStyle = isExp ? '#f29f30' : '#5eaad9';
    ctx.beginPath();
    ctx.roundRect(x + 14, y + 93, Math.max(6, (w - 28) * progress), 7, 4);
    ctx.fill();

    ctx.restore();
  }

  _renderMiniMap(ctx, x, y, w, h) {
    ctx.save();
    ctx.fillStyle = 'rgba(9, 24, 38, 0.9)';
    ctx.strokeStyle = 'rgba(212, 161, 69, 0.68)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();

    // Inner ocean inset
    const ix = x + 10;
    const iy = y + 26;
    const iw = w - 20;
    const ih = h - 36;
    ctx.fillStyle = '#0d2b44';
    ctx.beginPath();
    ctx.roundRect(ix, iy, iw, ih, 4);
    ctx.fill();

    ctx.fillStyle = '#f5d178';
    ctx.font = '700 10px "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('NAVIGATION CHART', x + 12, y + 17);

    // Map coordinates helper
    const sx = (lx) => ix + (lx / LOGICAL_WIDTH) * iw;
    const sy = (ly) => iy + (ly / LOGICAL_HEIGHT) * ih;

    // Mini island silhouettes
    ctx.fillStyle = 'rgba(212, 184, 128, 0.65)';
    for (const isl of ISLANDS) {
      ctx.beginPath();
      ctx.ellipse(sx(isl.x), sy(isl.y), 9, 4.5, isl.rot, 0, Math.PI * 2);
      ctx.fill();
    }

    // Mini dashed route connecting hearths through center
    ctx.strokeStyle = 'rgba(245, 209, 120, 0.45)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (const h of this.temperature.hearths) {
      ctx.beginPath();
      ctx.moveTo(sx(COMPASS_POS.x), sy(COMPASS_POS.y));
      ctx.lineTo(sx(h.x), sy(h.y));
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Hearth status blips
    for (const h of this.temperature.hearths) {
      const st = h.getStatus();
      ctx.fillStyle = st === 'critical' ? '#ff4f2e' : st === 'safe' ? '#58c98b' : '#f2a93b';
      ctx.beginPath();
      ctx.arc(sx(h.x), sy(h.y), 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Live heading vector from central compass marker
    const cx = sx(COMPASS_POS.x);
    const cy = sy(COMPASS_POS.y);
    ctx.strokeStyle = '#ff9c2a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(this.compass.angle) * 18, cy + Math.sin(this.compass.angle) * 18);
    ctx.stroke();

    ctx.fillStyle = '#f5d178';
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}

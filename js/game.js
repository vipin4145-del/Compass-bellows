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

import { AudioManager } from './audio.js';
import { Bellows } from './bellows.js';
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

    this.input = {
      keys: new Set(),
      pointer: {
        x: COMPASS_POS.x,
        y: COMPASS_POS.y,
        down: false,
        active: false,
      },
    };

    // Animated central azimuth compass state
    this.compass = {
      angle: 0, // Current smoothed heading (radians, 0 = East, -PI/2 = North)
      targetAngle: 0,
      velocity: 0,
      pulseFlash: 0,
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

    this.embers = this._createEmbers(26);

    this.audio = new AudioManager();
    this.settings = new SettingsManager();
    this.audio.applySettings(this.settings.get());
    this.levels = new LevelManager();
    this.player = new Player(COMPASS_POS.x + 150, COMPASS_POS.y + 42);
    this.bellows = new Bellows({ x: BELLOWS_POS.x, y: BELLOWS_POS.y });
    this.temperature = new TemperatureSystem({ hearths: this.levels.getCurrentHearths() });
    this._applyLevelEnvironment();
    this._loadingTimer = null;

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
      this.bellows.hovered = false;
    };

    this._resizeObserver = null;
    this._attachListeners();
    this.resize();
  }

  _createEmbers(count) {
    const list = [];
    for (let i = 0; i < count; i += 1) {
      list.push({
        x: Math.random() * LOGICAL_WIDTH,
        y: Math.random() * LOGICAL_HEIGHT,
        size: 1.2 + Math.random() * 2.2,
        speedY: 14 + Math.random() * 24,
        driftPhase: Math.random() * Math.PI * 2,
        alpha: 0.2 + Math.random() * 0.5,
      });
    }
    return list;
  }

  _applyLevelEnvironment() {
    const env = this.levels.getCurrentEnvironment();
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
    this.player.movedByKeys = false;
    this.bellows.hovered = this.bellows.containsPoint(coords.x, coords.y);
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
    this.player.movedByKeys = false;
    this.bellows.hovered = this.bellows.containsPoint(coords.x, coords.y);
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

    if (code === 'Enter' && this.state === GAME_STATES.MAIN_MENU && !this.ui.activeSubScreen) {
      this.startLevelWithTransition(1);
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
    this._applyLevelEnvironment();
    this.player.reset(COMPASS_POS.x + 150, COMPASS_POS.y + 42);
    this.bellows.reset();
    this.temperature.reset();
    this.compass.pulseFlash = 0;
    this.ui.updateEnvironment(this.environment.thermalPhase);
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
    const targeted = this.temperature.getTargetedHearth(
      COMPASS_POS.x,
      COMPASS_POS.y,
      this.compass.angle
    );

    const targets = this.temperature.hearths.map((hearth) => ({
      x: hearth.x,
      y: hearth.y,
      isTargeted: hearth === targeted,
    }));

    if (!this.bellows.pump(this.bellows.x, this.bellows.y, targets)) {
      return false;
    }

    this.temperature.distributeAirflow(
      this.bellows.heatPerPump,
      COMPASS_POS.x,
      COMPASS_POS.y,
      this.compass.angle
    );
    this.compass.pulseFlash = 1;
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

  _updateCompass(dt) {
    const { compass, input, player } = this;
    const stormDrift = this.environment.declinationStorm.active
      ? Math.sin(this.elapsedTime * 2.1) * this.environment.declinationStorm.driftAngle
      : 0;

    if (this.state === GAME_STATES.MAIN_MENU) {
      // Gently sway compass on the main menu (calmer when reduced animations enabled)
      const swayRate = this.settings.get().reducedAnimations ? 0.16 : 0.55;
      const swayAmp = this.settings.get().reducedAnimations ? 0.15 : 0.9;
      compass.targetAngle = Math.sin(this.elapsedTime * swayRate) * swayAmp - Math.PI * 0.25 + stormDrift;
    } else if (player.movedByKeys) {
      compass.targetAngle = Math.atan2(player.y - COMPASS_POS.y, player.x - COMPASS_POS.x) + stormDrift;
    } else if (input.pointer.active) {
      const dx = input.pointer.x - COMPASS_POS.x;
      const dy = input.pointer.y - COMPASS_POS.y;
      if (dx * dx + dy * dy > 16) {
        compass.targetAngle = Math.atan2(dy, dx) + stormDrift;
      }
    } else {
      compass.targetAngle = Math.atan2(player.y - COMPASS_POS.y, player.x - COMPASS_POS.x) + stormDrift;
    }

    // Smooth spring-damped needle rotation
    const diff = normalizeAngleDelta(compass.targetAngle, compass.angle);
    compass.velocity += diff * 42 * dt;
    compass.velocity *= Math.exp(-8.5 * dt);
    compass.angle += compass.velocity * dt;
    compass.pulseFlash = Math.max(0, compass.pulseFlash - dt * 2.6);
  }

  _updateEmbers(dt) {
    const motionScale = this.settings.get().reducedAnimations ? 0.22 : 1.0;
    const windPush = Math.cos(this.environment.windDirection) * this.environment.windIntensity * 45;
    for (const e of this.embers) {
      e.y -= e.speedY * motionScale * dt;
      e.x += (Math.sin(this.elapsedTime * 2 + e.driftPhase) * 14 + windPush) * motionScale * dt;
      if (e.y < 60) {
        e.y = LOGICAL_HEIGHT - 36;
        e.x = 80 + Math.random() * (LOGICAL_WIDTH - 160);
      }
      if (e.x < 40) e.x = LOGICAL_WIDTH - 40;
      if (e.x > LOGICAL_WIDTH - 40) e.x = 40;
    }
  }

  update(dt) {
    this.elapsedTime += dt;
    this._updateCompass(dt);
    this._updateEmbers(dt);

    if (this.state === GAME_STATES.MAIN_MENU) {
      // Keep the background forge flames & bellows breathing gently on the menu
      this.bellows.update(dt, 'expansion');
      for (const hearth of this.temperature.hearths) {
        hearth.time += dt;
      }
      return;
    }

    if (this.state === GAME_STATES.PLAYING) {
      this._updateEnvironment(dt);
      this.player.update(dt, this.input, this.chartBounds);
      this.bellows.update(dt, this.environment.thermalPhase);
      this.temperature.update(dt, this.environment);
      this.ui.updateTemperature(this.temperature.value);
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
    this._renderCopperConduits(ctx);
    this.bellows.renderPipeAirflow(ctx);

    const targeted = this.state === GAME_STATES.PLAYING
      ? this.temperature.getTargetedHearth(COMPASS_POS.x, COMPASS_POS.y, this.compass.angle)
      : null;

    this._renderAzimuthCompass(ctx);
    this.temperature.renderHearths(ctx, targeted ? targeted.id : null);
    this.bellows.render(ctx, this.elapsedTime);

    this._renderEmbers(ctx);
    this._renderInfoPlaques(ctx, targeted);

    if (this.state !== GAME_STATES.MAIN_MENU) {
      this.player.render(ctx, this.bellows.pressure);
    }

    ctx.restore();
  }

  _renderOceanAndChart(ctx) {
    const { x, y, width, height } = this.chartBounds;
    const cx = COMPASS_POS.x;
    const cy = COMPASS_POS.y;

    // Deep navy ocean frame with subtle radial depth
    const seaGrad = ctx.createRadialGradient(cx, cy, 140, cx, cy, 860);
    seaGrad.addColorStop(0, '#10324c');
    seaGrad.addColorStop(1, '#05121d');
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Subtle ocean wave arcs outside chart border
    ctx.strokeStyle = 'rgba(130, 182, 218, 0.08)';
    ctx.lineWidth = 1;
    for (let wy = 24; wy < LOGICAL_HEIGHT; wy += 36) {
      ctx.beginPath();
      for (let wx = 0; wx <= LOGICAL_WIDTH; wx += 48) {
        const dy = Math.sin(wx * 0.02 + this.elapsedTime * 0.6 + wy) * 3;
        if (wx === 0) ctx.moveTo(wx, wy + dy);
        else ctx.lineTo(wx, wy + dy);
      }
      ctx.stroke();
    }

    // Antique parchment nautical chart surface
    const parchmentGrad = ctx.createRadialGradient(cx, cy + 70, 90, cx, cy + 70, 740);
    parchmentGrad.addColorStop(0, '#f3e5c3');
    parchmentGrad.addColorStop(0.62, '#e1cb97');
    parchmentGrad.addColorStop(1, '#bc985e');
    ctx.fillStyle = parchmentGrad;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 10);
    ctx.fill();

    // Clipped interior cartography
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 10);
    ctx.clip();

    // Latitude / longitude grid
    ctx.strokeStyle = 'rgba(78, 56, 36, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = x + 64; gx < x + width; gx += 64) {
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + height);
    }
    for (let gy = y + 64; gy < y + height; gy += 64) {
      ctx.moveTo(x, gy);
      ctx.lineTo(x + width, gy);
    }
    ctx.stroke();

    // Radiating rhumb lines from the central compass
    ctx.strokeStyle = 'rgba(110, 76, 34, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 16; i += 1) {
      const angle = (i / 16) * Math.PI * 2;
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * 860, cy + Math.sin(angle) * 860);
    }
    ctx.stroke();

    // Subtle sea contour tint around lower edges
    const coastalWash = ctx.createLinearGradient(0, y, 0, y + height);
    coastalWash.addColorStop(0, 'rgba(30, 82, 106, 0.08)');
    coastalWash.addColorStop(0.5, 'rgba(30, 82, 106, 0)');
    coastalWash.addColorStop(1, 'rgba(30, 82, 106, 0.09)');
    ctx.fillStyle = coastalWash;
    ctx.fillRect(x, y, width, height);

    // Islands and coastal bathymetry contours
    this._renderIslands(ctx);

    // Dashed navigation routes connecting islands and forge stations
    this._renderNavigationRoutes(ctx);

    // Warm atmospheric forge glow anchored near the bellows & hearths
    const glowAlpha = 0.09 + this.temperature.normalized * 0.15;
    const forgeWash = ctx.createRadialGradient(BELLOWS_POS.x, BELLOWS_POS.y, 40, BELLOWS_POS.x, BELLOWS_POS.y, 500);
    forgeWash.addColorStop(0, `rgba(242, 139, 48, ${glowAlpha.toFixed(3)})`);
    forgeWash.addColorStop(1, 'rgba(242, 139, 48, 0)');
    ctx.fillStyle = forgeWash;
    ctx.fillRect(x, y, width, height);

    // Subtle storm cloud vignette when declination storm active
    if (this.environment.declinationStorm.active) {
      const stormAlpha = 0.1 + this.environment.declinationStorm.intensity * 0.12;
      ctx.fillStyle = `rgba(12, 34, 54, ${stormAlpha.toFixed(3)})`;
      ctx.fillRect(x, y, width, height);
    }

    // Aged parchment edge vignette
    const edgeGrad = ctx.createRadialGradient(cx, cy + 80, width * 0.32, cx, cy + 80, width * 0.68);
    edgeGrad.addColorStop(0, 'rgba(37, 25, 15, 0)');
    edgeGrad.addColorStop(1, 'rgba(37, 25, 15, 0.32)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(x, y, width, height);

    // Compass rose watermark halo beneath central mechanism
    ctx.strokeStyle = 'rgba(139, 96, 28, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 146, 0, Math.PI * 2);
    ctx.stroke();

    // Scale bar in bottom-left of chart
    this._renderScaleBar(ctx, x + 26, y + height - 28);

    ctx.restore();

    // Outer brass chart border + inner hairline ink frame
    ctx.strokeStyle = '#d4a145';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 10);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(78, 56, 36, 0.58)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.roundRect(x + 8, y + 8, width - 16, height - 16, 6);
    ctx.stroke();

    // Brass chart degree ticks along top & bottom borders
    ctx.strokeStyle = 'rgba(78, 56, 36, 0.42)';
    ctx.lineWidth = 1;
    for (let tx = x + 32; tx <= x + width - 32; tx += 32) {
      const tall = (tx - x) % 128 === 0 ? 7 : 4;
      ctx.beginPath();
      ctx.moveTo(tx, y + 8);
      ctx.lineTo(tx, y + 8 + tall);
      ctx.moveTo(tx, y + height - 8);
      ctx.lineTo(tx, y + height - 8 - tall);
      ctx.stroke();
    }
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

    // Small route waypoint markers
    for (const isl of ISLANDS) {
      ctx.fillStyle = '#9b3c1b';
      ctx.beginPath();
      ctx.arc(isl.x, isl.y, 3, 0, Math.PI * 2);
      ctx.fill();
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
      ctx.fillStyle = '#fff0c2';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * (radius + 5), Math.sin(a) * (radius + 5), 2, 0, Math.PI * 2);
      ctx.fill();
    }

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

  _renderEmbers(ctx) {
    const heatScale = 0.4 + this.temperature.normalized * 0.8;
    ctx.save();
    for (const e of this.embers) {
      ctx.fillStyle = `rgba(255, 186, 86, ${(e.alpha * heatScale * 0.72).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

/**
 * UI controller for overlay screens, HUD readouts, button bindings, and error banner.
 */

const STATE_LABELS = Object.freeze({
  main_menu: 'Main Menu',
  playing: 'Playing',
  paused: 'Paused',
  level_completed: 'Completed',
  game_over: 'Game Over',
});

function requireElement(id) {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing required DOM element: #${id}`);
  }
  return element;
}

export class UI {
  constructor(handlers = {}) {
    this.handlers = handlers;

    this.elements = {
      hud: requireElement('hud'),
      hudLevel: requireElement('hud-level'),
      hudChartName: requireElement('hud-chart-name'),
      hudState: requireElement('hud-state'),
      hudPhase: requireElement('hud-phase'),
      hudTemp: requireElement('hud-temp'),
      hudTempBar: requireElement('hud-temp-bar'),
      hudTempBarWrap: requireElement('hud-temp-bar-wrap'),

      screenMainMenu: requireElement('screen-main-menu'),
      screenPaused: requireElement('screen-paused'),
      screenLevelCompleted: requireElement('screen-level-completed'),
      screenGameOver: requireElement('screen-game-over'),

      levelCompleteText: requireElement('level-complete-text'),
      btnNextLevel: requireElement('btn-next-level'),
      muteLabel: requireElement('mute-label'),
      btnMute: requireElement('btn-mute'),
      btnMenuMute: requireElement('btn-menu-mute'),

      errorBanner: requireElement('error-banner'),
      errorMessage: requireElement('error-message'),
    };

    this._listeners = [];
    this._bindControls();
  }

  _on(elementId, eventName, handler) {
    const element = requireElement(elementId);
    element.addEventListener(eventName, handler);
    this._listeners.push({ element, eventName, handler });
  }

  _bindControls() {
    this._on('btn-play', 'click', () => this.handlers.onStart?.());
    this._on('btn-menu-mute', 'click', () => this.handlers.onToggleMute?.());
    this._on('btn-mute', 'click', () => this.handlers.onToggleMute?.());
    this._on('btn-pause', 'click', () => this.handlers.onTogglePause?.());
    this._on('btn-resume', 'click', () => this.handlers.onResume?.());
    this._on('btn-pause-restart', 'click', () => this.handlers.onRestart?.());
    this._on('btn-pause-menu', 'click', () => this.handlers.onMainMenu?.());
    this._on('btn-next-level', 'click', () => this.handlers.onNextLevel?.());
    this._on('btn-complete-replay', 'click', () => this.handlers.onRestart?.());
    this._on('btn-complete-menu', 'click', () => this.handlers.onMainMenu?.());
    this._on('btn-retry', 'click', () => this.handlers.onRestart?.());
    this._on('btn-gameover-menu', 'click', () => this.handlers.onMainMenu?.());
  }

  syncState(state, { levelNumber = 1, totalLevels = 4, hasNextLevel = true, levelName = '' } = {}) {
    const {
      hud,
      hudState,
      screenMainMenu,
      screenPaused,
      screenLevelCompleted,
      screenGameOver,
      levelCompleteText,
      btnNextLevel,
    } = this.elements;

    screenMainMenu.hidden = state !== 'main_menu';
    screenPaused.hidden = state !== 'paused';
    screenLevelCompleted.hidden = state !== 'level_completed';
    screenGameOver.hidden = state !== 'game_over';

    hud.hidden = state === 'main_menu';
    hudState.textContent = STATE_LABELS[state] ?? state;

    if (state === 'level_completed') {
      levelCompleteText.textContent = hasNextLevel
        ? `Chart ${levelNumber} of ${totalLevels} recorded. Ready for the next leg.`
        : `All ${totalLevels} charts recorded. Well navigated.`;
      btnNextLevel.hidden = !hasNextLevel;
    }

    this.updateLevel(levelNumber, totalLevels, levelName);
  }

  updateLevel(levelNumber, totalLevels, levelName = '') {
    this.elements.hudLevel.textContent = `${levelNumber} / ${totalLevels}`;
    if (levelName) {
      const shortName = levelName.includes(':') ? levelName.split(':')[1].trim() : levelName;
      this.elements.hudChartName.textContent = shortName;
    }
  }

  updateEnvironment(phase = 'expansion') {
    const isExpansion = phase === 'expansion';
    this.elements.hudPhase.textContent = isExpansion ? 'Expansion' : 'Contraction';
    this.elements.hudPhase.classList.toggle('is-contraction', !isExpansion);
  }

  updateTemperature(percentValue) {
    const clamped = Math.max(0, Math.min(100, Math.round(percentValue)));
    this.elements.hudTemp.textContent = `${clamped}°`;
    this.elements.hudTempBar.style.width = `${clamped}%`;
    this.elements.hudTempBarWrap.setAttribute('aria-valuenow', String(clamped));
  }

  updateMute(isMuted) {
    this.elements.muteLabel.textContent = isMuted ? 'Audio Off' : 'Audio On';
    this.elements.btnMute.setAttribute('aria-pressed', String(isMuted));
    this.elements.btnMenuMute.textContent = isMuted ? 'Audio: Off' : 'Audio: On';
    this.elements.btnMenuMute.setAttribute('aria-pressed', String(isMuted));
  }

  showError(message) {
    const text = message || 'An unexpected error occurred while running Compass Bellows.';
    this.elements.errorMessage.textContent = text;
    this.elements.errorBanner.hidden = false;
  }

  hideError() {
    this.elements.errorBanner.hidden = true;
    this.elements.errorMessage.textContent = '';
  }

  destroy() {
    for (const { element, eventName, handler } of this._listeners) {
      element.removeEventListener(eventName, handler);
    }
    this._listeners = [];
  }
}

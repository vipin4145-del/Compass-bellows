/**
 * UI controller for Compass Bellows (Phase 3).
 *
 * Manages:
 * - Main Menu + 5 sub-screens (Level Select, How to Play, Settings, Credits, Exit/Farewell)
 * - Loading transition screen
 * - Gameplay overlays (Paused, Level Completed, Game Over) and HUD readouts
 * - Dynamic Level Select cards with locked/unlocked states
 * - Settings controls and inline Reset Progress confirmation
 * - Fatal error banner display
 */

const STATE_LABELS = Object.freeze({
  main_menu: 'Main Menu',
  playing: 'Playing',
  paused: 'Paused',
  level_completed: 'Completed',
  game_over: 'Game Over',
});

const SUB_SCREENS = Object.freeze([
  'level_select',
  'how_to_play',
  'settings',
  'credits',
  'exit',
  'farewell',
  'loading',
]);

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
    this.activeSubScreen = null;

    this.elements = {
      app: requireElement('app'),
      hud: requireElement('hud'),
      hudLevel: requireElement('hud-level'),
      hudChartName: requireElement('hud-chart-name'),
      hudState: requireElement('hud-state'),
      hudPhase: requireElement('hud-phase'),
      hudTimer: requireElement('hud-timer'),
      hudScore: requireElement('hud-score'),
      hudStability: requireElement('hud-stability-bar'),
      hudStabilityWrap: requireElement('hud-stability-bar-wrap'),
      hudStabilityText: requireElement('hud-stability-text'),
      hudTemp: requireElement('hud-temp'),
      hudTempBar: requireElement('hud-temp-bar'),
      hudTempBarWrap: requireElement('hud-temp-bar-wrap'),
      hudPressure: requireElement('hud-pressure'),
      hudPressureBar: requireElement('hud-pressure-bar'),
      hudPressureBarWrap: requireElement('hud-pressure-bar-wrap'),
      hudAirflow: requireElement('hud-airflow'),
      hudBellowsStatus: requireElement('hud-bellows-status'),

      screenMainMenu: requireElement('screen-main-menu'),
      screenLoading: requireElement('screen-loading'),
      screenLevelSelect: requireElement('screen-level-select'),
      screenHowToPlay: requireElement('screen-how-to-play'),
      screenSettings: requireElement('screen-settings'),
      screenCredits: requireElement('screen-credits'),
      screenExit: requireElement('screen-exit'),
      screenFarewell: requireElement('screen-farewell'),
      screenPaused: requireElement('screen-paused'),
      screenLevelCompleted: requireElement('screen-level-completed'),
      screenGameOver: requireElement('screen-game-over'),

      loadingTitle: requireElement('loading-title'),
      loadingSubtitle: requireElement('loading-subtitle'),
      loadingBarFill: requireElement('loading-bar-fill'),
      levelCardsGrid: requireElement('level-cards-grid'),

      btnToggleMusic: requireElement('btn-toggle-music'),
      btnToggleSfx: requireElement('btn-toggle-sfx'),
      sliderVolume: requireElement('slider-volume'),
      volumeReadout: requireElement('volume-readout'),
      btnToggleAnimations: requireElement('btn-toggle-animations'),
      resetConfirmBox: requireElement('reset-confirm-box'),
      resetStatus: requireElement('reset-status'),

      levelCompleteText: requireElement('level-complete-text'),
      btnNextLevel: requireElement('btn-next-level'),
      muteLabel: requireElement('mute-label'),
      btnMute: requireElement('btn-mute'),

      errorBanner: requireElement('error-banner'),
      errorMessage: requireElement('error-message'),
    };

    this._subScreenMap = {
      level_select: this.elements.screenLevelSelect,
      how_to_play: this.elements.screenHowToPlay,
      settings: this.elements.screenSettings,
      credits: this.elements.screenCredits,
      exit: this.elements.screenExit,
      farewell: this.elements.screenFarewell,
      loading: this.elements.screenLoading,
    };

    this._listeners = [];
    this._bindControls();
    this._bindHoverSounds();
  }

  _on(elementId, eventName, handler) {
    const element = requireElement(elementId);
    element.addEventListener(eventName, handler);
    this._listeners.push({ element, eventName, handler });
  }

  _bindHoverSounds() {
    const buttons = document.querySelectorAll('button:not(:disabled)');
    for (const btn of buttons) {
      const handler = () => this.handlers.onHover?.();
      btn.addEventListener('pointerenter', handler);
      this._listeners.push({ element: btn, eventName: 'pointerenter', handler });
    }
  }

  _bindControls() {
    // Main menu navigation
    this._on('btn-play', 'click', () => this.handlers.onStartLevel?.(1));
    this._on('btn-level-select', 'click', () => this.handlers.onOpenLevelSelect?.());
    this._on('btn-how-to-play', 'click', () => this.handlers.onOpenSubScreen?.('how_to_play'));
    this._on('btn-settings', 'click', () => this.handlers.onOpenSubScreen?.('settings'));
    this._on('btn-credits', 'click', () => this.handlers.onOpenSubScreen?.('credits'));
    this._on('btn-exit-game', 'click', () => this.handlers.onOpenSubScreen?.('exit'));

    // Back / Return buttons
    this._on('btn-levels-back', 'click', () => this.handlers.onCloseSubScreen?.());
    this._on('btn-how-back', 'click', () => this.handlers.onCloseSubScreen?.());
    this._on('btn-settings-back', 'click', () => this.handlers.onCloseSubScreen?.());
    this._on('btn-credits-back', 'click', () => this.handlers.onCloseSubScreen?.());
    this._on('btn-exit-stay', 'click', () => this.handlers.onCloseSubScreen?.());
    this._on('btn-exit-leave', 'click', () => this.handlers.onConfirmExit?.());
    this._on('btn-farewell-return', 'click', () => this.handlers.onCloseSubScreen?.());

    // Settings controls
    this._on('btn-toggle-music', 'click', () => this.handlers.onToggleMusic?.());
    this._on('btn-toggle-sfx', 'click', () => this.handlers.onToggleSfx?.());
    this._on('slider-volume', 'input', (e) => {
      const pct = Number(e.target.value);
      this.handlers.onVolumeChange?.(Math.max(0, Math.min(1, pct / 100)));
    });
    this._on('btn-toggle-animations', 'click', () => this.handlers.onToggleAnimations?.());
    this._on('btn-reset-progress', 'click', () => {
      this.elements.resetConfirmBox.hidden = false;
      this.handlers.onClickSfx?.();
    });
    this._on('btn-reset-cancel', 'click', () => {
      this.elements.resetConfirmBox.hidden = true;
      this.handlers.onClickSfx?.();
    });
    this._on('btn-reset-confirm', 'click', () => {
      this.elements.resetConfirmBox.hidden = true;
      this.handlers.onResetProgress?.();
      this.elements.resetStatus.textContent = 'Progress reset. Level 1 is unlocked.';
    });

    // Gameplay HUD & Overlays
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

  _hideAllSubScreens() {
    for (const key of SUB_SCREENS) {
      this._subScreenMap[key].hidden = true;
    }
    this.activeSubScreen = null;
    this.elements.resetConfirmBox.hidden = true;
  }

  showSubScreen(name) {
    this._hideAllSubScreens();
    if (!name || !this._subScreenMap[name]) {
      this.elements.screenMainMenu.hidden = false;
      return;
    }
    this.elements.screenMainMenu.hidden = true;
    this._subScreenMap[name].hidden = false;
    this.activeSubScreen = name;
    const focusTarget = this._subScreenMap[name].querySelector(
      'button:not(:disabled), input:not(:disabled), [href]'
    );
    focusTarget?.focus({ preventScroll: true });
  }

  closeSubScreen() {
    this._hideAllSubScreens();
    this.elements.screenMainMenu.hidden = false;
    requireElement('btn-play').focus({ preventScroll: true });
  }

  showLoading(level) {
    this.elements.loadingTitle.textContent = `Level ${level.id}: ${level.name}`;
    this.elements.loadingSubtitle.textContent = level.subtitle || 'Preparing compass bearings and forge hearths...';

    // Restart bar sweep animation
    const bar = this.elements.loadingBarFill;
    bar.classList.remove('is-animating');
    void bar.offsetWidth;
    bar.classList.add('is-animating');

    this.showSubScreen('loading');
  }

  renderLevelSelect(manifest, unlockedLevel) {
    const grid = this.elements.levelCardsGrid;
    grid.innerHTML = '';

    for (const level of manifest) {
      const unlocked = level.id <= unlockedLevel;
      const card = document.createElement('article');
      card.className = `level-card ${unlocked ? 'is-unlocked' : 'is-locked'}`;
      card.setAttribute('role', 'listitem');

      const diffClass = `diff-${level.difficulty.toLowerCase()}`;
      const hearthCount = level.hearths.length;

      card.innerHTML = `
        <div class="level-card-top">
          <span class="level-num">Level ${level.id}</span>
          <span class="difficulty-pill ${diffClass}">${level.difficulty}</span>
        </div>
        <h3 class="level-card-title">${level.name}</h3>
        <p class="level-card-desc">${level.description}</p>
        <div class="level-card-footer">
          <span class="level-hearth-tag">${hearthCount} Linked ${hearthCount === 1 ? 'Hearth' : 'Hearths'}</span>
        </div>
      `;

      const footer = card.querySelector('.level-card-footer');
      if (unlocked) {
        const playBtn = document.createElement('button');
        playBtn.type = 'button';
        playBtn.className = 'btn btn-sm btn-primary';
        playBtn.textContent = 'Launch';
        playBtn.dataset.levelId = String(level.id);
        playBtn.addEventListener('click', () => this.handlers.onStartLevel?.(level.id));
        playBtn.addEventListener('pointerenter', () => this.handlers.onHover?.());
        footer.appendChild(playBtn);
      } else {
        const lockTag = document.createElement('button');
        lockTag.type = 'button';
        lockTag.className = 'level-lock-tag icon-btn';
        lockTag.setAttribute('aria-label', `Level ${level.id} locked. Complete Level ${level.id - 1} to unlock.`);
        lockTag.innerHTML = `
          <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
            <rect x="3" y="7" width="10" height="7" rx="1.5" fill="#b5aa94"/>
            <path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="#b5aa94" stroke-width="1.8"/>
          </svg>
          Locked
        `;
        lockTag.addEventListener('click', () => this.handlers.onLockedLevelClick?.(level.id));
        footer.appendChild(lockTag);
      }

      grid.appendChild(card);
    }
  }

  syncSettings(settings) {
    const {
      btnToggleMusic,
      btnToggleSfx,
      sliderVolume,
      volumeReadout,
      btnToggleAnimations,
      app,
    } = this.elements;

    btnToggleMusic.textContent = settings.musicEnabled ? 'On' : 'Off';
    btnToggleMusic.setAttribute('aria-pressed', String(settings.musicEnabled));

    btnToggleSfx.textContent = settings.sfxEnabled ? 'On' : 'Off';
    btnToggleSfx.setAttribute('aria-pressed', String(settings.sfxEnabled));

    const volumePct = Math.round(settings.masterVolume * 100);
    sliderVolume.value = String(volumePct);
    volumeReadout.textContent = `${volumePct}%`;

    const fullAnim = !settings.reducedAnimations;
    btnToggleAnimations.textContent = fullAnim ? 'Full' : 'Reduced';
    btnToggleAnimations.setAttribute('aria-pressed', String(fullAnim));
    app.classList.toggle('reduced-motion', settings.reducedAnimations);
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

    this._hideAllSubScreens();
    screenMainMenu.hidden = state !== 'main_menu';
    screenPaused.hidden = state !== 'paused';
    screenLevelCompleted.hidden = state !== 'level_completed';
    screenGameOver.hidden = state !== 'game_over';

    hud.hidden = state === 'main_menu';
    hudState.textContent = STATE_LABELS[state] ?? state;

    if (state === 'level_completed') {
      levelCompleteText.textContent = hasNextLevel
        ? `${levelName} completed. The next sea chart is now unlocked!`
        : `All ${totalLevels} charts recorded. Master Cartographer achieved!`;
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

  updateSessionMetrics(elapsedSeconds = 0, score = 0) {
    const total = Math.max(0, Math.floor(elapsedSeconds));
    const mins = String(Math.floor(total / 60)).padStart(2, '0');
    const secs = String(total % 60).padStart(2, '0');
    this.elements.hudTimer.textContent = `${mins}:${secs}`;
    this.elements.hudScore.textContent = String(Math.max(0, Math.floor(score)));
  }

  updateStability(seconds = 0, goalSeconds = 8) {
    const progress = Math.max(0, Math.min(goalSeconds, seconds));
    const percent = goalSeconds > 0 ? (progress / goalSeconds) * 100 : 0;
    this.elements.hudStability.style.width = `${percent}%`;
    this.elements.hudStabilityWrap.setAttribute('aria-valuenow', String(Math.floor(progress)));
    this.elements.hudStabilityText.textContent = `${Math.floor(progress)} / ${goalSeconds}s`;
  }

  updateTemperature(percentValue) {
    const clamped = Math.max(0, Math.min(100, Math.round(percentValue)));
    this.elements.hudTemp.textContent = `${clamped}°`;
    this.elements.hudTempBar.style.width = `${clamped}%`;
    this.elements.hudTempBarWrap.setAttribute('aria-valuenow', String(clamped));
  }

  updateBellows(bellows) {
    const maximum = Math.max(1, bellows.maximumPressure);
    const pressure = Math.max(0, Math.min(maximum, bellows.currentPressure));
    const pressurePercent = (pressure / maximum) * 100;
    const airflowPercent = bellows.airflowStrength > 0
      ? Math.max(0, Math.min(100, (bellows.airflowOutput / bellows.airflowStrength) * 100))
      : 0;
    const status = bellows.status;

    this.elements.hudPressure.textContent = `${Math.round(pressure)} / ${Math.round(maximum)}`;
    this.elements.hudPressureBar.style.width = `${pressurePercent}%`;
    this.elements.hudPressureBarWrap.setAttribute('aria-valuemax', String(Math.round(maximum)));
    this.elements.hudPressureBarWrap.setAttribute('aria-valuenow', String(Math.round(pressure)));
    this.elements.hudAirflow.textContent = `${Math.round(airflowPercent)}%`;
    this.elements.hudBellowsStatus.textContent = status;
    this.elements.hudBellowsStatus.classList.toggle('is-low', status === 'LOW');
    this.elements.hudBellowsStatus.classList.toggle('is-full', status === 'FULL');
    this.elements.hudPressureBar.classList.toggle('is-low', pressurePercent < 20);
    this.elements.hudPressureBar.classList.toggle('is-full', pressurePercent >= 95);
  }

  updateMute(isMuted) {
    this.elements.muteLabel.textContent = isMuted ? 'Audio Off' : 'Audio On';
    this.elements.btnMute.setAttribute('aria-pressed', String(isMuted));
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
